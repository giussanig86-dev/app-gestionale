require('dotenv').config();

const ACUBE_URLS = {
  sandbox: {
    login: 'https://common-sandbox.api.acubeapi.com',
    api: 'https://api-sandbox.acubeapi.com',
    ereceipts: 'https://ereceipts-it-sandbox.acubeapi.com',
  },
  production: {
    login: 'https://common.api.acubeapi.com',
    api: 'https://api.acubeapi.com',
    ereceipts: 'https://ereceipts-it.acubeapi.com',
  },
};

const OPENAPI_URLS = {
  sandbox: 'https://test.invoice.openapi.com',
  production: 'https://invoice.openapi.com',
};

const e = process.env;
const ACUBE_ENV = e.ACUBE_ENV === 'production' ? 'production' : 'sandbox';
const OPENAPI_ENV = e.OPENAPI_ENV === 'production' ? 'production' : 'sandbox';

const env = {
  NODE_ENV: e.NODE_ENV || 'development',
  PORT: Number(e.PORT || 4000),
  PUBLIC_BASE_URL: e.PUBLIC_BASE_URL || 'http://localhost:4000',
  CLIENT_ORIGIN: e.CLIENT_ORIGIN || 'http://localhost:5173',
  MONGO_URI: e.MONGO_URI || 'mongodb://localhost:27017/gestionale-ncc',
  JWT_SECRET: e.JWT_SECRET || (e.NODE_ENV === 'test' ? 'test-secret' : ''),
  ENCRYPTION_KEY: e.ENCRYPTION_KEY || (e.NODE_ENV === 'test' ? '0'.repeat(64) : ''),
  ACUBE_ENV,
  ACUBE_LOGIN_URL: e.ACUBE_LOGIN_URL || ACUBE_URLS[ACUBE_ENV].login,
  ACUBE_API_URL: e.ACUBE_API_URL || ACUBE_URLS[ACUBE_ENV].api,
  ACUBE_ERECEIPTS_URL: e.ACUBE_ERECEIPTS_URL || ACUBE_URLS[ACUBE_ENV].ereceipts,
  ACUBE_EMAIL: e.ACUBE_EMAIL || '',
  ACUBE_PASSWORD: e.ACUBE_PASSWORD || '',
  ACUBE_WEBHOOK_TOKEN: e.ACUBE_WEBHOOK_TOKEN || '',
  // Openapi (Invoice API: fatture SdI + E-Receipts). Token statico generato dalla console Openapi.
  OPENAPI_ENV,
  OPENAPI_URL: e.OPENAPI_URL || OPENAPI_URLS[OPENAPI_ENV],
  OPENAPI_TOKEN: e.OPENAPI_TOKEN || '',
  OPENAPI_WEBHOOK_TOKEN: e.OPENAPI_WEBHOOK_TOKEN || '',
  // Fornitore fiscale di default per i nuovi clienti: acube | openapi
  FORNITORE_DEFAULT: e.FORNITORE_DEFAULT === 'openapi' ? 'openapi' : 'acube',
  // Monitoraggio voli (AviationStack o compatibile) e treni (ViaggiaTreno)
  FLIGHT_API_URL: e.FLIGHT_API_URL || 'https://api.aviationstack.com/v1/flights',
  FLIGHT_API_KEY: e.FLIGHT_API_KEY || '',
  TRAIN_API_URL: e.TRAIN_API_URL || 'https://www.viaggiatreno.it/infomobilita/resteasy/viaggiatreno',
  STUDIO_ALERT_EMAILS: (e.STUDIO_ALERT_EMAILS || '').split(',').map((s) => s.trim()).filter(Boolean),
  SMTP: {
    host: e.SMTP_HOST || '',
    port: Number(e.SMTP_PORT || 587),
    user: e.SMTP_USER || '',
    password: e.SMTP_PASSWORD || '',
    from: e.SMTP_FROM || 'gestionale-ncc@localhost',
  },
  DISABLE_JOBS: e.DISABLE_JOBS === 'true',
};

/**
 * In produzione servono le credenziali del fornitore effettivamente usato:
 * A-Cube se ACUBE_EMAIL è impostata, Openapi se OPENAPI_TOKEN è impostato (almeno uno dei due).
 */
function assertProductionReady() {
  const required = ['JWT_SECRET', 'ENCRYPTION_KEY'];
  const acube = Boolean(env.ACUBE_EMAIL);
  const openapi = Boolean(env.OPENAPI_TOKEN);
  if (acube || !openapi) required.push('ACUBE_EMAIL', 'ACUBE_PASSWORD', 'ACUBE_WEBHOOK_TOKEN');
  if (openapi) required.push('OPENAPI_WEBHOOK_TOKEN');
  const missing = required.filter((k) => !env[k]);
  if (missing.length) throw new Error(`Variabili d'ambiente mancanti: ${missing.join(', ')}`);
  if (!/^[0-9a-f]{64}$/i.test(env.ENCRYPTION_KEY)) throw new Error('ENCRYPTION_KEY deve essere di 64 caratteri esadecimali');
}

module.exports = { env, assertProductionReady, ACUBE_URLS, OPENAPI_URLS };
