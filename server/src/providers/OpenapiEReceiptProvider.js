/**
 * Openapi E-Receipts: documento commerciale emesso tramite il PEM (store) che Openapi
 * gestisce per la configurazione IT del cliente. Emissione sincrona: la risposta
 * contiene già numero e data del documento.
 *
 * deps:
 *  - api: client Openapi (src/openapi/api.js)
 *  - resolveTarget(ctx) → { storeId, crId, cashierId, cashRegister } (cassa/cassiere dell'autista)
 */
const ReceiptProvider = require('./ReceiptProvider');
const { buildOpenapiEReceipt } = require('../fiscal/receiptBuilder');
const { OPENAPI_ERECEIPT } = require('../fiscal/status');

/** Errore che indica la sessione di cassa aperta da oltre 24 ore (serve la chiusura). */
const NEEDS_CLOSE = /(24\s*(h|hours|ore)|chiusura|daily clos|must be closed|session.*(open|expired))/i;

function normalize(r = {}) {
  return {
    uuid: r.id,
    statoAcube: r.status,
    stato: OPENAPI_ERECEIPT[r.status] || 'in_invio',
    documentNumber: r.document_number || undefined,
    documentDate: r.document_date || undefined,
    errore: r.status === 'error' ? { codice: 'error', messaggio: 'Openapi: documento in errore' } : undefined,
    raw: r,
  };
}

class OpenapiEReceiptProvider extends ReceiptProvider {
  constructor({ api, resolveTarget }) {
    super();
    this.api = api;
    this.resolveTarget = resolveTarget || (async () => ({}));
  }

  get canale() { return 'openapi'; }

  buildPayload(ctx) {
    return buildOpenapiEReceipt(ctx);
  }

  async issue(ctx) {
    const target = await this.resolveTarget(ctx);
    const body = this.buildPayload({ ...ctx, storeId: target.storeId, crId: target.crId, cashierId: target.cashierId });
    const log = { tenantId: ctx.tenant._id, documentId: ctx.document?._id, operation: 'openapi.ereceipt.issue' };
    let r;
    try {
      r = await this.api.createEReceipt(body, log);
    } catch (e) {
      // Sessione aperta da più di 24 ore: chiusura giornaliera e un solo nuovo tentativo
      if (!target.storeId || !NEEDS_CLOSE.test(e.detail || e.message || '')) throw e;
      await this.api.storeAction(target.storeId, 'close', {}, { ...log, operation: 'openapi.store.close' });
      r = await this.api.createEReceipt(body, log);
    }
    return {
      ...normalize(r),
      payload: body,
      cashRegisterId: target.cashRegister?._id,
      pemSerial: target.pemSerial || target.cashRegister?.pemSerial,
    };
  }

  async void({ tenant, document }) {
    const r = await this.api.voidEReceipt(document.acube.uuid, { tenantId: tenant._id, documentId: document._id, operation: 'openapi.ereceipt.void' });
    return { ...normalize(r), stato: 'annullato' };
  }

  /** items: [{ id: indice riga 1-based, quantity }] */
  async refund({ tenant, document, items }) {
    const body = { items: items.map((i) => ({ id: Number(i.id), quantity: Number(i.quantity).toFixed(2) })) };
    const r = await this.api.returnEReceipt(document.acube.uuid, body, { tenantId: tenant._id, documentId: document._id, operation: 'openapi.ereceipt.return' });
    return normalize(r);
  }

  async refresh({ tenant, document }) {
    return normalize(await this.api.getEReceipt(document.acube.uuid, { tenantId: tenant._id, documentId: document._id, operation: 'openapi.ereceipt.get' }));
  }

  /**
   * Dopo un errore di rete l'emissione potrebbe essere andata a buon fine: si cerca uno
   * scontrino creato dopo il documento, con lo stesso importo e non ancora collegato.
   */
  async findOrphan({ tenant, document, usedIds = new Set() }) {
    const since = new Date(document.createdAt.getTime() - 60000);
    const day = since.toISOString().slice(0, 10);
    const list = await this.api.listEReceipts(
      { fiscal_id: tenant.partitaIva, type: 'sale', created_at: day, limit: 100 },
      { tenantId: tenant._id, documentId: document._id, operation: 'openapi.ereceipt.orphan-check' },
    ) || [];
    const hit = list.find((r) => !usedIds.has(r.id)
      && (!r.created_at || new Date(r.created_at) >= since)
      && Math.abs(Number(r.total_amount) - document.totale) < 0.005);
    return hit ? normalize(hit) : null;
  }
}

OpenapiEReceiptProvider.NEEDS_CLOSE = NEEDS_CLOSE;
module.exports = OpenapiEReceiptProvider;
