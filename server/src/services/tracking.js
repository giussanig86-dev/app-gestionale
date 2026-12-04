/** Aggiornamento dello stato di voli e treni delle corse imminenti (job ogni 10 minuti). */
const Ride = require('../models/Ride');
const AppError = require('../utils/AppError');
const { env } = require('../config/env');
const { isoDateRome } = require('../utils/dates');
const { parseAviationstack, parseTrainSearch, parseTrainStatus, significantChange } = require('../operations/tracking');
const { notify } = require('./notifications');

async function getJson(url, fetchImpl = fetch) {
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  try { return JSON.parse(text); } catch { return text; }
}

async function fetchFlight(numero, data, fetchImpl) {
  if (!env.FLIGHT_API_KEY) return { errore: 'Monitoraggio voli non configurato (FLIGHT_API_KEY)' };
  const u = new URL(env.FLIGHT_API_URL);
  u.searchParams.set('access_key', env.FLIGHT_API_KEY);
  u.searchParams.set('flight_iata', numero.replace(/\s+/g, ''));
  u.searchParams.set('flight_date', data);
  return parseAviationstack(await getJson(u.toString(), fetchImpl));
}

async function fetchTrain(numero, data, stazione, fetchImpl) {
  const base = env.TRAIN_API_URL;
  const n = String(numero).replace(/\D/g, '');
  if (!n) return { errore: 'Numero treno non valido' };
  const search = await getJson(`${base}/cercaNumeroTrenoTrenoAutocomplete/${n}`, fetchImpl);
  const hit = parseTrainSearch(typeof search === 'string' ? search : '', { data });
  if (!hit) return { errore: 'Treno non trovato' };
  return parseTrainStatus(await getJson(`${base}/andamentoTreno/${hit.origine}/${hit.numero}/${hit.dataMs}`, fetchImpl), { stazione });
}

async function refreshRide(ride, { fetchImpl, notifica = true } = {}) {
  const t = ride.trasporto;
  if (!t?.numero) throw new AppError('Nessun volo o treno da monitorare', 422);
  const data = isoDateRome(ride.inizio);
  let next;
  try {
    if (t.tipo === 'treno') next = await fetchTrain(t.numero, data, ride.partenza, fetchImpl);
    else if (t.tipo === 'nave') next = { errore: 'Per le navi lo stato si aggiorna a mano' };
    else next = await fetchFlight(t.numero, data, fetchImpl);
  } catch (e) {
    next = { errore: `Fonte non raggiungibile: ${e.message}` };
  }
  const prev = { stato: t.stato, ritardoMin: t.ritardoMin };
  if (next.errore) {
    ride.trasporto.errore = next.errore;
  } else {
    Object.assign(ride.trasporto, { stato: next.stato, previsto: next.previsto, stimato: next.stimato, ritardoMin: next.ritardoMin, dettaglio: next.dettaglio, errore: undefined });
  }
  ride.trasporto.aggiornatoAt = new Date();
  await ride.save();
  if (notifica && significantChange(prev, next)) {
    const ora = next.stimato ? new Date(next.stimato).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }) : '';
    await notify({
      destinatario: 'tenant', tenantId: ride.tenantId, livello: 'avviso',
      titolo: `${t.tipo === 'treno' ? 'Treno' : 'Volo'} ${t.numero}: ${next.stato}${next.ritardoMin ? `, ritardo ${next.ritardoMin} min` : ''}`,
      messaggio: `Servizio ${ride.partenza || ''} → ${ride.arrivo || ''}${ora ? `. Arrivo stimato ${ora}` : ''}`,
      link: '/app/planning',
      chiave: `tracking:${ride._id}:${next.stato}:${next.ritardoMin || 0}`,
    });
  }
  return ride.trasporto;
}

/** Corse attive con volo/treno tra 3 ore fa e le prossime 12 ore. */
async function refreshAll({ now = new Date(), fetchImpl } = {}) {
  const rides = await Ride.find({
    stato: { $in: ['prenotata', 'assegnata', 'aperta'] },
    'trasporto.numero': { $exists: true, $ne: null },
    'trasporto.tipo': { $in: ['volo', 'treno'] },
    inizio: { $gte: new Date(now.getTime() - 3 * 3600000), $lte: new Date(now.getTime() + 12 * 3600000) },
  }).limit(500);
  let ok = 0;
  for (const r of rides) {
    try { await refreshRide(r, { fetchImpl }); ok += 1; } catch (e) { console.error('Tracking', r._id, e.message); }
  }
  return { corse: rides.length, aggiornate: ok };
}

module.exports = { refreshRide, refreshAll, fetchFlight, fetchTrain };
