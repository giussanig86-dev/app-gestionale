/** Prenotazioni e assegnazioni: autista, mezzo, turni, presa in carico. */
const Ride = require('../models/Ride');
const Shift = require('../models/Shift');
const Vehicle = require('../models/Vehicle');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { zonedToUtc } = require('../operations/tracking');
const { assignmentWarnings, vehicleFromShift, canTransition, ATTIVI } = require('../operations/planning');

async function context(tenantId, ride) {
  const from = new Date(new Date(ride.inizio).getTime() - 24 * 3600000);
  const to = new Date(new Date(ride.inizio).getTime() + 24 * 3600000);
  const [rides, shifts] = await Promise.all([
    Ride.find({ tenantId, stato: { $in: ATTIVI }, inizio: { $gte: from, $lte: to } }).lean(),
    Shift.find({ tenantId, inizio: { $lte: to }, fine: { $gte: from } }).lean(),
  ]);
  return { rides, shifts };
}

/**
 * Assegna autista e/o mezzo. Con avvisi (autista occupato, fuori turno, mezzo occupato, posti) e
 * senza `forza` risponde 409 con l'elenco: la UI chiede conferma e ripete con forza=true.
 */
async function assign(tenantId, rideId, { driverId, vehicleId, forza = false } = {}) {
  const ride = await Ride.findOne({ _id: rideId, tenantId });
  if (!ride) throw new AppError('Corsa non trovata', 404);
  if (!ATTIVI.includes(ride.stato)) throw new AppError(`Corsa ${ride.stato}: non assegnabile`, 409);
  if (ride.affidamento?.stato && ['proposto', 'accettato'].includes(ride.affidamento.stato)) {
    throw new AppError('Corsa affidata a un fornitore: revoca prima l\'affidamento', 409);
  }
  if (driverId && !(await User.exists({ _id: driverId, tenantId, attivo: true }))) throw new AppError('Autista non trovato', 422);
  const ctx = await context(tenantId, ride);
  if (driverId && !vehicleId && !ride.vehicleId) vehicleId = vehicleFromShift({ ride, driverId, shifts: ctx.shifts });
  const vehicle = vehicleId ? await Vehicle.findOne({ _id: vehicleId, tenantId }).lean() : null;
  if (vehicleId && !vehicle) throw new AppError('Mezzo non trovato', 422);
  const avvisi = assignmentWarnings({ ride, driverId, vehicleId, ...ctx, vehicle });
  if (avvisi.length && !forza) throw new AppError('Assegnazione con avvisi: confermare', 409, avvisi.map((a) => a.messaggio));
  if (driverId !== undefined) {
    if (String(ride.driverId || '') !== String(driverId || '')) ride.accettataAt = undefined;
    ride.driverId = driverId || undefined;
  }
  if (vehicleId !== undefined) ride.vehicleId = vehicleId || undefined;
  if (ride.stato === 'prenotata' && ride.driverId) ride.stato = 'assegnata';
  if (ride.stato === 'assegnata' && !ride.driverId) ride.stato = 'prenotata';
  await ride.save();
  await require('./network').syncFromExternal(ride);
  return { ride, avvisi };
}

/** L'autista prende in carico il servizio (dall'app). */
async function accept(tenantId, rideId, user) {
  const ride = await Ride.findOne({ _id: rideId, tenantId, driverId: user._id });
  if (!ride) throw new AppError('Servizio non trovato', 404);
  if (!['assegnata', 'prenotata'].includes(ride.stato)) throw new AppError('Servizio non più da accettare', 409);
  ride.accettataAt = new Date();
  await ride.save();
  await require('./network').syncFromExternal(ride);
  return ride;
}

/** Inizio del servizio: la corsa diventa "aperta" (poi si chiude con l'emissione del documento). */
async function start(tenantId, rideId, user) {
  const q = { _id: rideId, tenantId };
  if (user.ruolo === 'autista') q.driverId = user._id;
  const ride = await Ride.findOne(q);
  if (!ride) throw new AppError('Servizio non trovato', 404);
  if (!canTransition(ride.stato, 'aperta')) throw new AppError(`Servizio ${ride.stato}: non avviabile`, 409);
  ride.stato = 'aperta';
  ride.avviataAt = new Date();
  if (!ride.accettataAt) ride.accettataAt = ride.avviataAt;
  await ride.save();
  await require('./network').syncFromExternal(ride);
  return ride;
}

async function calendar(tenantId, { da, a, driverId }) {
  const dal = zonedToUtc(`${da}T00:00`, 'Europe/Rome');
  const al = zonedToUtc(`${a}T23:59:59`, 'Europe/Rome');
  const q = { tenantId, inizio: { $gte: dal, $lte: al } };
  if (driverId) q.driverId = driverId;
  const [rides, shifts] = await Promise.all([
    Ride.find(q).sort({ inizio: 1 }).populate('customerId', 'tipo denominazione nome cognome').populate('vehicleId', 'targa posti')
      .populate('driverId', 'nome cognome').populate('affidamento.supplierId', 'denominazione'),
    Shift.find({ tenantId, inizio: { $lte: al }, fine: { $gte: dal }, ...(driverId ? { driverId } : {}) })
      .sort({ inizio: 1 }).populate('driverId', 'nome cognome').populate('vehicleId', 'targa'),
  ]);
  return { rides, shifts };
}

module.exports = { assign, accept, start, calendar };
