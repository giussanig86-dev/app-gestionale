/** Azioni sui documenti emessi: annullo, reso, re-invio fatture scartate, conservazione. */
const FiscalDocument = require('../models/FiscalDocument');
const Tenant = require('../models/Tenant');
const AppError = require('../utils/AppError');
const { getReceiptProvider } = require('../providers');
const { toCents, fromCents } = require('../utils/money');

const acube = () => require('../acube');

async function load(tenantId, id) {
  const doc = await FiscalDocument.findOne({ _id: id, tenantId });
  if (!doc) throw new AppError('Documento non trovato', 404);
  const tenant = await Tenant.findById(tenantId);
  return { doc, tenant };
}

async function voidReceipt(tenantId, id) {
  const { doc, tenant } = await load(tenantId, id);
  if (doc.tipo !== 'scontrino') throw new AppError('Si annullano solo gli scontrini; per le fatture serve una nota di credito', 409);
  if (!doc.acube?.uuid || !['inviato', 'in_invio'].includes(doc.stato)) throw new AppError(`Scontrino non annullabile (stato ${doc.stato})`, 409);
  // L'annullo va sul canale con cui lo scontrino è stato emesso, anche se il flag del tenant è cambiato
  const provider = getReceiptProvider({ ...tenant.toObject(), _id: tenant._id, corrispettiviMode: doc.canale === 'art24' ? 'art24' : 'web' });
  await provider.void({ tenant, document: doc, driverId: doc.driverId });
  doc.stato = 'annullato';
  await doc.save();
  return doc;
}

/**
 * Reso: crea un nuovo documento "reso" collegato (lo scontrino originale resta valido),
 * così i totali giornalieri e l'export restano corretti.
 * items: [{ index, quantita }] riferiti alle righe dell'originale (1-based come in A-Cube).
 */
async function refundReceipt(tenantId, id, items) {
  const { doc, tenant } = await load(tenantId, id);
  if (doc.tipo !== 'scontrino' || doc.stato !== 'inviato') throw new AppError('Reso possibile solo su scontrini inviati', 409);
  if (!items?.length) throw new AppError('Indicare le righe da rendere', 400);
  const provider = getReceiptProvider({ ...tenant.toObject(), _id: tenant._id, corrispettiviMode: doc.canale === 'art24' ? 'art24' : 'web' });
  const r = await provider.refund({
    tenant, document: doc, driverId: doc.driverId,
    items: items.map((i) => ({ id: String(i.index), quantity: Number(i.quantita) })),
  });
  const righe = items.map((i) => {
    const l = doc.righe[i.index - 1];
    if (!l) throw new AppError(`Riga ${i.index} inesistente`, 400);
    const f = Number(i.quantita) / (l.quantita || 1);
    return { ...l.toObject(), quantita: Number(i.quantita), lordo: fromCents(toCents(l.lordo) * f), imponibile: fromCents(toCents(l.imponibile) * f), imposta: fromCents(toCents(l.imposta) * f) };
  });
  return FiscalDocument.create({
    tenantId, rideId: doc.rideId, customerId: doc.customerId, driverId: doc.driverId,
    tipo: 'scontrino', canale: doc.canale, data: new Date(), righe,
    totale: righe.reduce((s, l) => s + l.lordo, 0), metodoPagamento: doc.metodoPagamento,
    stato: 'reso', statoAcube: r.statoAcube, collegatoA: doc._id,
    acube: { uuid: r.uuid, documentNumber: r.documentNumber, documentDate: r.documentDate },
    numero: r.documentNumber,
  });
}

/** Fattura scartata: re-invio tramite A-Cube (stesso numero e data, entro 5 giorni). */
async function resendInvoice(tenantId, id) {
  const { doc } = await load(tenantId, id);
  if (doc.tipo !== 'fattura' || doc.stato !== 'scartato') throw new AppError('Re-invio possibile solo per fatture scartate', 409);
  const r = await acube().general().resendInvoice(doc.acube.uuid, { tenantId, documentId: doc._id, operation: 'invoice.resend' });
  const nuovo = await FiscalDocument.create({
    ...doc.toObject(), _id: undefined, createdAt: undefined, updatedAt: undefined,
    stato: 'in_invio', statoAcube: 'waiting', errore: undefined, notificheSdi: [], collegatoA: doc._id,
    acube: { uuid: r?.uuid },
  });
  doc.stato = 'archiviato';
  await doc.save();
  return nuovo;
}

async function archiveRejectedInvoice(tenantId, id) {
  const { doc } = await load(tenantId, id);
  if (doc.stato !== 'scartato') throw new AppError('Si archiviano solo fatture scartate', 409);
  await acube().general().archiveRejectedInvoice(doc.acube.uuid, { tenantId, documentId: doc._id, operation: 'invoice.archive-rejected' });
  doc.stato = 'archiviato';
  await doc.save();
  return doc;
}

async function preserveInvoice(tenantId, id) {
  const { doc } = await load(tenantId, id);
  if (doc.tipo !== 'fattura' || !doc.acube?.uuid) throw new AppError('Documento non conservabile', 409);
  await acube().general().preserveInvoice(doc.acube.uuid, { tenantId, documentId: doc._id, operation: 'invoice.preserve' });
  doc.conservazione = { stato: 'richiesta', at: new Date() };
  await doc.save();
  return doc;
}

async function invoicePdf(tenantId, id) {
  const { doc } = await load(tenantId, id);
  if (doc.tipo !== 'fattura' || !doc.acube?.uuid) throw new AppError('PDF non disponibile', 404);
  return acube().general().getInvoicePdf(doc.acube.uuid, { tenantId, operation: 'invoice.pdf' });
}

async function refresh(tenantId, id) {
  const { doc, tenant } = await load(tenantId, id);
  if (!doc.acube?.uuid) return doc;
  if (doc.tipo === 'fattura') return require('./emission').refreshInvoice(doc);
  const provider = getReceiptProvider({ ...tenant.toObject(), _id: tenant._id, corrispettiviMode: doc.canale === 'art24' ? 'art24' : 'web' });
  const r = await provider.refresh({ tenant, document: doc, driverId: doc.driverId });
  require('./emission').applyReceiptResult(doc, r);
  await doc.save();
  return doc;
}

module.exports = { voidReceipt, refundReceipt, resendInvoice, archiveRejectedInvoice, preserveInvoice, invoicePdf, refresh };
