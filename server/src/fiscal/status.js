/** Mappature degli stati A-Cube/Openapi/SdI/AdE verso lo stato interno del documento. */

// marking delle fatture A-Cube
const INVOICE_MARKING = {
  waiting: 'in_invio',
  sent: 'inviato',
  delivered: 'consegnato',
  'not-delivered': 'non_consegnato',
  rejected: 'scartato',
  'invoice-error': 'errore',
  quarantena: 'errore',
  accepted: 'accettato',
  refused: 'rifiutato',
};

// tipi di notifica SdI
function fromSdiNotification(type, esito) {
  switch ((type || '').toUpperCase()) {
    case 'RC': return 'consegnato';
    case 'MC': return 'non_consegnato'; // fattura comunque valida: disponibile nel cassetto fiscale
    case 'NS': return 'scartato';
    case 'NE': return esito === 'EC02' ? 'rifiutato' : 'accettato';
    case 'DT': return 'consegnato';
    case 'AT': return 'non_consegnato';
    default: return null;
  }
}

// scontrini API generale: new | retry | submitted | ready | failed | voided
const WEB_RECEIPT = {
  new: 'in_invio', retry: 'in_invio', submitted: 'in_invio', ready: 'inviato', failed: 'errore', voided: 'annullato',
};

// scontrini MF1: ready | sent
const MF1_RECEIPT = { ready: 'inviato', sent: 'inviato' };

// Openapi E-Receipts: ready | sent | voided | error ("sent" è lo stato finale di trasmissione;
// "ready" = documento emesso e firmato dal PEM, trasmissione in corso)
const OPENAPI_ERECEIPT = { ready: 'inviato', sent: 'inviato', voided: 'annullato', error: 'errore' };

// Openapi fatture: details.sdi_status ha la precedenza su state
const OPENAPI_SDI_STATUS = {
  BOOKED: 'in_invio',
  SENT: 'inviato',
  DELIVERED: 'consegnato',
  NOT_DELIVERED: 'non_consegnato', // valida: disponibile nel cassetto fiscale del destinatario
  ACCEPTED: 'accettato',
  REJECTED: 'rifiutato',
  TERMS_EXPIRED: 'consegnato', // PA: decorrenza termini, come la notifica DT
  ERROR: 'scartato', // scarto SdI: correggere e re-inviare entro 5 giorni
  RECEIVED: 'consegnato',
};
const OPENAPI_INVOICE_STATE = { NEW: 'in_invio', SENT: 'inviato', RECEIVED: 'consegnato', DONE: 'consegnato', ERROR: 'scartato' };

function fromOpenapiInvoice(inv = {}) {
  const sdi = inv.details?.sdi_status;
  if (sdi && OPENAPI_SDI_STATUS[sdi]) return OPENAPI_SDI_STATUS[sdi];
  return OPENAPI_INVOICE_STATE[inv.state] || null;
}

const FINAL_OK = new Set(['inviato', 'consegnato', 'non_consegnato', 'accettato']);

module.exports = {
  INVOICE_MARKING, fromSdiNotification, WEB_RECEIPT, MF1_RECEIPT, FINAL_OK,
  OPENAPI_ERECEIPT, OPENAPI_SDI_STATUS, OPENAPI_INVOICE_STATE, fromOpenapiInvoice,
};
