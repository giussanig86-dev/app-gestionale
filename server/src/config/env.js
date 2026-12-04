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

const e = process.env;
const ACUBE_ENV = e.ACUBE_ENV === 'production' ? 'production' : 'sandbox';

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

function assertProductionReady() {
  const missing = ['JWT_SECRET', 'ENCRYPTION_KEY', 'ACUBE_EMAIL', 'ACUBE_PASSWORD', 'ACUBE_WEBHOOK_TOKEN']
    .filter((k) => !env[k]);
  if (missing.length) throw new Error(`Variabili d'ambiente mancanti: ${missing.join(', ')}`);
  if (!/^[0-9a-f]{64}$/i.test(env.ENCRYPTION_KEY)) throw new Error('ENCRYPTION_KEY deve essere di 64 caratteri esadecimali');
}

module.exports = { env, assertProductionReady, ACUBE_URLS };
