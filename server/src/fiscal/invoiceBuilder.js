/**
 * Costruisce il JSON FatturaPA nel formato A-Cube (POST /invoices).
 * Schema di riferimento: docs/openapi/gov-it-api.json → FatturaPA (validato nei test con ajv).
 */
const { fmt2 } = require('../utils/money');
const { totals } = require('./lines');

const REGIME = { forfettario: 'RF19', semplificato: 'RF01' };
const MODALITA = { contanti: 'MP01', carta: 'MP08', bonifico: 'MP05', app: 'MP08', da_incassare: 'MP05' };

const clip = (s, n) => (s ? String(s).slice(0, n) : s);
const aliq = (n) => Number(n).toFixed(2);

function anagrafica(x) {
  return x.denominazione ? { denominazione: clip(x.denominazione, 80) } : { nome: clip(x.nome, 60), cognome: clip(x.cognome, 60) };
}

function sede(s, fallbackNazione = 'IT') {
  return {
    indirizzo: clip(s.via, 60),
    ...(s.civico ? { numero_civico: clip(s.civico, 8) } : {}),
    cap: s.cap,
    comune: clip(s.comune, 60),
    ...(s.provincia ? { provincia: s.provincia } : {}),
    nazione: s.nazione || fallbackNazione,
  };
}

function cedente(tenant) {
  return {
    dati_anagrafici: {
      id_fiscale_iva: { id_paese: 'IT', id_codice: tenant.partitaIva },
      ...(tenant.codiceFiscale ? { codice_fiscale: tenant.codiceFiscale } : {}),
      anagrafica: anagrafica(tenant),
      regime_fiscale: REGIME[tenant.regimeFiscale],
    },
    sede: sede(tenant.sede),
  };
}

function cessionario(c) {
  const estero = c.nazione && c.nazione !== 'IT';
  const dati = { anagrafica: anagrafica(c) };
  if (c.partitaIva) dati.id_fiscale_iva = { id_paese: c.nazione || 'IT', id_codice: c.partitaIva };
  if (c.codiceFiscale && !estero) dati.codice_fiscale = c.codiceFiscale;
  return { dati_anagrafici: dati, sede: sede(c.sede, c.nazione || 'IT') };
}

function trasmissione(c) {
  if (c.nazione && c.nazione !== 'IT') return { codice_destinatario: 'XXXXXXX' };
  if (c.codiceDestinatario && c.codiceDestinatario !== '0000000') return { codice_destinatario: c.codiceDestinatario };
  return { codice_destinatario: '0000000', ...(c.pec ? { pec_destinatario: c.pec } : {}) };
}

/**
 * @param {object} p
 * @param {object} p.tenant, p.customer
 * @param {Array}  p.lines righe da fiscal/lines.buildLines (+ eventuale riga bollo)
 * @param {string} p.numero numero documento (es. "FE-2026/15")
 * @param {string} p.data YYYY-MM-DD
 * @param {string} p.metodoPagamento
 * @param {object} p.settings { bollo: {applica, importo}, causaleForfettario, condizioniPagamento }
 */
function buildInvoice({ tenant, customer, lines, numero, data, metodoPagamento, settings = {}, tipoDocumento = 'TD01' }) {
  const t = totals(lines);
  const bollo = settings.bollo?.applica ? Number(settings.bollo.importo || 2) : 0;
  const causale = [];
  if (tenant.regimeFiscale === 'forfettario' && settings.causaleForfettario) {
    // ogni elemento di Causale è max 200 caratteri
    for (let i = 0; i < settings.causaleForfettario.length; i += 200) causale.push(settings.causaleForfettario.slice(i, i + 200));
  }

  const documento = {
    tipo_documento: tipoDocumento,
    divisa: 'EUR',
    data,
    numero: String(numero),
    importo_totale_documento: fmt2(t.totale),
    ...(bollo ? { dati_bollo: { bollo_virtuale: 'SI', importo_bollo: fmt2(bollo) } } : {}),
    ...(causale.length ? { causale } : {}),
  };

  const dettaglio = lines.map((l, i) => ({
    numero_linea: i + 1,
    descrizione: clip(l.descrizione, 1000),
    quantita: fmt2(l.quantita || 1),
    prezzo_unitario: fmt2(l.imponibile / (l.quantita || 1)),
    prezzo_totale: fmt2(l.imponibile),
    aliquota_iva: aliq(l.aliquota),
    ...(l.natura ? { natura: l.natura } : {}),
  }));

  const riepilogo = t.riepilogo.map((r) => ({
    aliquota_iva: aliq(r.aliquota),
    ...(r.natura ? { natura: r.natura } : {}),
    imponibile_importo: fmt2(r.imponibile),
    imposta: fmt2(r.imposta),
    ...(r.aliquota > 0 ? { esigibilita_iva: 'I' } : {}),
    ...(r.natura && r.riferimentoNormativo ? { riferimento_normativo: clip(r.riferimentoNormativo, 100) } : {}),
  }));

  const pagamento = {
    modalita_pagamento: MODALITA[metodoPagamento] || 'MP05',
    importo_pagamento: fmt2(t.totale),
    ...(['bonifico', 'da_incassare'].includes(metodoPagamento) && tenant.iban ? { iban: tenant.iban.replace(/\s/g, '') } : {}),
  };

  return {
    fattura_elettronica_header: {
      dati_trasmissione: trasmissione(customer),
      cedente_prestatore: cedente(tenant),
      cessionario_committente: cessionario(customer),
    },
    fattura_elettronica_body: [{
      dati_generali: { dati_generali_documento: documento },
      dati_beni_servizi: { dettaglio_linee: dettaglio, dati_riepilogo: riepilogo },
      dati_pagamento: [{ condizioni_pagamento: settings.condizioniPagamento || 'TP02', dettaglio_pagamento: [pagamento] }],
    }],
  };
}

module.exports = { buildInvoice, REGIME, MODALITA };
