/**
 * Webhook A-Cube (e, in fondo, callback Openapi). Registrati in onboarding (api_configurations della BRC), un URL per evento:
 *   POST /api/webhooks/acube/:event   con header "Authorization: Bearer <ACUBE_WEBHOOK_TOKEN>"
 *
 * Le OpenAPI non descrivono i payload dei webhook: il parsing è tollerante e il payload grezzo
 * resta nel log. Da verificare in sandbox (fase 3) e da affinare qui.
 */
const FiscalDocument = require('../models/FiscalDocument');
const PassiveInvoice = require('../models/PassiveInvoice');
const Tenant = require('../models/Tenant');
const FiscalLog = require('../models/FiscalLog');
const { INVOICE_MARKING, WEB_RECEIPT, fromSdiNotification } = require('../fiscal/status');
const { classify } = require('../fiscal/errorClassifier');
const { redact, truncate } = require('../utils/redact');
const { notify } = require('./notifications');

const pick = (...v) => v.find((x) => x !== undefined && x !== null && x !== '');

/** Estrae i campi utili dal payload (funzione pura, testata). */
function parse(event, p = {}) {
  const inv = p.invoice || p.data || p;
  switch (event) {
    case 'customer-invoice':
    case 'invoice-status-quarantena':
    case 'invoice-status-invoice-error':
      return { kind: 'invoice', uuid: pick(inv.uuid, p.invoice_uuid), marking: pick(inv.marking, p.marking, event === 'invoice-status-quarantena' ? 'quarantena' : undefined, event === 'invoice-status-invoice-error' ? 'invoice-error' : undefined) };
    case 'customer-notification': {
      const n = p.notification || p;
      return {
        kind: 'notification',
        uuid: pick(n.invoice_uuid, n.invoice?.uuid, p.invoice_uuid, p.invoice?.uuid),
        tipo: pick(n.type, n.notification_type, n.tipo),
        esito: pick(n.message?.esito, n.esito, n.message?.Esito),
        descrizione: pick(n.message?.lista_errori ? JSON.stringify(n.message.lista_errori) : undefined, n.description, n.message?.descrizione),
        data: pick(n.created_at, n.date),
      };
    }
    case 'supplier-invoice':
      return { kind: 'supplier', invoice: inv };
    case 'receipt':
    case 'receipt-error':
    case 'receipt-retry':
    case 'receipt-credentials': {
      const r = p.receipt || p;
      return {
        kind: 'receipt', event,
        uuid: pick(r.uuid, p.receipt_uuid),
        status: r.status,
        fiscalId: pick(r.fiscal_id, p.fiscal_id),
        documentNumber: r.document_number,
        transactionId: r.transaction_id,
        documentDate: r.document_date,
        errorCode: pick(r.error_code, p.error_code),
        errorMessage: pick(r.error_message, p.error_message, p.message),
      };
    }
    case 'legal-storage-receipt':
      return { kind: 'storage', uuid: pick(p.invoice_uuid, p.uuid, p.document_uuid) };
    case 'appointee':
      return { kind: 'appointee', fiscalId: pick(p.fiscal_id, p.business_registry_configuration?.fiscal_id), status: pick(p.status, p.state), message: pick(p.message, p.description) };
    default:
      return { kind: 'unknown' };
  }
}

async function handle(event, payload) {
  const info = parse(event, payload);
  let tenantId;
  let documentId;
  try {
    const r = await dispatch(info, event);
    tenantId = r?.tenantId;
    documentId = r?.documentId;
    return { ok: true, ...info, tenantId, documentId };
  } finally {
    await FiscalLog.create({
      tenantId, documentId, channel: 'webhook', operation: `webhook.${event}`, method: 'POST', path: `/webhooks/acube/${event}`,
      status: 200, ok: true, request: truncate(redact(payload)),
    }).catch(() => {});
  }
}

