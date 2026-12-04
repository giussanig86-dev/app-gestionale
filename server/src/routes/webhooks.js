const crypto = require('crypto');
const router = require('express').Router();
const asyncHandler = require('../utils/asyncHandler');
const { env } = require('../config/env');
const webhooks = require('../services/webhooks');

function authorized(req, token = env.ACUBE_WEBHOOK_TOKEN) {
  if (!token) return env.NODE_ENV !== 'production';
  const expected = Buffer.from(`Bearer ${token}`);
  const got = Buffer.from(String(req.headers.authorization || ''));
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

router.post('/acube/:event', asyncHandler(async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'non autorizzato' });
  const out = await webhooks.handle(req.params.event, req.body || {});
  res.json({ ok: true, kind: out.kind });
}));

/** Callback Openapi (customer-invoice, supplier-invoice): JSON con Bearer nell'header configurato. */
router.post('/openapi/:event', asyncHandler(async (req, res) => {
  if (!authorized(req, env.OPENAPI_WEBHOOK_TOKEN)) return res.status(401).json({ error: 'non autorizzato' });
  let payload = req.body || {};
  // method "POST" di Openapi: form-urlencoded con il JSON nel campo "data"
  if (typeof payload.data === 'string') { try { payload = { data: JSON.parse(payload.data) }; } catch { /* resta com'è */ } }
  const out = await webhooks.handleOpenapi(req.params.event, payload);
  res.json({ ok: true, kind: out.kind });
}));

module.exports = router;
