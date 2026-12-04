const test = require('node:test');
const assert = require('node:assert/strict');
const { calcolaPrezzo, findTratta, isFestivo, isNotturno, easter } = require('../src/operations/pricing');
const { assignmentWarnings, vehicleFromShift, canTransition, slot } = require('../src/operations/planning');
const { giorniA, sogliaRaggiunta, prossimaScadenza } = require('../src/operations/deadlines');
const { zonedToUtc, parseAviationstack, parseTrainSearch, parseTrainStatus, significantChange } = require('../src/operations/tracking');
const { newToken, hashToken, isTokenShape } = require('../src/utils/tokens');
const { messaggio, channelLinks } = require('../src/services/sharing');
const S = require('../src/routes/schemas');

const tariff = {
  quotaFissa: 10, perKm: 1.5, minimo: 30, passeggeriInclusi: 4, supplementoPasseggero: 5,
  maggiorazioneNotturnaPct: 20, maggiorazioneFestivaPct: 10, arrotondamento: 1,
  tratte: [{ da: 'Aeroporto Malpensa', a: 'Milano Centro', prezzo: 95, bidirezionale: true }],
};

test('pricing: tratta a prezzo fisso, anche al contrario e con nomi parziali', () => {
  assert.equal(findTratta(tariff, 'Milano centro, via Dante', 'malpensa').prezzo, 95);
  const p = calcolaPrezzo({ tariff, partenza: 'Malpensa T1', arrivo: 'Milano Centro', inizio: new Date('2026-12-02T10:00:00Z') });
  assert.equal(p.importo, 95);
  assert.equal(p.righe.length, 1);
  assert.equal(findTratta(tariff, 'Milano Linate', 'Como'), null);
});

test('pricing: km, minimo, notturna, passeggeri extra e arrotondamento', () => {
  // 10 + 12 km × 1.5 = 28 → minimo 30; notturno 20% = 6; 6 pax → 2 × 5 = 10; totale 46
  const p = calcolaPrezzo({ tariff, partenza: 'Como', arrivo: 'Lecco', km: 12, inizio: new Date('2026-12-02T23:30:00Z'), passeggeri: 6 });
  assert.equal(p.importo, 46);
  // 10 + 33.3 × 1.5 = 59.95 → arrotondato a 60
  const q = calcolaPrezzo({ tariff, partenza: 'Como', arrivo: 'Lecco', km: 33.3, inizio: new Date('2026-12-02T10:00:00Z') });
  assert.equal(q.importo, 60);
  assert.ok(q.righe.some((r) => r.descrizione === 'Arrotondamento'));
  assert.equal(calcolaPrezzo({ tariff, partenza: 'Como', arrivo: 'Lecco' }).mancaKm, true);
});

test('pricing: festivi nazionali, Pasquetta e domeniche; fascia notturna in ora italiana', () => {
  assert.deepEqual(easter(2026), { month: 4, day: 5 });
  assert.equal(isFestivo(new Date('2026-04-06T10:00:00Z')), true);
  assert.equal(isFestivo(new Date('2026-12-08T10:00:00Z')), true);
  assert.equal(isFestivo(new Date('2026-12-06T10:00:00Z')), true); // domenica
  assert.equal(isFestivo(new Date('2026-12-07T10:00:00Z')), false);
  assert.equal(isNotturno(new Date('2026-07-01T20:30:00Z')), true); // 22:30 in Italia (ora legale)
  assert.equal(isNotturno(new Date('2026-07-01T19:30:00Z')), false);
});

test('planning: conflitti autista, mezzo, fuori turno e posti', () => {
  const ride = { _id: 'r1', inizio: new Date('2026-12-04T09:00:00Z'), durataStimataMin: 90, passeggeri: 7 };
  const rides = [{ _id: 'r2', stato: 'assegnata', inizio: new Date('2026-12-04T10:00:00Z'), driverId: 'd1', vehicleId: 'v1' }];
  const shifts = [{ driverId: 'd1', vehicleId: 'v1', inizio: new Date('2026-12-04T05:00:00Z'), fine: new Date('2026-12-04T10:00:00Z') }];
  const w = assignmentWarnings({ ride, driverId: 'd1', vehicleId: 'v1', rides, shifts, vehicle: { posti: 4 } }).map((x) => x.codice);
  assert.deepEqual(w.sort(), ['autista_occupato', 'fuori_turno', 'mezzo_occupato', 'posti']);
  const ok = assignmentWarnings({ ride: { ...ride, durataStimataMin: 30, passeggeri: 3 }, driverId: 'd1', vehicleId: 'v1', rides, shifts, vehicle: { posti: 4 } });
  assert.deepEqual(ok, []);
  assert.equal(vehicleFromShift({ ride, driverId: 'd1', shifts }), 'v1');
  assert.equal(slot({ inizio: '2026-12-04T09:00:00Z' }).fine.toISOString(), '2026-12-04T10:00:00.000Z');
  assert.equal(canTransition('chiusa', 'aperta'), false);
  assert.equal(canTransition('assegnata', 'aperta'), true);
});

