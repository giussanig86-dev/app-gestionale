/**
 * Interfaccia unica per l'emissione dei corrispettivi (§3).
 * Il passaggio di un cliente da un binario all'altro è solo il cambio di tenant.corrispettiviMode.
 *
 * Ogni metodo restituisce un esito normalizzato:
 *   { uuid, stato, statoAcube, documentNumber, transactionId, documentDate, pdfUrl, errore? }
 */
class ReceiptProvider {
  /** @returns {'web_ade'|'art24'} */
  get canale() { throw new Error('non implementato'); }
  /** Emette lo scontrino. ctx: { tenant, lines, metodoPagamento, email, driver, document } */
  async issue(_ctx) { throw new Error('non implementato'); }
  /** Annulla lo scontrino. ctx: { tenant, document } */
  async void(_ctx) { throw new Error('non implementato'); }
  /** Reso parziale o totale. ctx: { tenant, document, items: [{ id, quantity }] } */
  async refund(_ctx) { throw new Error('non implementato'); }
  /** Rilegge lo stato da A-Cube. */
  async refresh(_ctx) { throw new Error('non implementato'); }
}

module.exports = ReceiptProvider;
