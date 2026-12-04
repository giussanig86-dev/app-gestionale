/**
 * Punto d'ingresso unico verso A-Cube. Collega token, mTLS e log invii.
 *
 *   const acube = require('./acube');
 *   await acube.general().sendInvoice(payload, { tenantId, operation: 'invoice.send' });
 *   await acube.mf1Fiscal(cashRegisterCreds).issueReceipt(body, ctx);
 */
const { Agent } = require('undici');
const { env } = require('../config/env');
const auth = require('./auth');
const { createHttp } = require('./http');
const { createGeneralApi } = require('./general');
const { createMf1Api, createMf1FiscalApi } = require('./mf1');
const { createMf2Api } = require('./mf2');

let onCall = async (entry) => {
  // Import ritardato: il modello serve solo a runtime, non nei test unitari.
  const FiscalLog = require('../models/FiscalLog');
  await FiscalLog.create({
    tenantId: entry.tenantId,
    userId: entry.userId,
    operation: entry.operation || `${entry.method} ${entry.path}`,
    channel: entry.channel,
    method: entry.method,
    path: entry.path,
    status: entry.status,
    ok: entry.ok,
    request: entry.request,
    response: entry.response,
    durationMs: entry.durationMs,
  });
};

function setCallLogger(fn) { onCall = fn; }
const logger = (channel) => (entry) => onCall({ ...entry, channel });

const studioToken = ({ force } = {}) => auth.getToken(auth.studioCredentials(), { force });
const userToken = (creds) => ({ force } = {}) => auth.getToken(creds, { force });

let generalApi;
function general() {
  if (!generalApi) {
    generalApi = createGeneralApi(createHttp({ baseUrl: env.ACUBE_API_URL, tokenProvider: studioToken, onCall: logger('general') }));
  }
  return generalApi;
}

let mf2Api;
function mf2() {
  if (!mf2Api) {
    mf2Api = createMf2Api(createHttp({ baseUrl: env.ACUBE_ERECEIPTS_URL, tokenProvider: studioToken, onCall: logger('mf2') }));
  }
  return mf2Api;
}

/** MF1 gestionale con le credenziali del merchant (o del cassiere). */
function mf1({ email, password }) {
  return createMf1Api(createHttp({
    baseUrl: env.ACUBE_ERECEIPTS_URL, tokenProvider: userToken({ email, password }), onCall: logger('mf1'),
  }));
}

const agents = new Map();
/** MF1 fiscale: Bearer del cassiere + certificato mTLS della cassa. */
function mf1Fiscal({ email, password, certificate, privateKey, cacheKey }) {
  let dispatcher = cacheKey && agents.get(cacheKey);
  if (!dispatcher) {
    dispatcher = new Agent({ connect: { cert: certificate, key: privateKey } });
    if (cacheKey) agents.set(cacheKey, dispatcher);
  }
  return createMf1FiscalApi(createHttp({
    baseUrl: env.ACUBE_ERECEIPTS_URL, tokenProvider: userToken({ email, password }), dispatcher, onCall: logger('mf1'),
  }));
}

function dropCashRegisterAgent(cacheKey) {
  const a = agents.get(cacheKey);
  if (a) { a.close().catch(() => {}); agents.delete(cacheKey); }
}

module.exports = { general, mf2, mf1, mf1Fiscal, dropCashRegisterAgent, setCallLogger };
