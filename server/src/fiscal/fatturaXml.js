/**
 * Converte il JSON FatturaPA prodotto da invoiceBuilder (formato A-Cube, snake_case) nell'XML
 * FatturaPA 1.2 richiesto da Openapi (POST /IT-invoices, application/xml).
 *
 * - i nomi passano da snake_case a PascalCase, con le eccezioni dell'XSD (IdFiscaleIVA, CAP, IBAN…);
 * - i figli vengono riordinati secondo le sequenze dell'XSD (l'ordine conta);
 * - DatiTrasmissione viene completato (IdTrasmittente, ProgressivoInvio, FormatoTrasmissione):
 *   Openapi lo riscrive comunque con i propri dati di trasmittente.
 */

const SPECIAL = {
  id_fiscale_iva: 'IdFiscaleIVA',
  aliquota_iva: 'AliquotaIVA',
  esigibilita_iva: 'EsigibilitaIVA',
  cap: 'CAP',
  iban: 'IBAN',
  abi: 'ABI',
  cab: 'CAB',
  bic: 'BIC',
  pec_destinatario: 'PECDestinatario',
  codice_eori: 'CodEORI',
  numero_rea: 'NumeroREA',
  ufficio: 'Ufficio',
  riferimento_normativo: 'RiferimentoNormativo',
  dati_ddt: 'DatiDDT',
  numero_ddt: 'NumeroDDT',
  data_ddt: 'DataDDT',
  codice_cup: 'CodiceCUP',
  codice_cig: 'CodiceCIG',
};

function tagOf(key) {
  if (SPECIAL[key]) return SPECIAL[key];
  return key.split('_').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join('');
}

/** Sequenze XSD (FatturaPA 1.2.2) degli elementi che il builder può produrre. */
const ORDER = {
  FatturaElettronica: ['FatturaElettronicaHeader', 'FatturaElettronicaBody'],
  FatturaElettronicaHeader: ['DatiTrasmissione', 'CedentePrestatore', 'RappresentanteFiscale', 'CessionarioCommittente', 'TerzoIntermediarioOSoggettoEmittente', 'SoggettoEmittente'],
  DatiTrasmissione: ['IdTrasmittente', 'ProgressivoInvio', 'FormatoTrasmissione', 'CodiceDestinatario', 'ContattiTrasmittente', 'PECDestinatario'],
  IdTrasmittente: ['IdPaese', 'IdCodice'],
  IdFiscaleIVA: ['IdPaese', 'IdCodice'],
  CedentePrestatore: ['DatiAnagrafici', 'Sede', 'StabileOrganizzazione', 'IscrizioneREA', 'Contatti', 'RiferimentoAmministrazione'],
  CessionarioCommittente: ['DatiAnagrafici', 'Sede', 'StabileOrganizzazione', 'RappresentanteFiscale'],
  DatiAnagrafici: ['IdFiscaleIVA', 'CodiceFiscale', 'Anagrafica', 'AlboProfessionale', 'ProvinciaAlbo', 'NumeroIscrizioneAlbo', 'DataIscrizioneAlbo', 'RegimeFiscale'],
  Anagrafica: ['Denominazione', 'Nome', 'Cognome', 'Titolo', 'CodEORI'],
  Sede: ['Indirizzo', 'NumeroCivico', 'CAP', 'Comune', 'Provincia', 'Nazione'],
  FatturaElettronicaBody: ['DatiGenerali', 'DatiBeniServizi', 'DatiVeicoli', 'DatiPagamento', 'Allegati'],
  DatiGenerali: ['DatiGeneraliDocumento', 'DatiOrdineAcquisto', 'DatiContratto', 'DatiConvenzione', 'DatiRicezione', 'DatiFattureCollegate', 'DatiSAL', 'DatiDDT', 'DatiTrasporto', 'FatturaPrincipale'],
  DatiGeneraliDocumento: ['TipoDocumento', 'Divisa', 'Data', 'Numero', 'DatiRitenuta', 'DatiBollo', 'DatiCassaPrevidenziale', 'ScontoMaggiorazione', 'ImportoTotaleDocumento', 'Arrotondamento', 'Causale', 'Art73'],
  DatiBollo: ['BolloVirtuale', 'ImportoBollo'],
  DatiBeniServizi: ['DettaglioLinee', 'DatiRiepilogo'],
  DettaglioLinee: ['NumeroLinea', 'TipoCessionePrestazione', 'CodiceArticolo', 'Descrizione', 'Quantita', 'UnitaMisura', 'DataInizioPeriodo', 'DataFinePeriodo', 'PrezzoUnitario', 'ScontoMaggiorazione', 'PrezzoTotale', 'AliquotaIVA', 'Ritenuta', 'Natura', 'RiferimentoAmministrazione', 'AltriDatiGestionali'],
  DatiRiepilogo: ['AliquotaIVA', 'Natura', 'SpeseAccessorie', 'Arrotondamento', 'ImponibileImporto', 'Imposta', 'EsigibilitaIVA', 'RiferimentoNormativo'],
  DatiPagamento: ['CondizioniPagamento', 'DettaglioPagamento'],
  DettaglioPagamento: ['Beneficiario', 'ModalitaPagamento', 'DataRiferimentoTerminiPagamento', 'GiorniTerminiPagamento', 'DataScadenzaPagamento', 'ImportoPagamento', 'CodUfficioPostale', 'CognomeQuietanzante', 'NomeQuietanzante', 'CFQuietanzante', 'TitoloQuietanzante', 'IstitutoFinanziario', 'IBAN', 'ABI', 'CAB', 'BIC', 'ScontoPagamentoAnticipato', 'DataLimitePagamentoAnticipato', 'PenalitaPagamentiRitardati', 'DataDecorrenzaPenale', 'CodicePagamento'],
};

