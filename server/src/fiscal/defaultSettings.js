/** Impostazioni globali di default (modificabili dalla console dello studio). */
module.exports = {
  'bollo.soglia': { value: 77.47, descrizione: 'Soglia oltre la quale si applica il bollo virtuale sulle fatture senza IVA' },
  'bollo.importo': { value: 2, descrizione: 'Importo del bollo virtuale' },
  'bollo.addebitaCliente': { value: false, descrizione: 'Se vero, aggiunge in fattura la riga di rivalsa del bollo (art. 15)' },
  'fattura.causaleForfettario': {
    value: "Operazione effettuata ai sensi dell'art. 1, commi da 54 a 89, della Legge n. 190/2014 - Regime forfettario. Compenso non soggetto a ritenuta d'acconto ai sensi dell'art. 1, comma 67, L. 190/2014.",
    descrizione: 'Dicitura in causale per le fatture dei forfettari',
  },
  'fattura.condizioniPagamento': { value: 'TP02', descrizione: 'TP01 a rate, TP02 completo, TP03 anticipo' },
  'incaricato.validitaPasswordGiorni': { value: 90, descrizione: 'Durata della password Fisconline dell\'incaricato' },
  'incaricato.soglieAvviso': { value: [15, 7, 1, 0], descrizione: 'Giorni prima della scadenza in cui avvisare lo studio' },
};
