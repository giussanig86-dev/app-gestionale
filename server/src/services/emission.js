/**
 * Emissione automatica del documento fiscale alla chiusura della corsa (§1.2).
 *   closeRide → sceglie fattura/scontrino → crea FiscalDocument → sendDocument
 * Gli errori non bloccano la chiusura: il documento va in coda (retryQueue) e in console.
 */
const Ride = require('../models/Ride');
const Tenant = require('../models/Tenant');
const Customer = require('../models/Customer');
const TaxRule = require('../models/TaxRule');
const FiscalDocument = require('../models/FiscalDocument');
const Counter = require('../models/Counter');
const AppError = require('../utils/AppError');
const { buildLines, bolloDovuto } = require('../fiscal/lines');
const { totals } = require('../fiscal/lines');
const { resolveRule } = require('../fiscal/taxRules');
const { chooseDocument, invoiceRecipientProblems } = require('../fiscal/documentChoice');
const { buildInvoice } = require('../fiscal/invoiceBuilder');
const { INVOICE_MARKING, fromOpenapiInvoice } = require('../fiscal/status');
const { toFatturaXml } = require('../fiscal/fatturaXml');
const { classify } = require('../fiscal/errorClassifier');
const { getReceiptProvider, providerForDocument, receiptChannel } = require('../providers');
const { isoDateRome } = require('../utils/dates');
const { getSettings } = require('./settings');
const retryQueue = require('./retryQueue');

const acube = () => require('../acube');
const openapi = () => require('../openapi');

async function loadRules(tenantId) {
  return TaxRule.find({ attiva: true, $or: [{ tenantId: null }, { tenantId }] }).lean();
}

/** Righe della corsa + eventuale riga di rivalsa bollo (solo fatture). */
async function prepareLines({ ride, tenant, tipo }) {
  const rules = await loadRules(tenant._id);
  const lines = buildLines({ ride, tenant, rules });
  if (!lines.length) throw new AppError('La corsa non ha importi da documentare', 422);
  let bollo = 0;
  if (tipo === 'fattura') {
    const s = await getSettings(['bollo.soglia', 'bollo.importo', 'bollo.addebitaCliente']);
    if (bolloDovuto(lines, { soglia: s['bollo.soglia'] })) {
      bollo = Number(s['bollo.importo']);
      if (s['bollo.addebitaCliente']) {
        const r = resolveRule({ tenantId: tenant._id, regimeFiscale: tenant.regimeFiscale, tipoAttivita: tenant.tipoAttivita, tipoServizio: ride.tipoServizio, voce: 'bollo' }, rules);
        lines.push({ voce: 'bollo', descrizione: 'Rivalsa imposta di bollo', quantita: 1, lordo: bollo, imponibile: bollo, imposta: 0, aliquota: r.aliquota, natura: r.natura, riferimentoNormativo: r.riferimentoNormativo });
      }
    }
  }
  return { lines, bollo };
}

async function closeRide(rideId, { tenantId, user, fine } = {}) {
  const ride = await Ride.findOne({ _id: rideId, tenantId });
  if (!ride) throw new AppError('Corsa non trovata', 404);
  if (ride.stato === 'annullata') throw new AppError('Corsa annullata', 409);
  if (ride.documento?.fiscalDocumentId) {
    return { ride, document: await FiscalDocument.findById(ride.documento.fiscalDocumentId) };
  }
  const tenant = await Tenant.findById(tenantId);
  const customer = ride.customerId ? await Customer.findOne({ _id: ride.customerId, tenantId }) : null;
  const tipo = chooseDocument({ ride, customer, tenant });

  if (tipo === 'fattura') {
    const problems = invoiceRecipientProblems(customer);
    if (problems.length) throw new AppError('Dati del committente insufficienti per la fattura', 422, problems);
  }

  ride.stato = 'chiusa';
  ride.fine = ride.fine || fine || new Date();

  if (tipo === 'nessuno') {
    ride.documento = { tipo: 'nessuno' };
    await ride.save();
    return { ride, document: null };
  }

  const { lines, bollo } = await prepareLines({ ride, tenant, tipo });
  const t = totals(lines);
  const document = await FiscalDocument.create({
    tenantId,
    rideId: ride._id,
    customerId: customer?._id,
    driverId: ride.driverId || user?._id,
    tipo,
    canale: tipo === 'fattura' ? 'sdi' : receiptChannel(tenant),
    fornitore: tenant.fornitore || 'acube',
    data: ride.fine,
    righe: lines,
    totaleImponibile: t.totaleImponibile,
    totaleImposta: t.totaleImposta,
    bollo,
    totale: tipo === 'scontrino' ? lines.reduce((s, l) => s + l.lordo, 0) : t.totale,
    metodoPagamento: ride.metodoPagamento,
  });
  ride.documento = { tipo, fiscalDocumentId: document._id, stato: document.stato };
  await ride.save();

  const sent = await sendDocument(document._id, { email: customer?.email });
  ride.documento.stato = sent.stato;
  await ride.save();
  return { ride, document: sent };
}

