/**
 * Classifica un errore di invio per decidere il trattamento in coda:
 *  - ade_auth     credenziali dell'incaricato non valide o scadute → coda bloccata, alert immediato
 *  - servizio_ade portale AdE non disponibile                        → ritenta con backoff
 *  - rete         timeout, 5xx, 429                                  → ritenta con backoff
 *  - validazione  400/422, dati errati                               → bloccato, serve correzione
 *  - sdi_scarto   fattura scartata dallo SdI                         → console, resend o archive
 */
const ADE_AUTH = /(credenzial|password|\bpin\b|autenticazion|authenticat|login|fisconline|entratel|unauthori[sz]ed.*ade|scadut|expired|incaricat|delega|incarico)/i;
const NETWORK = /(fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|socket hang up|network|UND_ERR)/i;
const ADE_DOWN = /(non disponibil|unavailable|manutenzion|maintenance|timeout|timed out|portale|servizio.*(sospes|interrott))/i;

function textOf(e) {
  if (!e) return '';
  const parts = [e.message, e.detail, e.error_message, e.error_code, e.errore];
  if (e.body && typeof e.body === 'object') parts.push(e.body.detail, e.body.message, e.body['hydra:description'], e.body.error_message, e.body.error_code);
  if (typeof e.body === 'string') parts.push(e.body);
  return parts.filter(Boolean).join(' ');
}

function classify(err, { event } = {}) {
  if (event === 'receipt-credentials') return 'ade_auth';
  if (event === 'receipt-retry') return 'servizio_ade';
  const text = textOf(err);
  const status = err?.status;
  if (ADE_AUTH.test(text)) return 'ade_auth';
  if (ADE_DOWN.test(text)) return 'servizio_ade';
  if (!status && (NETWORK.test(text) || NETWORK.test(err?.cause?.code || ''))) return 'rete';
  if (!status || status >= 500 || status === 429 || status === 408) return status ? 'rete' : (text ? 'sconosciuto' : 'rete');
  if (status === 400 || status === 422 || status === 409) return 'validazione';
  if (err?.name === 'OpenapiError') {
    // 403: store/cassa/cassiere non della configurazione; 401: token Openapi non valido → serve intervento
    if (status === 401 || status === 403) return 'validazione';
    if (status === 402) return 'sconosciuto'; // credito wallet insufficiente: si ritenta dopo la ricarica
  }
  if (status === 401 || status === 403) return 'rete'; // token A-Cube: il client lo rinnova, poi si ritenta
  return 'sconosciuto';
}

const RETRYABLE = new Set(['rete', 'servizio_ade', 'sconosciuto']);
// minuti di attesa per tentativo
const BACKOFF = [1, 5, 15, 30, 60, 180, 360, 720];

function nextAttemptAt(attempt, now = new Date()) {
  const m = BACKOFF[Math.min(attempt, BACKOFF.length - 1)];
  return new Date(now.getTime() + m * 60000);
}

module.exports = { classify, RETRYABLE, BACKOFF, nextAttemptAt, textOf };