test('scadenzario: soglie di avviso, scaduta e rinnovo a fine mese', () => {
  const now = new Date('2026-12-04T08:00:00Z');
  assert.equal(giorniA(new Date('2026-12-11T10:00:00Z'), now), 7);
  assert.deepEqual(sogliaRaggiunta({ scadenza: new Date('2026-12-11T10:00:00Z') }, now), { giorni: 7, soglia: '7', livello: 'critico' });
  assert.equal(sogliaRaggiunta({ scadenza: new Date('2026-12-30T10:00:00Z') }, now).soglia, '30');
  assert.equal(sogliaRaggiunta({ scadenza: new Date('2027-02-01T10:00:00Z') }, now), null);
  assert.equal(sogliaRaggiunta({ scadenza: new Date('2026-11-20T10:00:00Z') }, now).soglia, 'scaduta-2');
  assert.equal(sogliaRaggiunta({ scadenza: new Date('2026-12-05T10:00:00Z'), completata: true }, now), null);
  assert.equal(prossimaScadenza(new Date('2026-01-31T10:00:00Z'), 1).toISOString().slice(0, 10), '2026-02-28');
  assert.equal(prossimaScadenza(new Date('2026-12-04T10:00:00Z'), 24).toISOString().slice(0, 10), '2028-12-04');
});

test('tracking: orari locali, AviationStack e ViaggiaTreno', () => {
  assert.equal(zonedToUtc('2026-12-04T10:00', 'Europe/Rome').toISOString(), '2026-12-04T09:00:00.000Z');
  assert.equal(zonedToUtc('2026-07-04T10:00', 'Europe/Rome').toISOString(), '2026-07-04T08:00:00.000Z');
  const f = parseAviationstack({ data: [{ flight_status: 'active', arrival: { airport: 'Malpensa', timezone: 'Europe/Rome', terminal: '1', baggage: '7', scheduled: '2026-12-04T10:00:00+00:00', estimated: '2026-12-04T10:40:00+00:00', delay: 40 } }] });
  assert.equal(f.stato, 'in volo');
  assert.equal(f.ritardoMin, 40);
  assert.equal(f.previsto.toISOString(), '2026-12-04T09:00:00.000Z');
  assert.match(f.dettaglio, /terminal 1 · nastro 7/);
  assert.equal(parseAviationstack({ data: [] }).errore, 'Volo non trovato');

  const ms = zonedToUtc('2026-12-04T00:00', 'Europe/Rome').getTime();
  const hit = parseTrainSearch(`9611 - MILANO CENTRALE - 03/12/26|9611-S01700-${ms - 86400000}\n9611 - MILANO CENTRALE - 04/12/26|9611-S01700-${ms}`, { data: '2026-12-04' });
  assert.deepEqual([hit.numero, hit.origine, hit.dataMs], ['9611', 'S01700', ms]);
  const t = parseTrainStatus({
    stazioneUltimoRilevamento: 'BOLOGNA C.LE',
    fermate: [{ stazione: 'BOLOGNA C.LE', arrivo_teorico: 1, ritardoArrivo: 5 }, { stazione: 'FIRENZE S. M. NOVELLA', arrivo_teorico: Date.parse('2026-12-04T11:00:00Z'), ritardoArrivo: 25, binarioEffettivoArrivoDescrizione: '8' }],
  }, { stazione: 'Stazione Firenze S. M. Novella' });
  assert.equal(t.stato, 'in viaggio');
  assert.equal(t.ritardoMin, 25);
  assert.equal(t.stimato.toISOString(), '2026-12-04T11:25:00.000Z');
  assert.match(t.dettaglio, /binario 8/);
  assert.equal(significantChange({ ritardoMin: 5 }, { ritardoMin: 25 }), true);
  assert.equal(significantChange({ ritardoMin: 5 }, { ritardoMin: 10 }), false);
  assert.equal(significantChange({ stato: 'in volo' }, { stato: 'cancellato' }), true);
});

