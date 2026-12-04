/** Factory: sceglie il provider in base al flag del tenant. */
const WebAdeProvider = require('./WebAdeProvider');
const Art24Provider = require('./Art24Provider');

function getReceiptProvider(tenant, deps = {}) {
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

module.exports = { getReceiptProvider, WebAdeProvider, Art24Provider };