async function dispatch(info, event) {
  switch (info.kind) {
    case 'invoice': return onInvoice(info);
    case 'notification': return onNotification(info);
    case 'supplier': return onSupplierInvoice(info.invoice);
    case 'receipt': return onReceipt(info, event);
    case 'storage': {
      const doc = info.uuid && await FiscalDocument.findOneAndUpdate({ 'acube.uuid': info.uuid }, { conservazione: { stato: 'conservato', at: new Date() } }, { new: true });
      return doc && { tenantId: doc.tenantId, documentId: doc._id };
    }
    case 'appointee': {
      const tenant = info.fiscalId && await Tenant.findOne({ partitaIva: info.fiscalId });
      await notify({ livello: 'info', tenantId: tenant?._id, titolo: 'Aggiornamento incaricato AdE', messaggio: [info.status, info.message].filter(Boolean).join(' - ') });
      return tenant && { tenantId: tenant._id };
    }
    default: return null;
  }
}

async function onInvoice({ uuid, marking }) {
  if (!uuid) return null;
  const doc = await FiscalDocument.findOne({ 'acube.uuid': uuid });
  if (!doc) return null;
  if (marking) {
    doc.statoAcube = marking;
    doc.stato = INVOICE_MARKING[marking] || doc.stato;
  }
  await doc.save();
  if (['scartato', 'errore'].includes(doc.stato)) await alertInvoice(doc, marking);
  return { tenantId: doc.tenantId, documentId: doc._id };
}

async function onNotification({ uuid, tipo, esito, descrizione, data }) {
  if (!uuid) return null;
  const doc = await FiscalDocument.findOne({ 'acube.uuid': uuid });
  if (!doc) return null;
  doc.notificheSdi.push({ tipo, data: data ? new Date(data) : new Date(), descrizione: descrizione?.slice(0, 2000) });
  const stato = fromSdiNotification(tipo, esito);
  if (stato) doc.stato = stato;
  if (stato === 'scartato') doc.errore = { categoria: 'sdi_scarto', codice: tipo, messaggio: descrizione?.slice(0, 1000), at: new Date() };
  await doc.save();
  if (stato === 'scartato') await alertInvoice(doc, 'NS');
  return { tenantId: doc.tenantId, documentId: doc._id };
}

async function alertInvoice(doc, code) {
  await notify({
    livello: 'avviso', tenantId: doc.tenantId,
    titolo: `Fattura ${doc.numero} scartata`,
    messaggio: `Esito ${code}. ${doc.errore?.messaggio || ''} Correggere e re-inviare (resend) entro 5 giorni, oppure archiviare.`,
    link: `/studio/clienti/${doc.tenantId}`,
    chiave: `scarto:${doc._id}:${code}`,
  });
}

async function onReceipt(info, event) {
  const doc = info.uuid && await FiscalDocument.findOne({ 'acube.uuid': info.uuid });
  if (event === 'receipt-credentials') {
    // Credenziali dell'incaricato non valide/scadute: blocca e allerta subito
    const tenant = info.fiscalId && await Tenant.findOne({ partitaIva: info.fiscalId });
    if (doc) {
      const { handleFailure } = require('./emission');
      await handleFailure(doc, { message: info.errorMessage || 'Credenziali AdE non valide', error_code: info.errorCode, status: 0, error_message: 'credenziali' });
    } else {
      await require('./appointee').markAuthError(info.errorMessage || 'Credenziali AdE non valide', { tenantId: tenant?._id });
    }
    return { tenantId: doc?.tenantId || tenant?._id, documentId: doc?._id };
  }
  if (!doc) return null;
  if (info.status) {
    doc.statoAcube = info.status;
    doc.stato = WEB_RECEIPT[info.status] || doc.stato;
  }
  if (info.documentNumber) { doc.acube.documentNumber = info.documentNumber; doc.numero = info.documentNumber; }
  if (info.transactionId) doc.acube.transactionId = info.transactionId;
  if (info.documentDate) doc.acube.documentDate = info.documentDate;
  await doc.save();
  if (info.status === 'failed' || event === 'receipt-error') {
    const { handleFailure } = require('./emission');
    const err = { error_code: info.errorCode, error_message: info.errorMessage, message: info.errorMessage, status: 0 };
    if (classify(err) === 'sconosciuto') err.status = 422;
    await handleFailure(doc, err);
  }
  return { tenantId: doc.tenantId, documentId: doc._id };
}