async function nextInvoiceNumber(tenant, date) {
  const anno = isoDateRome(date).slice(0, 4);
  const serie = tenant.serieFatture || 'FE';
  const seq = await Counter.next(`${tenant._id}:${serie}:${anno}`);
  return `${seq}/${serie}`;
}

/**
 * Invia (o re-invia) un documento. Idempotente rispetto a documenti già accettati dal fornitore.
 */
async function sendDocument(documentId, { email, fromRetry = false } = {}) {
  const doc = await FiscalDocument.findById(documentId).select('+payload');
  if (!doc) throw new AppError('Documento non trovato', 404);
  if (doc.acube?.uuid && doc.stato !== 'errore') return doc;
  const tenant = await Tenant.findById(doc.tenantId);

  doc.stato = 'in_invio';
  doc.errore = undefined;
  await doc.save();

  try {
    if (doc.tipo === 'fattura') await sendInvoice(doc, tenant);
    else if (doc.tipo === 'scontrino') await sendReceipt(doc, tenant, { email, fromRetry });
    else throw new AppError(`Invio di ${doc.tipo} non gestito`, 400);
    await doc.save();
    await retryQueue.complete(doc._id);
    return doc;
  } catch (err) {
    return handleFailure(doc, err);
  }
}

async function sendInvoice(doc, tenant) {
  const customer = await Customer.findById(doc.customerId);
  if (!doc.numero) doc.numero = await nextInvoiceNumber(tenant, doc.data);
  const s = await getSettings(['fattura.causaleForfettario', 'fattura.condizioniPagamento']);
  const payload = buildInvoice({
    tenant,
    customer,
    lines: doc.righe,
    numero: doc.numero,
    data: isoDateRome(doc.data),
    metodoPagamento: doc.metodoPagamento,
    settings: {
      bollo: { applica: doc.bollo > 0, importo: doc.bollo },
      causaleForfettario: s['fattura.causaleForfettario'],
      condizioniPagamento: s['fattura.condizioniPagamento'],
    },
  });
  doc.payload = payload;
  if ((doc.fornitore || tenant.fornitore) === 'openapi') {
    // Openapi vuole l'XML FatturaPA; DatiTrasmissione viene riscritto da Openapi
    doc.fornitore = 'openapi';
    const inv = await openapi().api().sendInvoice(toFatturaXml(payload), { tenantId: tenant._id, documentId: doc._id, operation: 'openapi.invoice.send' });
    applyOpenapiInvoice(doc, inv);
    return;
  }
  const res = await acube().general().sendInvoice(payload, { tenantId: tenant._id, documentId: doc._id, operation: 'invoice.send' });
  doc.acube = { ...(doc.acube || {}), uuid: res.uuid };
  doc.statoAcube = 'waiting';
  doc.stato = INVOICE_MARKING.waiting;
}

/** Stato di una fattura Openapi (risposta di invio, GET o callback). */
function applyOpenapiInvoice(doc, inv = {}) {
  doc.acube = { ...(doc.acube || {}), uuid: inv.id || doc.acube?.uuid };
  doc.statoAcube = inv.details?.sdi_status || inv.state || doc.statoAcube || 'NEW';
  doc.stato = fromOpenapiInvoice(inv) || (doc.stato === 'in_invio' || doc.stato === 'da_inviare' ? 'in_invio' : doc.stato);
  if (doc.stato === 'scartato') {
    doc.errore = { categoria: 'sdi_scarto', codice: inv.details?.sdi_status || inv.state, messaggio: String(inv.details?.sdi_message || 'Fattura scartata dallo SdI').slice(0, 1000), at: new Date() };
  }
  return doc;
}

