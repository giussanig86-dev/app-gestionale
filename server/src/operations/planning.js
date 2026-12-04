/**
 * Planning: transizioni di stato della corsa e controllo dei conflitti di assegnazione. Funzioni pure.
 */

const DURATA_DEFAULT_MIN = 60;

/** Stati da cui si può passare a ciascuno stato. */
const TRANSIZIONI = {
  prenotata: [],
  assegnata: ['prenotata', 'assegnata'],
  aperta: ['prenotata', 'assegnata'],
  chiusa: ['prenotata', 'assegnata', 'aperta'],
  annullata: ['prenotata', 'assegnata', 'aperta'],
};

const ATTIVI = ['prenotata', 'assegnata', 'aperta'];

function canTransition(da, a) {
  return (TRANSIZIONI[a] || []).includes(da);
}

/** Intervallo occupato dalla corsa. */
function slot(ride) {
  const inizio = new Date(ride.inizio);
  const fine = ride.fine ? new Date(ride.fine) : new Date(inizio.getTime() + (ride.durataStimataMin || DURATA_DEFAULT_MIN) * 60000);
  return { inizio, fine };
}

const overlap = (a, b) => a.inizio < b.fine && b.inizio < a.fine;
const sameId = (a, b) => a && b && String(a._id || a) === String(b._id || b);

/**
 * Avvisi per un'assegnazione (non bloccanti di per sé: la UI chiede conferma).
 * @param {object} p
 * @param {object} p.ride corsa da assegnare (inizio, durataStimataMin, passeggeri)
 * @param {string} [p.driverId]
 * @param {string} [p.vehicleId]
 * @param {Array} p.rides altre corse attive dello stesso periodo
 * @param {Array} p.shifts turni del periodo
 * @param {object} [p.vehicle] mezzo (posti)
 * @returns {Array<{codice, messaggio}>}
 */
function assignmentWarnings({ ride, driverId, vehicleId, rides = [], shifts = [], vehicle }) {
  const out = [];
  const s = slot(ride);
  const others = rides.filter((r) => !sameId(r._id, ride._id) && ATTIVI.includes(r.stato) && overlap(slot(r), s));
  if (driverId) {
    const busy = others.find((r) => sameId(r.driverId, driverId));
    if (busy) out.push({ codice: 'autista_occupato', messaggio: `L'autista ha già un servizio dalle ${hhmm(busy.inizio)} (${busy.partenza || ''} → ${busy.arrivo || ''})` });
    const turniAutista = shifts.filter((t) => sameId(t.driverId, driverId));
    if (turniAutista.length && !turniAutista.some((t) => new Date(t.inizio) <= s.inizio && new Date(t.fine) >= s.fine)) {
      out.push({ codice: 'fuori_turno', messaggio: 'Il servizio è fuori dal turno dell\'autista' });
    }
  }
  if (vehicleId) {
    const busy = others.find((r) => sameId(r.vehicleId, vehicleId));
    if (busy) out.push({ codice: 'mezzo_occupato', messaggio: `Il mezzo è già impegnato dalle ${hhmm(busy.inizio)}` });
    if (vehicle?.posti && ride.passeggeri && ride.passeggeri > vehicle.posti) {
      out.push({ codice: 'posti', messaggio: `Passeggeri (${ride.passeggeri}) oltre i posti del mezzo (${vehicle.posti})` });
    }
  }
  return out;
}

/** Mezzo del turno dell'autista che copre la corsa (per proporlo in automatico). */
function vehicleFromShift({ ride, driverId, shifts = [] }) {
  const s = slot(ride);
  const t = shifts.find((x) => sameId(x.driverId, driverId) && new Date(x.inizio) <= s.inizio && new Date(x.fine) >= s.inizio && x.vehicleId);
  return t ? t.vehicleId : undefined;
}

function hhmm(d) {
  return new Date(d).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
}

module.exports = { TRANSIZIONI, ATTIVI, canTransition, slot, overlap, assignmentWarnings, vehicleFromShift, DURATA_DEFAULT_MIN };
