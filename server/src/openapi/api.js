/**
 * Client Openapi "Invoice" (solo endpoint /IT-*), specifica in docs/openapi/openapi-invoice-it.json.
 *
 * Ogni metodo accetta come ultimo argomento il contesto di log ({ tenantId, documentId, operation }).
 * Le risposte JSON vengono "spacchettate": si restituisce `data` (o, per le azioni sugli store,
 * l'intera busta, che contiene anche `event_id`). Una risposta 2xx con success:false diventa errore.
 */
const { OpenapiError } = require('./errors');

const enc = encodeURIComponent;

function unwrap(res, { method, path }) {
  if (res && typeof res === 'object' && !Array.isArray(res) && 'success' in res) {
    if (res.success === false) throw new OpenapiError({ status: 200, method, path, body: res });
    return res.data;
  }
  return res;
}

function createOpenapiApi(http) {
  const call = async (method, path, opts = {}, ctx = {}) => {
    const res = await http.request(method, path, { ...opts, context: ctx });
    return opts.envelope ? res : unwrap(res, { method, path });
  };
  const xml = (body) => ({ body, headers: { 'Content-Type': 'application/xml' } });
  const pdf = { raw: true, headers: { Accept: 'application/pdf', 'Content-Type': 'application/pdf' } };

  return {
    // ── Configurazione IT (una per partita IVA) ──
    createConfiguration: (body, ctx) => call('POST', '/IT-configurations', { body }, ctx),
    getConfiguration: (fiscalId, ctx) => call('GET', `/IT-configurations/${enc(fiscalId)}`, {}, ctx),
    patchConfiguration: (fiscalId, body, ctx) => call('PATCH', `/IT-configurations/${enc(fiscalId)}`, { body }, ctx),
    /** Aggiunge registratori di cassa a uno store esistente. */
    patchStore: (fiscalId, storeId, body, ctx) => call('PATCH', `/IT-configurations/${enc(fiscalId)}/stores/${enc(storeId)}`, { body }, ctx),

    // ── Cassieri ──
    createCashier: (body, ctx) => call('POST', '/IT-cashiers', { body }, ctx),
    deactivateCashier: (id, ctx) => call('DELETE', `/IT-cashiers/${enc(id)}`, {}, ctx),

    // ── Store (PEM) ──
    /** close | emergency-report | offline-communication | inactivity-communication */
    storeAction: (storeId, action, body, ctx) => call('POST', `/IT-store/${enc(storeId)}/${enc(action)}`, { body: body || {}, envelope: true }, ctx),
    /** Riattivazione o pagamento anticipato: { active: true, years } */
    renewStore: (storeId, body, ctx) => call('PATCH', `/IT-store/${enc(storeId)}`, { body }, ctx),
    listStoreEvents: (query, ctx) => call('GET', '/IT-store-events', { query }, ctx),

    // ── E-Receipts (documento commerciale tramite PEM Openapi) ──
    createEReceipt: (body, ctx) => call('POST', '/IT-e-receipts', { body }, ctx),
    listEReceipts: (query, ctx) => call('GET', '/IT-e-receipts', { query }, ctx),
    getEReceipt: (id, ctx) => call('GET', `/IT-e-receipts/${enc(id)}`, {}, ctx),
    getEReceiptPdf: (id, ctx) => call('GET', `/IT-e-receipts/${enc(id)}`, pdf, ctx),
    voidEReceipt: (id, ctx) => call('DELETE', `/IT-e-receipts/${enc(id)}`, {}, ctx),
    returnEReceipt: (id, body, ctx) => call('PATCH', `/IT-e-receipts/${enc(id)}`, { body }, ctx),
    getReturnableItems: (id, ctx) => call('GET', `/IT-e-receipts/${enc(id)}/returnable-items`, {}, ctx),

    // ── Fatture SdI (XML FatturaPA) ──
    sendInvoice: (xmlBody, ctx) => call('POST', '/IT-invoices', xml(xmlBody), ctx),
    validateInvoice: (xmlBody, ctx) => call('POST', '/IT-invoices_validate', { ...xml(xmlBody), envelope: true }, ctx),
    getInvoice: (id, ctx) => call('GET', `/IT-invoices/${enc(id)}`, {}, ctx),
    getInvoicePdf: (id, ctx) => call('GET', `/IT-invoices/${enc(id)}`, pdf, ctx),
    listInvoices: (query, ctx) => call('GET', '/IT-invoices', { query }, ctx),
    /** Solo ambiente di test: simula l'arrivo di una fattura passiva. */
    simulateSupplierInvoice: (body, ctx) => call('POST', '/IT-invoices_supplier_simulate', { body }, ctx),
  };
}

module.exports = { createOpenapiApi, unwrap };
