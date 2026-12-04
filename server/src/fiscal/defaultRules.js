/**
 * Valori di DEFAULT della tabella regole IVA, caricati dal seed.
 * Le regole senza "validata: true" vanno confermate dallo studio dalla console prima del go-live.
 * Il codice non contiene altre aliquote.
 */
module.exports = [
  {
    regimeFiscale: 'forfettario', tipoAttivita: '*', tipoServizio: '*', voce: '*',
    aliquota: 0, natura: 'N2.2',
    riferimentoNormativo: 'Art. 1 c. 54-89 L. 190/2014',
    descrizione: 'Forfettario: operazione senza applicazione IVA',
  },
  {
    // Confermata dallo studio: le corse NCC sono al 10%, urbane ed extraurbane.
    regimeFiscale: 'semplificato', tipoAttivita: 'ncc', tipoServizio: '*', voce: '*',
    aliquota: 10, natura: null,
    riferimentoNormativo: 'Tab. A parte III n. 127-novies DPR 633/72',
    descrizione: 'Corse NCC: 10%',
    validata: true, validataDa: 'Studio GDS',
  },
  {
    regimeFiscale: 'semplificato', tipoAttivita: 'taxi', tipoServizio: 'urbano', voce: '*',
    aliquota: 0, natura: 'N4',
    riferimentoNormativo: 'Art. 10 c. 1 n. 14 DPR 633/72',
    descrizione: 'Taxi, trasporto urbano di persone: esente',
  },
  {
    regimeFiscale: 'semplificato', tipoAttivita: 'taxi', tipoServizio: 'extraurbano', voce: '*',
    aliquota: 10, natura: null,
    riferimentoNormativo: 'Tab. A parte III n. 127-novies DPR 633/72',
    descrizione: 'Taxi, trasporto extraurbano di persone: 10%',
  },
  {
    regimeFiscale: '*', tipoAttivita: '*', tipoServizio: '*', voce: 'bollo',
    aliquota: 0, natura: 'N1',
    riferimentoNormativo: 'Art. 15 DPR 633/72',
    descrizione: 'Rivalsa imposta di bollo',
  },
];
