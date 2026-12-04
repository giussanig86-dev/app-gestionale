/**
 * Punto d'ingresso verso Openapi (fornitore alternativo ad A-Cube, scelto per cliente).
 *
 *   const openapi = require('./openapi');
 *   await openapi.api().createEReceipt(body, { tenantId, operation: 'openapi.ereceipt.issue' });
 *
 * Un solo token (account Openapi dello studio) per tutti i clienti: ogni cliente è una
 * "configurazione IT" identificata dalla partita IVA. Ogni chiamata finisce nel log invii.
 */
const { env } = require('../config/env');
const { createHttp } = require('../acube/http');
const { createOpenapiApi } = require('./api');
const { OpenapiError, CODES } = require('./errors');

let onCall = async (entry) => {
  const FiscalLog = require('../models/FiscalLog');
  await FiscalLog.create({
    tenantId: entry.tenantId,
    userId: entry.userId,
    documentId: entry.documentId,
    operation: entry.operation || `${entry.method} ${entry.path}`,
    channel: 'openapi',
    method: entry.method,
    path: entry.path,
    status: entry.status,
    ok: entry.ok,
    request: entry.request,
    response: entry.response,
    durationMs: entry.durationMs,
  });
};

function setCallLogger(fn) { onCall = fn; api.reset(); }

function tokenProvider() {
  if (!env.OPENAPI_TOKEN) throw new Error('OPENAPI_TOKEN non configurato');
  return env.OPENAPI_TOKEN;
}

let instance;
function api() {
  if (!instance) {
    instance = createOpenapiApi(createHttp({
      baseUrl: env.OPENAPI_URL,
      tokenProvider,
      retryOn401: false, // token statico: un 401 non si risolve ritentando
      errorClass: OpenapiError,
      onCall: (e) => onCall(e),
    }));
  }
  return instance;
}
api.reset = () => { instance = undefined; };

module.exports = { api, setCallLogger, OpenapiError, CODES };
