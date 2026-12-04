const crypto = require('crypto');
const router = require('express').Router();
const asyncHandler = require('../utils/asyncHandler');
const { env } = require('../config/env');
const webhooks = require('../services/webhooks');

function authorized(req) {
  if (!env.ACUBE_WEBHOOK_TOKEN) return env.NODE_ENV !== 'production';
  const expected = Buffer.from(`Bearer ${env.ACUBE_WEBHOOK_TOKEN}`);
  const got = Buffer.from(String(req.headers.authorization || ''));
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

router.post('/acube/:event', asyncHandler(async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'non autorizzato' });
  const out = await webhooks.handle(req.params.event, req.body || {});
  res.json({ ok: true, kind: out.kind });
}));

module.exports = router;
