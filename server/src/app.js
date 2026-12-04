const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');
const fs = require('fs');
const { env } = require('./config/env');
const errorHandler = require('./middleware/errorHandler');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: false }));
  app.use(express.json({ limit: '5mb' }));
  // callback Openapi con method "POST" (form-urlencoded): il JSON arriva nel campo "data"
  app.use('/api/webhooks/openapi', express.urlencoded({ extended: false, limit: '5mb' }));
  if (env.NODE_ENV !== 'test') app.use(morgan('tiny'));

  app.get('/api/health', (_req, res) => res.json({ ok: true, acube: env.ACUBE_ENV, openapi: env.OPENAPI_ENV }));
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/webhooks', require('./routes/webhooks'));
  app.use('/api/studio', require('./routes/studio'));
  app.use('/api/t', require('./routes/tenant'));
  app.use('/api/public', require('./routes/public'));

  // In produzione il server serve anche il client compilato
  const dist = path.join(__dirname, '../../client/dist');
  if (fs.existsSync(dist)) {
    // il modulo di prenotazione si può incorporare in iframe nel sito del cliente NCC
    app.use('/prenota', (_req, res, next) => {
      res.removeHeader('X-Frame-Options');
      const csp = res.get('Content-Security-Policy');
      if (csp) res.set('Content-Security-Policy', csp.replace(/frame-ancestors [^;]+/, 'frame-ancestors *'));
      next();
    });
    app.use(express.static(dist));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use((_req, res) => res.status(404).json({ error: 'Non trovato' }));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