async function sendReceipt(doc, tenant, { email, fromRetry }) {
  // Il canale è quello scelto alla creazione del documento (resta valido nei re-invii)
  const provider = doc.canale ? providerForDocument(tenant, doc) : getReceiptProvider(tenant);
  const ctx = { tenant, lines: doc.righe, metodoPagamento: doc.metodoPagamento, email, document: doc, driverId: doc.driverId };

  // Dopo un errore di rete l'invio potrebbe essere arrivato comunque: prima di ri-emettere
  // si cerca uno scontrino "orfano" (binario A) con lo stesso importo creato dopo il documento.
  if (fromRetry && doc.errore?.categoria === 'rete') {
    let orphan = null;
    if (provider.canale === 'web_ade') orphan = await findOrphanWebReceipt(doc, tenant);
    else if (typeof provider.findOrphan === 'function') orphan = await provider.findOrphan({ tenant, document: doc, usedIds: await usedProviderIds(tenant._id) });
    if (orphan) return applyReceiptResult(doc, orphan);
  }

  const r = await provider.issue(ctx);
  doc.payload = r.payload;
  applyReceiptResult(doc, r);
  if (r.stato === 'errore') {
    const e = new Error(r.errore?.messaggio || 'Scontrino rifiutato');
    e.error_code = r.errore?.codice;
    e.error_message = r.errore?.messaggio;
    e.alreadyRecorded = true;
    throw e;
  }
}

function applyReceiptResult(doc, r) {
  doc.acube = {
    ...(doc.acube || {}),
    uuid: r.uuid,
    documentNumber: r.documentNumber,
    transactionId: r.transactionId,
    documentDate: r.documentDate,
    pdfUrl: r.pdfUrl,
    ...(r.cashRegisterId ? { cashRegisterId: r.cashRegisterId, pemSerial: r.pemSerial } : {}),
  };
  if (r.documentNumber) doc.numero = r.documentNumber;
  doc.statoAcube = r.statoAcube;
  doc.stato = r.stato;
  return doc;
}

async function findOrphanWebReceipt(doc, tenant) {
  const list = await acube().general().listReceipts({
    'business_registry_configuration.fiscal_id': tenant.partitaIva,
    'created_at[after]': new Date(doc.createdAt.getTime() - 60000).toISOString(),
    type: 'sale',
    itemsPerPage: 100,
  }, { tenantId: tenant._id, operation: 'receipt.orphan-check' });
  const used = await usedProviderIds(tenant._id);
  const hit = list.find((r) => !used.has(r.uuid) && Math.abs(Number(r.total_amount) - doc.totale) < 0.005);
  if (!hit) return null;
  const { WEB_RECEIPT } = require('../fiscal/status');
  return { uuid: hit.uuid, statoAcube: hit.status, stato: WEB_RECEIPT[hit.status] || 'in_invio', documentNumber: hit.document_number, transactionId: hit.transaction_id, documentDate: hit.document_date };
}

async function usedProviderIds(tenantId) {
  return new Set((await FiscalDocument.find({ tenantId, 'acube.uuid': { $ne: null } }, 'acube.uuid').lean()).map((d) => d.acube.uuid));
}

async function handleFailure(doc, err) {
  const categoria = classify(err);
  doc.stato = 'errore';
  doc.errore = {
    categoria,
    codice: err.error_code || (err.status ? String(err.status) : undefined),
    messaggio: (err.detail || err.error_message || err.message || '').slice(0, 1000),
    at: new Date(),
  };
  await doc.save();
  await retryQueue.enqueue(doc, categoria, doc.errore.messaggio);
  if (categoria === 'ade_auth') {
    await require('./appointee').markAuthError(doc.errore.messaggio, { tenantId: doc.tenantId });
  }
  return doc;
}

/** Aggiorna lo stato di una fattura leggendo il fornitore (fallback dei webhook). */
async function refreshInvoice(doc) {
  if (doc.fornitore === 'openapi') {
    const inv = await openapi().api().getInvoice(doc.acube.uuid, { tenantId: doc.tenantId, documentId: doc._id, operation: 'openapi.invoice.get' });
    applyOpenapiInvoice(doc, inv);
    await doc.save();
    return doc;
  }
  const inv = await acube().general().getInvoice(doc.acube.uuid, { tenantId: doc.tenantId, operation: 'invoice.get' });
  if (inv.marking && INVOICE_MARKING[inv.marking]) {
    doc.statoAcube = inv.marking;
    doc.stato = INVOICE_MARKING[inv.marking];
  }
  await doc.save();
  return doc;
}

module.exports = { closeRide, sendDocument, sendInvoice, prepareLines, nextInvoiceNumber, refreshInvoice, handleFailure, applyReceiptResult, applyOpenapiInvoice };
