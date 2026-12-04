/** Mappature degli stati A-Cube/SdI/AdE verso lo stato interno del documento. */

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

const FINAL_OK = new Set(['inviato', 'consegnato', 'non_consegnato', 'accettato']);

module.exports = { INVOICE_MARKING, fromSdiNotification, WEB_RECEIPT, MF1_RECEIPT, FINAL_OK };