/** Import automatico delle fatture passive (FatturaPA JSON di A-Cube). */
async function onSupplierInvoice(inv) {
  let fattura = inv.payload || inv;
  if (typeof fattura === 'string') { try { fattura = JSON.parse(fattura); } catch { fattura = {}; } }
  const header = fattura.fattura_elettronica_header || {};
  const body = (fattura.fattura_elettronica_body || [])[0] || {};
  const recipientVat = pick(inv.recipient?.business_vat_number_code, header.cessionario_committente?.dati_anagrafici?.id_fiscale_iva?.id_codice);
  const tenant = recipientVat && await Tenant.findOne({ partitaIva: recipientVat });
  if (!tenant) return null;
  const ced = header.cedente_prestatore?.dati_anagrafici || {};
  const gen = body.dati_generali?.dati_generali_documento || {};
  const riepilogo = (body.dati_beni_servizi?.dati_riepilogo || []).map((r) => ({
    aliquota: Number(r.aliquota_iva), natura: r.natura, imponibile: Number(r.imponibile_importo), imposta: Number(r.imposta),
  }));
  const totale = gen.importo_totale_documento ? Number(gen.importo_totale_documento) : riepilogo.reduce((s, r) => s + r.imponibile + r.imposta, 0);
  const doc = await PassiveInvoice.findOneAndUpdate(
    { acubeUuid: inv.uuid || `${recipientVat}:${ced.id_fiscale_iva?.id_codice}:${gen.numero}` },
    {
      tenantId: tenant._id,
      fornitore: {
        denominazione: pick(inv.sender?.business_name, ced.anagrafica?.denominazione, [ced.anagrafica?.nome, ced.anagrafica?.cognome].filter(Boolean).join(' ')),
        partitaIva: pick(inv.sender?.business_vat_number_code, ced.id_fiscale_iva?.id_codice),
        codiceFiscale: pick(inv.sender?.business_fiscal_code, ced.codice_fiscale),
      },
      tipoDocumento: gen.tipo_documento,
      numero: String(pick(gen.numero, inv.invoice_number) ?? ''),
      data: gen.data ? new Date(gen.data) : inv.invoice_date ? new Date(inv.invoice_date) : undefined,
      totale: Math.round(totale * 100) / 100,
      riepilogo,
      payload: fattura,
    },
    { upsert: true, new: true },
  );
  return { tenantId: tenant._id, passiveInvoiceId: doc._id };
}

// ── Openapi ─────────────────────────────────────────────────────────────
// Callback configurati in onboarding (api_configurations): POST JSON { data: InvoiceResponse }
// su /api/webhooks/openapi/:event con "Authorization: Bearer <OPENAPI_WEBHOOK_TOKEN>".

/** Estrae la fattura dal callback Openapi (funzione pura, tollerante su busta e stringhe JSON). */
function parseOpenapi(event, p = {}) {
  let inv = p && typeof p === 'object' && 'data' in p ? p.data : p;
  if (typeof inv === 'string') { try { inv = JSON.parse(inv); } catch { inv = {}; } }
  inv = inv || {};
  if (event === 'customer-invoice') return { kind: 'openapi-invoice', invoice: inv, id: inv.id };
  if (event === 'supplier-invoice') return { kind: 'openapi-supplier', invoice: inv, id: inv.id };
  return { kind: 'unknown' };
}

