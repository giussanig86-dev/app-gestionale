/**
 * Factory: sceglie il provider degli scontrini in base al cliente.
 *  - fornitore "openapi"            → Openapi E-Receipts;
 *  - fornitore "acube" (default)    → binario A (web AdE) o B (art. 24) secondo corrispettiviMode.
 */
const WebAdeProvider = require('./WebAdeProvider');
const Art24Provider = require('./Art24Provider');
const OpenapiEReceiptProvider = require('./OpenapiEReceiptProvider');

function getReceiptProvider(tenant, deps = {}) {
  if (tenant.fornitore === 'openapi') {
    return new OpenapiEReceiptProvider({
      api: deps.openapiApi || require('../openapi').api(),
      resolveTarget: deps.openapiTargetResolver || require('../services/cashRegisters').resolveOpenapiTarget,
    });
  }
  const mode = tenant.corrispettiviMode || 'web';
  if (mode === 'art24') {
    const resolver = deps.cashRegisterResolver || require('../services/cashRegisters').resolveForReceipt;
    return new Art24Provider(resolver);
  }
  if (mode === 'web') {
    const api = deps.generalApi || require('../acube').general();
    return new WebAdeProvider(api);
  }
  throw new Error(`corrispettiviMode sconosciuto: ${mode}`);
}

/**
 * Provider con cui un documento è stato emesso: annulli, resi e aggiornamenti vanno sullo
 * stesso canale anche se nel frattempo il cliente ha cambiato fornitore o binario.
 */
function providerForDocument(tenant, doc, deps = {}) {
  const base = typeof tenant.toObject === 'function' ? { ...tenant.toObject(), _id: tenant._id } : { ...tenant };
  if (doc.canale === 'openapi') return getReceiptProvider({ ...base, fornitore: 'openapi' }, deps);
  return getReceiptProvider({ ...base, fornitore: 'acube', corrispettiviMode: doc.canale === 'art24' ? 'art24' : 'web' }, deps);
}

/** Canale di un nuovo scontrino per il cliente. */
function receiptChannel(tenant) {
  if (tenant.fornitore === 'openapi') return 'openapi';
  return tenant.corrispettiviMode === 'art24' ? 'art24' : 'web_ade';
}

module.exports = { getReceiptProvider, providerForDocument, receiptChannel, WebAdeProvider, Art24Provider, OpenapiEReceiptProvider };
