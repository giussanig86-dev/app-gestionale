/**
 * Rimuove i segreti da qualunque oggetto prima di scriverlo nei log o nel DB.
 * Regola §9 del brief: credenziali AdE, chiavi private e PKCS#12 mai nei log.
 */
const SECRET_KEYS = /^(password|pin|private_key|privateKey|pkcs12|pkcs12_password|registration_key|token|authorization|authentication_token|certificate|cert|key)$/i;

function redact(value, depth = 0) {
  if (depth > 12 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (Buffer.isBuffer(value)) return `[buffer ${value.length} byte]`;
  if (typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SECRET_KEYS.test(k) ? '[REDACTED]' : redact(v, depth + 1);
  }
  return out;
}

function truncate(value, max = 20000) {
  if (value === undefined) return undefined;
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  if (s && s.length > max) return `${s.slice(0, max)}…[troncato]`;
  return typeof value === 'string' ? value : JSON.parse(s);
}

module.exports = { redact, truncate };