test('link pubblici: token casuali, solo hash salvato; messaggio e deep link', () => {
  const t = newToken();
  assert.ok(isTokenShape(t));
  assert.equal(hashToken(t).length, 64);
  assert.notEqual(newToken(), t);
  assert.equal(isTokenShape('../../etc'), false);
  const text = messaggio({ inizio: new Date('2026-12-04T09:00:00Z'), partenza: 'Malpensa', arrivo: 'Milano', passeggeri: 2, trasporto: { tipo: 'volo', numero: 'AZ123' } }, { ragioneSociale: 'NCC Rossi' }, 'https://x/s/abc', { compenso: 80 });
  assert.match(text, /Malpensa → Milano/);
  assert.match(text, /volo AZ123/);
  assert.match(text, /Compenso 80\.00 €/);
  const l = channelLinks(text, { telefono: '333 123 4567', email: 'a@b.it', subject: 'Servizio' });
  assert.match(l.whatsapp, /^https:\/\/wa\.me\/393331234567\?text=/);
  assert.match(l.telegram, /url=https%3A%2F%2Fx%2Fs%2Fabc/);
  assert.match(l.email, /^mailto:a@b\.it\?subject=Servizio/);
});

test('schemi: prenotazione online con consenso, scadenze con soggetto, turni', () => {
  const base = { nome: 'Mario', email: 'm@x.it', inizio: '2026-12-10T10:00', partenza: 'Malpensa', arrivo: 'Milano' };
  assert.equal(S.onlineBooking.safeParse(base).success, false);
  assert.equal(S.onlineBooking.safeParse({ ...base, consenso: true }).success, true);
  assert.equal(S.deadline.safeParse({ soggetto: 'veicolo', tipo: 'revisione', scadenza: '2027-01-01' }).success, false);
  assert.equal(S.deadline.safeParse({ soggetto: 'azienda', tipo: 'licenza', scadenza: '2027-01-01' }).success, true);
  assert.equal(S.shift.safeParse({ driverId: 'a'.repeat(24), inizio: '2026-12-04T10:00', fine: '2026-12-04T09:00' }).success, false);
  assert.equal(S.ride.safeParse({ inizio: '2026-12-04T10:00', tipoServizio: 'urbano', stato: 'prenotata', trasporto: { tipo: 'volo', numero: 'FR1234' } }).success, true);
  assert.equal(S.ride.safeParse({ inizio: '2026-12-04T10:00', tipoServizio: 'urbano', stato: 'chiusa' }).success, false);
});

test('modelli: validazione di corsa prenotata, tariffa, preventivo, turno', () => {
  const mongoose = require('mongoose');
  const Ride = require('../src/models/Ride');
  const Shift = require('../src/models/Shift');
  const Quote = require('../src/models/Quote');
  const Tariff = require('../src/models/Tariff');
  const id = new mongoose.Types.ObjectId();
  const r = new Ride({ tenantId: id, stato: 'prenotata', inizio: new Date(), tipoServizio: 'urbano', trasporto: { tipo: 'volo', numero: 'az 123' }, condivisioni: [{ tokenHash: 'h', destinatario: 'autista', canale: 'whatsapp' }] });
  assert.equal(r.validateSync(), undefined);
  assert.equal(r.toJSON().condivisioni[0].tokenHash, undefined);
  assert.ok(new Ride({ tenantId: id, stato: 'boh', inizio: new Date(), tipoServizio: 'urbano' }).validateSync().errors.stato);
  assert.ok(new Shift({ tenantId: id, driverId: id, inizio: new Date('2026-12-04T10:00Z'), fine: new Date('2026-12-04T11:00Z') }).validateSync() === undefined);
  assert.equal(new Quote({ tenantId: id, servizio: { partenza: 'A' } }).validateSync(), undefined);
  assert.ok(new Tariff({ tenantId: id, nome: 'X', arrotondamento: 2 }).validateSync().errors.arrotondamento);
});

test('API pubbliche: token malformato, modulo incompleto, rotte riservate', async () => {
  const { createApp } = require('../src/app');
  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    assert.equal((await fetch(`${base}/public/servizi/corto`)).status, 404);
    assert.equal((await fetch(`${base}/public/preventivi/xx`)).status, 404);
    const bad = await fetch(`${base}/public/prenota/ncc-rossi`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: 'M' }) });
    assert.equal(bad.status, 422);
    assert.equal((await fetch(`${base}/t/calendar`)).status, 401);
    assert.equal((await fetch(`${base}/t/stats`)).status, 401);
  } finally {
    server.close();
  }
});
