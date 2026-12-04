/**
 * Quale documento emettere alla chiusura della corsa.
 * Ordine: richiesta esplicita sulla corsa > preferenza del committente > B2B → fattura >
 * default del tenant per i privati.
 */
function chooseDocument({ ride, customer, tenant }) {
  if (ride.documentoRichiesto && ride.documentoRichiesto !== 'auto') return ride.documentoRichiesto;
  if (customer?.documento && customer.documento !== 'auto') return customer.documento;
  if (customer?.tipo === 'b2b') return 'fattura';
  return tenant.documentoPrivati || 'scontrino';
}

/** Controlli minimi sul committente prima di emettere fattura. */
function invoiceRecipientProblems(customer) {
  const p = [];
  if (!customer) return ['Per la fattura serve un committente'];
  const estero = customer.nazione && customer.nazione !== 'IT';
  if (!customer.denominazione && !(customer.nome && customer.cognome)) p.push('Denominazione o nome e cognome del committente mancanti');
  if (!estero && !customer.partitaIva && !customer.codiceFiscale) p.push('Partita IVA o codice fiscale del committente mancanti');
  if (!customer.sede?.via || !customer.sede?.comune || !customer.sede?.cap) p.push('Indirizzo del committente incompleto');
  return p;
}

module.exports = { chooseDocument, invoiceRecipientProblems };
