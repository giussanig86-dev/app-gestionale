/**
 * Errore Openapi. Le risposte hanno la busta { data, success, message, error }:
 * `error` è il codice applicativo Openapi (es. 338 e_receipts non abilitato, 610 credito
 * insufficiente, 664 store già dismesso), `status` quello HTTP.
 */
class OpenapiError extends Error {
  constructor({ status, method, path, body }) {
    const message = body && typeof body === 'object' ? body.message : typeof body === 'string' ? body.slice(0, 500) : '';
    const code = body && typeof body === 'object' && body.error != null ? Number(body.error) : undefined;
    super(`Openapi ${method} ${path} → ${status}${code ? ` [${code}]` : ''}${message ? `: ${message}` : ''}`);
    this.name = 'OpenapiError';
    this.status = status;
    this.method = method;
    this.path = path;
    this.body = body;
    this.code = code;
    this.detail = message || undefined;
    // usati da errorClassifier/handleFailure
    this.error_code = code ? String(code) : undefined;
    this.error_message = message || undefined;
  }
}

/** Codici Openapi noti (dalla specifica Invoice 1.9.1). */
const CODES = {
  SERVICE_DISABLED: 338,
  NOT_VOIDABLE: 311,
  RETURN_QTY_EXCEEDED: 490,
  INSUFFICIENT_CREDIT: 610,
  STORE_DISMISSED: 666,
  STORE_ALREADY_DISMISSED: 664,
  BAD_YEARS: 669,
  CONFIG_FIELD_NOT_EDITABLE: 670,
};

module.exports = { OpenapiError, CODES };
