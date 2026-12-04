const test = require('node:test');
const assert = require('node:assert/strict');
const { classify, nextAttemptAt, RETRYABLE } = require('../src/fiscal/errorClassifier');
const { computeExpiry } = require('../src/services/appointee');
const { parse } = require('../src/services/webhooks');
const { fromSdiNotification, INVOICE_MARKING } = require('../src/fiscal/status');
const { aggregateCorrispettivi } = require('../src/services/datevExport');
const genericCsv = require('../src/services/exporters/genericCsv');
const { compareDaily, localTotals, remoteTotals } = require('../src/services/reconciliation');
const { computeStatus } = require('../src/services/consoleStatus');
const { encrypt, decrypt } = require('../src/config/crypto');
const { redact } = require('../src/utils/redact');

test('classificazione errori di invio', () => {
  assert.equal(classify({ status: 0, error_message: 'Credenziali Fisconline scadute' }), 'ade_auth');
  assert.equal(classify({ status: 422, body: { detail: 'Password errata per l\'incaricato' } }), 'ade_auth');
  assert.equal(classify({}, { event: 'receipt-credentials' }), 'ade_auth');
  assert.equal(classify({ status: 0, error_message: 'Servizio AdE non disponibile' }), 'servizio_ade');
  assert.equal(classify({ status: 503 }), 'rete');
  assert.equal(classify({ message: 'fetch failed' }), 'rete');
  assert.equal(classify({ message: 'boh' }), 'sconosciuto');
  assert.equal(classify({ status: 422, body: { violations: [] }, message: 'items: invalid' }), 'validazione');
  assert.ok(RETRYABLE.has('rete') && !RETRYABLE.has('ade_auth') && !RETRYABLE.has('validazione'));
  const now = new Date('2026-12-04T10:00:00Z');
  assert.equal(nextAttemptAt(0, now).toISOString(), '2026-12-04T10:01:00.000Z');
  assert.equal(nextAttemptAt(99, now).toISOString(), '2026-12-04T22:00:00.000Z');
});

test('scadenzario incaricato: avvisi a T-15, T-7, T-1 e scadenza, uno per volta', () => {
  const now = new Date('2026-12-04T08:00:00Z');
  const at = (d) => ({ passwordScadeIl: new Date(now.getTime() + d * 86400000), avvisiInviati: [] });
  assert.deepEqual(computeExpiry(at(30), { now }).dovute, []);
  assert.equal(computeExpiry(at(30), { now }).stato, 'ok');
  assert.deepEqual(computeExpiry(at(15), { now }).dovute, [15]);
  assert.equal(computeExpiry(at(15), { now }).stato, 'in_scadenza');
  assert.deepEqual(computeExpiry(at(6), { now }).dovute, [7, 15], 'il più urgente per primo');
  assert.deepEqual(computeExpiry({ ...at(6), avvisiInviati: [{ soglia: 15 }, { soglia: 7 }] }, { now }).dovute, []);
  assert.deepEqual(computeExpiry({ ...at(1), avvisiInviati: [{ soglia: 15 }, { soglia: 7 }] }, { now }).dovute, [1]);
  const scaduta = computeExpiry({ ...at(-2), avvisiInviati: [{ soglia: 15 }, { soglia: 7 }, { soglia: 1 }] }, { now });
  assert.equal(scaduta.stato, 'scaduta');
  assert.deepEqual(scaduta.dovute, [0]);
  assert.equal(computeExpiry({ ...at(40), stato: 'errore_auth' }, { now }).stato, 'errore_auth');
  assert.equal(computeExpiry({}, { now }).stato, 'da_configurare');
});

test('webhook: parsing tollerante dei payload', () => {
  assert.deepEqual(parse('customer-invoice', { uuid: 'u1', marking: 'delivered' }), { kind: 'invoice', uuid: 'u1', marking: 'delivered' });
  assert.equal(parse('invoice-status-quarantena', { uuid: 'u1' }).marking, 'quarantena');
  const n = parse('customer-notification', { invoice_uuid: 'u2', type: 'NS', message: { lista_errori: [{ codice: '00404' }] } });
  assert.equal(n.uuid, 'u2');
  assert.equal(n.tipo, 'NS');
  assert.match(n.descrizione, /00404/);
  const r = parse('receipt', { uuid: 'r1', status: 'ready', document_number: '0001-0002' });
  assert.equal(r.status, 'ready');
  assert.equal(r.documentNumber, '0001-0002');
  assert.equal(parse('receipt-credentials', { fiscal_id: '0123', error_message: 'password scaduta' }).errorMessage, 'password scaduta');
  assert.equal(parse('boh', {}).kind, 'unknown');
});

test('stati SdI', () => {
  assert.equal(fromSdiNotification('RC'), 'consegnato');
  assert.equal(fromSdiNotification('NS'), 'scartato');
  assert.equal(fromSdiNotification('MC'), 'non_consegnato');
  assert.equal(fromSdiNotification('NE', 'EC02'), 'rifiutato');
  assert.equal(fromSdiNotification('NE', 'EC01'), 'accettato');
  assert.equal(INVOICE_MARKING['not-delivered'], 'non_consegnato');
});

const day = (s) => new Date(`${s}T10:00:00Z`);
const scontrino = (data, righe, stato = 'inviato', extra = {}) => ({ _id: Math.random().toString(36), tipo: 'scontrino', canale: 'web_ade', data: day(data), righe, stato, totale: righe.reduce((s, l) => s + l.lordo, 0), acube: { uuid: 'x' }, ...extra });
const riga10 = (lordo) => ({ aliquota: 10, natura: null, lordo, imponibile: Math.round(lordo / 1.1 * 100) / 100, imposta: Math.round((lordo - lordo / 1.1) * 100) / 100 });
const rigaN4 = (lordo) => ({ aliquota: 0, natura: 'N4', lordo, imponibile: lordo, imposta: 0 });

