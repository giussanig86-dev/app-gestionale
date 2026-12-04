/**
 * Valori di DEFAULT della tabella regole IVA, caricati dal seed.
 * DA VALIDARE CON GIORGIO prima del go-live: restano "validata: false" finché lo studio
 * non li conferma dalla console. Il codice non contiene altre aliquote.
 */
module.exports = [
  {
    regimeFiscale: 'forfettario', tipoAttivita: '*', tipoServizio: '*', voce: '*',
    aliquota: 0, natura: 'N2.2',
    riferimentoNormativo: 'Art. 1 c. 54-89 L. 190/2014',
    descrizione: 'Forfettario: operazione senza applicazione IVA',
  },
  {
    regimeFiscale: 'semplificato', tipoAttivita: '*', tipoServizio: 'urbano', voce: '*',
    aliquota: 0, natura: 'N4',
    riferimentoNormativo: 'Art. 10 c. 1 n. 14 DPR 633/72',
    descrizione: 'Trasporto urbano di persone: esente',
  },
  {
    regimeFiscale: 'semplificato', tipoAttivita: '*', tipoServizio: 'extraurbano', voce: '*',
    aliquota: 10, natura: null,
    riferimentoNormativo: 'Tab. A parte III n. 127-novies DPR 633/72',
    descrizione: 'Trasporto extraurbano di persone: 10%',
  },
  {
    regimeFiscale: '*', tipoAttivita: '*', tipoServizio: '*', voce: 'bollo',
    aliquota: 0, natura: 'N1',
    riferimentoNormativo: 'Art. 15 DPR 633/72',
    descrizione: 'Rivalsa imposta di bollo',
  },
];