const escapeXml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function sortedEntries(tag, obj) {
  const order = ORDER[tag];
  const entries = Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => [tagOf(k), v]);
  if (!order) return entries;
  const idx = (t) => { const i = order.indexOf(t); return i === -1 ? order.length : i; };
  return entries.map((e, i) => [e, i]).sort((a, b) => idx(a[0][0]) - idx(b[0][0]) || a[1] - b[1]).map(([e]) => e);
}

function render(tag, value, indent) {
  const pad = '  '.repeat(indent);
  if (Array.isArray(value)) return value.map((v) => render(tag, v, indent)).join('');
  if (value && typeof value === 'object') {
    const inner = sortedEntries(tag, value).map(([t, v]) => render(t, v, indent + 1)).join('');
    return `${pad}<${tag}>\n${inner}${pad}</${tag}>\n`;
  }
  return `${pad}<${tag}>${escapeXml(value)}</${tag}>\n`;
}

/** ProgressivoInvio: max 10 caratteri alfanumerici. */
function progressivo(numero) {
  const s = String(numero || '').replace(/[^A-Za-z0-9]/g, '');
  return (s || '1').slice(-10);
}

/**
 * @param {object} fattura JSON di invoiceBuilder.buildInvoice
 * @param {object} [opts]
 * @param {string} [opts.idTrasmittente] partita IVA del trasmittente (default: cedente)
 * @param {string} [opts.progressivoInvio]
 */
function toFatturaXml(fattura, opts = {}) {
  const header = { ...fattura.fattura_elettronica_header };
  const ced = header.cedente_prestatore?.dati_anagrafici?.id_fiscale_iva || {};
  const body0 = (fattura.fattura_elettronica_body || [])[0] || {};
  const numero = body0.dati_generali?.dati_generali_documento?.numero;
  header.dati_trasmissione = {
    id_trasmittente: { id_paese: 'IT', id_codice: opts.idTrasmittente || ced.id_codice },
    progressivo_invio: opts.progressivoInvio || progressivo(numero),
    formato_trasmissione: 'FPR12',
    ...header.dati_trasmissione,
  };
  const root = { fattura_elettronica_header: header, fattura_elettronica_body: fattura.fattura_elettronica_body };
  const inner = sortedEntries('FatturaElettronica', root).map(([t, v]) => render(t, v, 1)).join('');
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<p:FatturaElettronica versione="FPR12" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" '
    + 'xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" '
    + 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n'
    + `${inner}</p:FatturaElettronica>\n`;
}

module.exports = { toFatturaXml, tagOf, escapeXml, ORDER, progressivo };
