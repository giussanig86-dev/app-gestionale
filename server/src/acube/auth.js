/**
 * Login A-Cube: POST {loginUrl}/login {email, password} → {token} (JWT).
 * Cache per email: il token dello studio (Supplier/API generale) e quelli dei
 * merchant/cassieri MF1 convivono.
 */
const { env } = require('../config/env');
const { AcubeError } = require('./errors');

const cache = new Map();
const SAFETY_MS = 5 * 60 * 1000;

function jwtExpiry(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    if (payload.exp) return payload.exp * 1000;
  } catch { /* token non JWT */ }
  return Date.now() + 23 * 3600 * 1000;
}

async function login({ email, password }, { loginUrl = env.ACUBE_LOGIN_URL, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(`${loginUrl}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.token) throw new AcubeError({ status: res.status, method: 'POST', path: '/login', body });
  return body.token;
}

async function getToken(credentials = studioCredentials(), opts = {}) {
  const hit = cache.get(credentials.email);
  if (!opts.force && hit && hit.expiresAt - SAFETY_MS > Date.now()) return hit.token;
  const token = await login(credentials, opts);
  cache.set(credentials.email, { token, expiresAt: jwtExpiry(token) });
  return token;
}

function invalidate(email) { cache.delete(email); }
function clearCache() { cache.clear(); }

function studioCredentials() {
  if (!env.ACUBE_EMAIL || !env.ACUBE_PASSWORD) throw new Error('ACUBE_EMAIL / ACUBE_PASSWORD non configurate');
  return { email: env.ACUBE_EMAIL, password: env.ACUBE_PASSWORD };
}

module.exports = { login, getToken, invalidate, clearCache, studioCredentials, jwtExpiry };
