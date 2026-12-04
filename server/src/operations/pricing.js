/**
 * Calcolo del prezzo di un servizio dal tariffario (importi IVA inclusa). Funzioni pure.
 * Ordine: tratta a prezzo fisso, altrimenti quota fissa + km; poi minimo, maggiorazioni
 * notturna/festiva (la più alta delle due), supplemento passeggeri, arrotondamento.
 */
const { toCents, fromCents } = require('../utils/money');

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Parole generiche che non identificano un luogo. */
const GENERICHE = new Set(['aeroporto', 'airport', 'stazione', 'station', 'porto', 'di', 'del', 'della', 'dei', 'de', 'la', 'il', 'lo', 'le', 'fs', 'ff', 'ss']);
const parole = (s) => norm(s).split(' ').filter((w) => w.length > 1 && !GENERICHE.has(w));

/**
 * La località indicata corrisponde al nome della tratta: uno contiene l'altro, oppure tutte le
 * parole significative della tratta compaiono nella località (es. "Malpensa T1" ↔ "Aeroporto Malpensa").
 */
const match = (luogo, nomeTratta) => {
  const a = norm(luogo); const b = norm(nomeTratta);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const pt = parole(nomeTratta); const pl = new Set(parole(luogo));
  return pt.length > 0 && pt.every((w) => pl.has(w));
};

function findTratta(tariff, partenza, arrivo) {
  for (const t of tariff?.tratte || []) {
    if (match(partenza, t.da) && match(arrivo, t.a)) return t;
    if (t.bidirezionale !== false && match(partenza, t.a) && match(arrivo, t.da)) return t;
  }
  return null;
}

/** Pasqua (algoritmo di Gauss/Meeus), per il Lunedì dell'Angelo. */
function easter(year) {
  const a = year % 19; const b = Math.floor(year / 100); const c = year % 100;
  const d = Math.floor(b / 4); const e = b % 4; const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3); const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4); const k = c % 4; const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

/** Parti della data nell'ora italiana. */
function romeParts(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', weekday: 'short', hourCycle: 'h23',
  }).formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour), weekday: p.weekday };
}

const FESTIVI_FISSI = ['01-01', '01-06', '04-25', '05-01', '06-02', '08-15', '11-01', '12-08', '12-25', '12-26'];

function isFestivo(d) {
  const p = romeParts(d);
  if (p.weekday === 'Sun') return true;
  const mmdd = `${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  if (FESTIVI_FISSI.includes(mmdd)) return true;
  const e = easter(p.year);
  const pasquetta = new Date(Date.UTC(p.year, e.month - 1, e.day + 1));
  return pasquetta.getUTCMonth() + 1 === p.month && pasquetta.getUTCDate() === p.day;
}

function isNotturno(d) {
  const h = romeParts(d).hour;
  return h >= 22 || h < 6;
}

function arrotonda(cents, passo) {
  if (!passo) return cents;
  const step = toCents(passo);
  return Math.ceil(cents / step) * step;
}

/**
 * @returns {{ importo:number, righe:Array<{descrizione, importo}>, tratta?:object, mancaKm?:boolean }}
 */
function calcolaPrezzo({ tariff, partenza, arrivo, km, inizio, passeggeri, tipoServizio }) {
  if (!tariff) return { importo: 0, righe: [] };
  const righe = [];
  let base;
  const tratta = findTratta(tariff, partenza, arrivo);
  if (tratta) {
    base = toCents(tratta.prezzo);
    righe.push({ descrizione: `Tratta ${tratta.da} – ${tratta.a}`, importo: fromCents(base) });
  } else {
    if (!km && tariff.perKm) return { importo: 0, righe: [], mancaKm: true };
    const fisso = toCents(tariff.quotaFissa);
    const kmCents = Math.round(toCents(tariff.perKm) * Number(km || 0));
    base = fisso + kmCents;
    if (fisso) righe.push({ descrizione: 'Quota fissa', importo: fromCents(fisso) });
    if (kmCents) righe.push({ descrizione: `${Number(km)} km × ${Number(tariff.perKm).toFixed(2)} €`, importo: fromCents(kmCents) });
    const min = toCents(tariff.minimo);
    if (base < min) { righe.push({ descrizione: 'Integrazione al minimo', importo: fromCents(min - base) }); base = min; }
  }
  let tot = base;
  if (inizio) {
    const pct = Math.max(isNotturno(inizio) ? tariff.maggiorazioneNotturnaPct || 0 : 0, isFestivo(inizio) ? tariff.maggiorazioneFestivaPct || 0 : 0);
    if (pct) {
      const m = Math.round((base * pct) / 100);
      const label = isNotturno(inizio) && (tariff.maggiorazioneNotturnaPct || 0) >= (isFestivo(inizio) ? tariff.maggiorazioneFestivaPct || 0 : 0) ? 'notturna' : 'festiva';
      righe.push({ descrizione: `Maggiorazione ${label} ${pct}%`, importo: fromCents(m) });
      tot += m;
    }
  }
  const extraPax = Math.max(0, Number(passeggeri || 0) - (tariff.passeggeriInclusi || 4));
  if (extraPax && tariff.supplementoPasseggero) {
    const sp = extraPax * toCents(tariff.supplementoPasseggero);
    righe.push({ descrizione: `Supplemento ${extraPax} passeggeri`, importo: fromCents(sp) });
    tot += sp;
  }
  const rounded = arrotonda(tot, tariff.arrotondamento);
  if (rounded !== tot) { righe.push({ descrizione: 'Arrotondamento', importo: fromCents(rounded - tot) }); tot = rounded; }
  return { importo: fromCents(tot), righe, ...(tratta ? { tratta } : {}) };
}

module.exports = { calcolaPrezzo, findTratta, isFestivo, isNotturno, easter, norm };
