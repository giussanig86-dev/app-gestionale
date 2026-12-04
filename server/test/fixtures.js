const defaultRules = require('../src/fiscal/defaultRules');

const rules = defaultRules.map((r, i) => ({ ...r, _id: `r${i}`, tenantId: null, attiva: true }));

const sede = { via: 'Via Roma', civico: '1', cap: '27012', comune: 'Certosa di Pavia', provincia: 'PV', nazione: 'IT' };

const tenantForfettario = {
  _id: 't1', formaGiuridica: 'ditta_individuale', nome: 'Mario', cognome: 'Rossi', partitaIva: '01234567890',
  codiceFiscale: 'RSSMRA80A01G388X', regimeFiscale: 'forfettario', tipoAttivita: 'ncc', sede, corrispettiviMode: 'web',
  iban: 'IT60X0542811101000000123456',
};
const tenantSemplificato = { ...tenantForfettario, _id: 't2', regimeFiscale: 'semplificato', denominazione: 'NCC Rossi Srl', formaGiuridica: 'societa' };

const tenantTaxi = { ...tenantSemplificato, _id: 't3', denominazione: 'Taxi Rossi Srl', tipoAttivita: 'taxi' };

const hotel = {
  tipo: 'b2b', denominazione: 'Hotel Certosa Srl', partitaIva: '09876543210', codiceDestinatario: 'ABC1234', nazione: 'IT',
  sede: { via: 'Corso Strada Nuova', civico: '10', cap: '27100', comune: 'Pavia', provincia: 'PV', nazione: 'IT' },
};
const privato = { tipo: 'privato', nome: 'Anna', cognome: 'Bianchi', codiceFiscale: 'BNCNNA85M41F205Y', nazione: 'IT', sede };

const rideExtra = {
  tipoServizio: 'extraurbano', partenza: 'Certosa di Pavia', arrivo: 'Malpensa T1', km: 72,
  tariffa: 110, extra: [{ descrizione: 'Bagaglio extra', importo: 10 }], pedaggi: 5.4, metodoPagamento: 'carta',
};
const rideUrbana = { tipoServizio: 'urbano', partenza: 'Stazione', arrivo: 'Ospedale', tariffa: 18.5, metodoPagamento: 'contanti' };

module.exports = { rules, tenantForfettario, tenantSemplificato, tenantTaxi, hotel, privato, rideExtra, rideUrbana, sede };