test('corrispettivi giornalieri: per aliquota, esclusi annullati, resi sottratti', () => {
  const docs = [
    scontrino('2026-12-01', [riga10(110), rigaN4(20)]),
    scontrino('2026-12-01', [riga10(55)]),
    scontrino('2026-12-01', [riga10(999)], 'annullato'),
    scontrino('2026-12-01', [riga10(55)], 'reso'),
    scontrino('2026-12-02', [rigaN4(15)]),
    { tipo: 'fattura', data: day('2026-12-01'), righe: [riga10(1000)], stato: 'consegnato' },
  ];
  const agg = aggregateCorrispettivi(docs);
  const d1 = agg.filter((a) => a.data === '2026-12-01');
  assert.deepEqual(d1.map((a) => [a.aliquota, a.lordo]), [[0, 20], [10, 110]]);
  assert.equal(agg.find((a) => a.data === '2026-12-02').lordo, 15);
});

test('export CSV provvisorio: formato italiano e quoting', () => {
  const files = genericCsv.build({
    tenant: { partitaIva: '01234567890' },
    fattureAttive: [{ numero: '1/FE', data: '2026-12-04', tipo: 'TD01', bollo: 2, totale: 125.4, stato: 'consegnato', uuid: 'u', cliente: { nome: 'Hotel; "Certosa"', partitaIva: '0987' }, riepilogo: [{ aliquota: 0, natura: 'N2.2', imponibile: 125.4, imposta: 0 }] }],
    fatturePassive: [], corrispettivi: [{ data: '2026-12-01', aliquota: 10, natura: null, lordo: 110, imponibile: 100, imposta: 10, documenti: 1, canale: 'web_ade' }], spese: [],
  });
  assert.equal(files.length, 4);
  const fa = files[0].contenuto.split('\r\n');
  assert.match(fa[1], /^01234567890;1\/FE;04\/12\/2026;TD01;"Hotel; ""Certosa""";0987;;0,00;N2.2;125,40;0,00;2,00;125,40;consegnato;u$/);
  assert.match(files[2].contenuto, /01\/12\/2026;10,00;;110,00;100,00;10,00;1;web_ade/);
});

test('riconciliazione: differenze per giorno', () => {
  const local = localTotals([scontrino('2026-12-01', [riga10(110)]), scontrino('2026-12-01', [riga10(20)], 'annullato'), scontrino('2026-12-02', [rigaN4(15)])]);
  const remote = remoteTotals([
    { type: 'sale', status: 'ready', total_amount: 110, document_date: '2026-12-01' },
    { type: 'sale', status: 'voided', total_amount: 20, document_date: '2026-12-01' },
    { type: 'sale', status: 'ready', total_amount: 15, document_date: '2026-12-02' },
    { type: 'sale', status: 'ready', total_amount: 30, document_date: '2026-12-03' },
  ]);
  const rows = compareDaily(local, remote);
  assert.deepEqual(rows.map((r) => [r.data, r.ok, r.differenza]), [['2026-12-01', true, 0], ['2026-12-02', true, 0], ['2026-12-03', false, -30]]);
});

test('semaforo console', () => {
  const steps = Object.fromEntries(['anagrafica', 'brc', 'nominaIncaricato', 'assignIncaricato', 'numerazione', 'testInvio'].map((s) => [s, { done: true }]));
  const ok = { corrispettiviMode: 'web', onboarding: { steps } };
  assert.equal(computeStatus(ok, { appointeeStato: 'ok' }).livello, 'verde');
  assert.equal(computeStatus(ok, { appointeeStato: 'ok', jobs: { in_attesa: 2 } }).livello, 'giallo');
  assert.equal(computeStatus(ok, { appointeeStato: 'errore_auth' }).livello, 'rosso');
  assert.equal(computeStatus(ok, { scartate: 1 }).livello, 'rosso');
  assert.equal(computeStatus({ corrispettiviMode: 'web', onboarding: { steps: {} } }).livello, 'giallo');
  const art = { corrispettiviMode: 'art24', onboarding: { steps: { ...steps, merchant: { done: true }, ateco: { done: true }, pem: { done: true }, pemAttivato: { done: true }, pemConfigurato: { done: true } } }, acube: { pemStatus: 'inattivo' } };
  assert.equal(computeStatus(art, { appointeeStato: 'errore_auth' }).segnali.map((s) => s.codice).join(), 'pem', 'credenziali AdE irrilevanti in art. 24');
});

test('cifratura AES-GCM: round trip e integrità', () => {
  const c = encrypt('-----BEGIN PRIVATE KEY-----abc');
  assert.match(c, /^v1:/);
  assert.notEqual(c, encrypt('-----BEGIN PRIVATE KEY-----abc'), 'IV casuale');
  assert.equal(decrypt(c), '-----BEGIN PRIVATE KEY-----abc');
  const parts = c.split(':');
  parts[3] = `${parts[3].slice(0, -2)}${parts[3].slice(-2) === '00' ? '11' : '00'}`;
  assert.throws(() => decrypt(parts.join(':')));
});

test('redact: rimuove segreti annidati', () => {
  const r = redact({ fiscal_id: '0123', password: 'x', nested: [{ pin: '1', private_key: 'k', ok: 1 }] });
  assert.deepEqual(r, { fiscal_id: '0123', password: '[REDACTED]', nested: [{ pin: '[REDACTED]', private_key: '[REDACTED]', ok: 1 }] });
});
