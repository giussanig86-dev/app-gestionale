class AcubeError extends Error {
  constructor({ status, method, path, body }) {
    const detail = extractMessage(body);
    super(`A-Cube ${method} ${path} → ${status}${detail ? `: ${detail}` : ''}`);
    this.name = 'AcubeError';
    this.status = status;
    this.method = method;
    this.path = path;
    this.body = body;
    this.detail = detail;
  }
}

/** Messaggio leggibile da risposte Hydra/problem+json/ConstraintViolation. */
function extractMessage(body) {
  if (!body) return '';
  if (typeof body === 'string') return body.slice(0, 500);
  const parts = [];
  for (const k of ['hydra:description', 'detail', 'message', 'error', 'title']) {
    if (typeof body[k] === 'string' && !parts.includes(body[k])) parts.push(body[k]);
  }
  if (Array.isArray(body.violations)) {
    parts.push(body.violations.map((v) => `${v.propertyPath}: ${v.message}`).join('; '));
  }
  if (Array.isArray(body.detail)) {
    parts.push(body.detail.map((d) => `${(d.loc || []).join('.')}: ${d.msg}`).join('; '));
  }
  return parts.filter(Boolean).join(' | ');
}

module.exports = { AcubeError, extractMessage };
