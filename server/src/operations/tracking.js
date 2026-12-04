/**
 * Monitoraggio di voli e treni per l'orario di presa. Parser puri, testati con risposte d'esempio.
 *
 *  - Voli: AviationStack (GET /v1/flights?flight_iata=&flight_date=, chiave FLIGHT_API_KEY).
 *    Gli orari arrivano come ora locale dell'aeroporto con suffisso "+00:00": si reinterpretano nel
 *    fuso indicato (arrival.timezone).
 *  - Treni: ViaggiaTreno (Trenitalia), servizio pubblico non ufficiale e senza chiave:
 *    cercaNumeroTrenoTrenoAutocomplete/{numero} → andamentoTreno/{origine}/{numero}/{dataMs}.
 *  - Navi: nessuna fonte pubblica affidabile, stato solo manuale.
 */
const { norm } = require('./pricing');

/** Converte un'ora "da orologio" (YYYY-MM-DDTHH:mm[:ss]) nel fuso `tz` in un Date UTC. */
function zonedToUtc(wall, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(wall));
  if (!m) return null;
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  const offset = (t) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
  };
  let t = asUtc - offset(asUtc);
  t = asUtc - offset(t); // seconda passata per i cambi d'ora
  return new Date(t);
}

function flightTime(s, tz) {
  if (!s) return undefined;
  if (tz && /\+00:00$|Z$/.test(s)) return zonedToUtc(s, tz) || undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

const FLIGHT_STATUS = { scheduled: 'programmato', active: 'in volo', landed: 'atterrato', cancelled: 'cancellato', incident: 'incidente', diverted: 'dirottato' };

/** Risposta AviationStack → stato del trasporto (arrivo del volo). */
function parseAviationstack(body) {
  const f = (body?.data || [])[0];
  if (!f) return { errore: 'Volo non trovato' };
  const a = f.arrival || {};
  const previsto = flightTime(a.scheduled, a.timezone);
  const stimato = flightTime(a.actual || a.estimated, a.timezone) || (previsto && a.delay ? new Date(previsto.getTime() + a.delay * 60000) : previsto);
  const ritardoMin = a.delay != null ? Number(a.delay) : previsto && stimato ? Math.round((stimato - previsto) / 60000) : undefined;
  return {
    stato: FLIGHT_STATUS[f.flight_status] || f.flight_status,
    previsto,
    stimato,
    ritardoMin,
    dettaglio: [a.airport, a.terminal && `terminal ${a.terminal}`, a.gate && `gate ${a.gate}`, a.baggage && `nastro ${a.baggage}`].filter(Boolean).join(' · ').slice(0, 200),
  };
}

/** Riga dell'autocomplete ViaggiaTreno: "9611 - MILANO CENTRALE - 04/12/26|9611-S01700-1764802800000". */
function parseTrainSearch(text, { data } = {}) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const parsed = lines.map((l) => {
    const [label, code] = l.split('|');
    const [numero, origine, ms] = String(code || '').split('-');
    return { label, numero, origine, dataMs: Number(ms) };
  }).filter((x) => x.numero && x.origine);
  if (!parsed.length) return null;
  if (data) {
    const hit = parsed.find((x) => x.dataMs && new Date(x.dataMs).toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' }) === data);
    if (hit) return hit;
  }
  return parsed[0];
}

/**
 * Andamento treno → stato alla stazione di presa (la fermata il cui nome compare in `stazione`,
 * altrimenti l'arrivo finale).
 */
function parseTrainStatus(body, { stazione } = {}) {
  if (!body || typeof body !== 'object') return { errore: 'Treno non trovato' };
  const fermate = body.fermate || [];
  const target = (stazione && fermate.find((f) => norm(stazione).includes(norm(f.stazione)) || norm(f.stazione).includes(norm(stazione))))
    || fermate[fermate.length - 1];
  const ritardoMin = Number(target?.ritardoArrivo ?? body.ritardo ?? 0);
  const previsto = target?.arrivo_teorico ? new Date(target.arrivo_teorico) : body.orarioArrivo ? new Date(body.orarioArrivo) : undefined;
  const stimato = target?.arrivoReale ? new Date(target.arrivoReale) : previsto ? new Date(previsto.getTime() + ritardoMin * 60000) : undefined;
  const soppresso = body.provvedimento === 1 || /soppress/i.test(JSON.stringify(body.subTitle || ''));
  const arrivato = Boolean(target?.arrivoReale);
  return {
    stato: soppresso ? 'soppresso' : arrivato ? 'arrivato' : body.stazioneUltimoRilevamento && body.stazioneUltimoRilevamento !== '--' ? 'in viaggio' : 'programmato',
    previsto,
    stimato,
    ritardoMin,
    dettaglio: [target?.stazione, target?.binarioEffettivoArrivoDescrizione && `binario ${target.binarioEffettivoArrivoDescrizione}`,
      body.stazioneUltimoRilevamento && body.stazioneUltimoRilevamento !== '--' && `ultimo rilevamento ${body.stazioneUltimoRilevamento}`].filter(Boolean).join(' · ').slice(0, 200),
  };
}

/** Variazione da segnalare (ritardo cambiato di almeno `sogliaMin` o cancellazione). */
function significantChange(prev = {}, next = {}, sogliaMin = 15) {
  if (next.errore) return false;
  if (['cancellato', 'soppresso', 'dirottato'].includes(next.stato) && prev.stato !== next.stato) return true;
  const a = Number(prev.ritardoMin || 0); const b = Number(next.ritardoMin || 0);
  return Math.abs(b - a) >= sogliaMin;
}

module.exports = { zonedToUtc, parseAviationstack, parseTrainSearch, parseTrainStatus, significantChange, FLIGHT_STATUS };
