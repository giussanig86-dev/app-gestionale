/**
 * Trasporto HTTP verso A-Cube (e Openapi, con errorClass dedicata).
 *  - Bearer con refresh automatico su 401 (un solo tentativo);
 *  - mTLS opzionale tramite un dispatcher undici (casse MF1);
 *  - ogni chiamata passa da `onCall` (log invii, §5) con i segreti rimossi.
 */
const { AcubeError } = require('./errors');
const { redact, truncate } = require('../utils/redact');

function buildQuery(query) {
  if (!query) return '';
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach((x) => qs.append(k, x));
    else qs.append(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

function createHttp({ baseUrl, tokenProvider, dispatcher, onCall, fetchImpl = fetch, defaultHeaders = {}, errorClass, retryOn401 = true }) {
  async function request(method, path, { body, query, headers = {}, raw = false, logBody = true, context = {} } = {}) {
    const url = `${baseUrl}${path}${buildQuery(query)}`;
    const isBinary = Buffer.isBuffer(body);
    // corpo già serializzato (es. XML FatturaPA verso Openapi): Content-Type dagli header
    const isText = typeof body === 'string';
    const started = Date.now();
    let attempt = 0;
    let res;
    let parsed;

    while (true) {
      const token = tokenProvider ? await tokenProvider({ force: attempt > 0 }) : null;
      res = await fetchImpl(url, {
        method,
        headers: {
          Accept: 'application/json',
          ...(body !== undefined && !isBinary && !isText ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...defaultHeaders,
          ...headers,
        },
        body: body === undefined ? undefined : isBinary || isText ? body : JSON.stringify(body),
        ...(dispatcher ? { dispatcher } : {}),
      });
      if (res.status === 401 && tokenProvider && retryOn401 && attempt === 0) { attempt += 1; continue; }
      break;
    }

    if (raw && res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      await log({ status: res.status, response: `[binario ${buf.length} byte]` });
      return { buffer: buf, contentType: res.headers.get('content-type') };
    }

    const text = await res.text();
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
    await log({ status: res.status, response: parsed });

    if (!res.ok) throw new (errorClass || AcubeError)({ status: res.status, method, path, body: parsed });
    return parsed;

    async function log({ status, response }) {
      if (!onCall) return;
      try {
        await onCall({
          ...context,
          method,
          path,
          status,
          ok: status >= 200 && status < 300,
          request: logBody ? truncate(redact(isBinary ? `[binario ${body.length} byte]` : body)) : '[omesso]',
          response: truncate(redact(response)),
          durationMs: Date.now() - started,
        });
      } catch (e) {
        console.error('Log invio fiscale fallito:', e.message);
      }
    }
  }

  return {
    request,
    get: (p, o) => request('GET', p, o),
    post: (p, body, o) => request('POST', p, { ...o, body }),
    put: (p, body, o) => request('PUT', p, { ...o, body }),
    patch: (p, body, o) => request('PATCH', p, { ...o, body }),
    del: (p, o) => request('DELETE', p, o),
  };
}

/** Normalizza le collection Hydra o array semplici. */
function members(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res['hydra:member'])) return res['hydra:member'];
  if (res && Array.isArray(res.member)) return res.member;
  return [];
}

module.exports = { createHttp, buildQuery, members };