/** Riepilogo IVA di una fattura passiva Openapi a partire dalle righe. Funzione pura. */
function openapiRiepilogo(inv = {}) {
  const map = new Map();
  for (const l of inv.invoice_lines || []) {
    const aliquota = Number(l.tax_rate || 0);
    const natura = l.nature || undefined;
    const key = `${aliquota}|${natura || ''}`;
    const imponibile = Number(l.total_net_amount ?? (Number(l.unit_price || 0) * Number(l.quantity || 1)));
    const r = map.get(key) || { aliquota, natura, imponibile: 0, imposta: 0 };
    r.imponibile += imponibile;
    r.imposta += (imponibile * aliquota) / 100;
    map.set(key, r);
  }
  return [...map.values()].map((r) => ({ ...r, imponibile: Math.round(r.imponibile * 100) / 100, imposta: Math.round(r.imposta * 100) / 100 }));
}

async function handleOpenapi(event, payload) {
  const info = parseOpenapi(event, payload);
  let r;
  try {
    if (info.kind === 'openapi-invoice') r = await onOpenapiInvoice(info.invoice);
    else if (info.kind === 'openapi-supplier') r = await onOpenapiSupplierInvoice(info.invoice);
    return { ok: true, kind: info.kind, tenantId: r?.tenantId, documentId: r?.documentId };
  } finally {
    await FiscalLog.create({
      tenantId: r?.tenantId, documentId: r?.documentId, channel: 'webhook', operation: `webhook.openapi.${event}`, method: 'POST',
      path: `/webhooks/openapi/${event}`, status: 200, ok: true, request: truncate(redact(payload)),
    }).catch(() => {});
  }
}

async function onOpenapiInvoice(inv) {
  if (!inv?.id) return null;
  const doc = await FiscalDocument.findOne({ 'acube.uuid': inv.id, fornitore: 'openapi' });
  if (!doc) return null;
  const prima = doc.stato;
  require('./emission').applyOpenapiInvoice(doc, inv);
  if (inv.details?.sdi_message && inv.details.sdi_status && !['BOOKED', 'SENT'].includes(inv.details.sdi_status)) {
    doc.notificheSdi.push({ tipo: inv.details.sdi_status, data: inv.details.sdi_update_date ? new Date(inv.details.sdi_update_date) : new Date(), descrizione: String(inv.details.sdi_message).slice(0, 2000) });
  }
  await doc.save();
  if (doc.stato === 'scartato' && prima !== 'scartato') await alertInvoice(doc, inv.details?.sdi_status || inv.state);
  return { tenantId: doc.tenantId, documentId: doc._id };
}

/** Fattura passiva ricevuta su PIC7CPS: il destinatario è il cliente con fiscal_id = partita IVA. */
async function onOpenapiSupplierInvoice(inv) {
  if (!inv?.id) return null;
  const vat = pick(inv.fiscal_id, inv.recipient?.vat_id);
  const tenant = vat && await Tenant.findOne({ partitaIva: String(vat).replace(/^IT/i, '') });
  if (!tenant) return null;
  const riepilogo = openapiRiepilogo(inv);
  const totale = inv.total_amount_including_tax ?? inv.total_payable_amount ?? riepilogo.reduce((s, r) => s + r.imponibile + r.imposta, 0);
  const doc = await PassiveInvoice.findOneAndUpdate(
    { acubeUuid: `openapi:${inv.id}` },
    {
      tenantId: tenant._id,
      fornitore: {
        denominazione: inv.sender?.name,
        partitaIva: inv.sender?.vat_id ? String(inv.sender.vat_id).replace(/^IT/i, '') : undefined,
        codiceFiscale: inv.sender?.tax_code,
      },
      tipoDocumento: inv.type,
      numero: String(inv.document_number ?? ''),
      data: inv.issue_date ? new Date(inv.issue_date) : undefined,
      totale: Math.round(Number(totale) * 100) / 100,
      riepilogo,
      payload: inv,
    },
    { upsert: true, new: true },
  );
  return { tenantId: tenant._id, passiveInvoiceId: doc._id };
}

module.exports = { handle, parse, onSupplierInvoice, handleOpenapi, parseOpenapi, openapiRiepilogo };
