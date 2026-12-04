/**
 * Operatività del cliente NCC: planning (turni, assegnazioni, invio servizi), scadenzario,
 * fornitori e subappalto, tariffe e preventivi, monitoraggio voli/treni, statistiche, notifiche.
 * Montato dentro /api/t (requireAuth + tenantScope già applicati).
 */
const express = require('express');
const Ride = require('../models/Ride');
const Shift = require('../models/Shift');
const Deadline = require('../models/Deadline');
const Supplier = require('../models/Supplier');
const Tariff = require('../models/Tariff');
const Quote = require('../models/Quote');
const Tenant = require('../models/Tenant');
const Vehicle = require('../models/Vehicle');
const User = require('../models/User');
const Notification = require('../models/Notification');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const S = require('./schemas');
const { validate } = require('../middleware/validate');
const { requireRole } = require('../middleware/auth');
const { crudRouter } = require('./crud');
const { audit } = require('../services/audit');
const planning = require('../services/planning');
const sharing = require('../services/sharing');
const network = require('../services/network');
const deadlines = require('../services/deadlines');
const quotes = require('../services/quotes');
const tracking = require('../services/tracking');
const { stats } = require('../services/stats');
const { isoDateRome, addDays } = require('../utils/dates');
const { zonedToUtc } = require('../operations/tracking');

const r = express.Router();
const GESTIONE = requireRole('studio', 'titolare');
const isoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

async function assertRefs(tenantId, refs) {
  for (const [M, id] of refs) {
    if (id && !(await M.exists({ _id: id, tenantId }))) throw new AppError(`${M.modelName} non appartiene al cliente`, 422);
  }
}

// ── Turni ──
r.get('/shifts', asyncHandler(async (req, res) => {
  const q = { tenantId: req.tenantId };
  if (req.user.ruolo === 'autista') q.driverId = req.user._id;
  if (isoDate(req.query.da)) q.fine = { $gte: new Date(`${req.query.da}T00:00:00Z`) };
  if (isoDate(req.query.a)) q.inizio = { $lte: new Date(`${req.query.a}T23:59:59Z`) };
  res.json(await Shift.find(q).sort({ inizio: 1 }).limit(1000).populate('driverId', 'nome cognome').populate('vehicleId', 'targa'));
}));
r.post('/shifts', GESTIONE, validate(S.shift), asyncHandler(async (req, res) => {
  await assertRefs(req.tenantId, [[User, req.body.driverId], [Vehicle, req.body.vehicleId]]);
  const s = await Shift.create({ ...req.body, tenantId: req.tenantId });
  res.status(201).json(s);
}));
r.patch('/shifts/:id', GESTIONE, validate(S.shift.innerType().partial()), asyncHandler(async (req, res) => {
  const s = await Shift.findOne({ _id: req.params.id, tenantId: req.tenantId });
  if (!s) throw new AppError('Turno non trovato', 404);
  const data = req.body;
  await assertRefs(req.tenantId, [[User, data.driverId], [Vehicle, data.vehicleId]]);
  Object.assign(s, data);
  await s.save();
  res.json(s);
}));
r.delete('/shifts/:id', GESTIONE, asyncHandler(async (req, res) => {
  const s = await Shift.findOneAndDelete({ _id: req.params.id, tenantId: req.tenantId });
  if (!s) throw new AppError('Turno non trovato', 404);
  res.json(s);
}));

// ── Planning: calendario, assegnazione, presa in carico ──
r.get('/calendar', asyncHandler(async (req, res) => {
  const da = isoDate(req.query.da) ? req.query.da : isoDateRome();
  const a = isoDate(req.query.a) ? req.query.a : isoDateRome(addDays(new Date(`${da}T12:00:00Z`), 6));
  const driverId = req.user.ruolo === 'autista' ? req.user._id : req.query.driverId;
  res.json(await planning.calendar(req.tenantId, { da, a, driverId }));
}));

r.post('/rides/:id/assign', GESTIONE, asyncHandler(async (req, res) => {
  const { driverId, vehicleId, forza } = req.body || {};
  await assertRefs(req.tenantId, [[User, driverId], [Vehicle, vehicleId]]);
  const out = await planning.assign(req.tenantId, req.params.id, { driverId, vehicleId, forza: !!forza });
  await audit(req, 'ride.assign', { entita: 'ride', entitaId: req.params.id, dettagli: { driverId, vehicleId, forza: !!forza } });
  res.json(out);
}));
r.post('/rides/:id/accept', asyncHandler(async (req, res) => {
  res.json(await planning.accept(req.tenantId, req.params.id, req.user));
}));
r.post('/rides/:id/start', asyncHandler(async (req, res) => {
  res.json(await planning.start(req.tenantId, req.params.id, req.user));
}));

// ── Invio del servizio (WhatsApp / Telegram / email / link) ──
r.post('/rides/:id/share', GESTIONE, asyncHandler(async (req, res) => {
  const { destinatario, canale, telefono, email } = req.body || {};
  if (destinatario && !['autista', 'fornitore'].includes(destinatario)) throw new AppError('Destinatario non valido', 400);
  if (canale && !['whatsapp', 'telegram', 'email', 'link'].includes(canale)) throw new AppError('Canale non valido', 400);
  const out = await sharing.share(req.tenantId, req.params.id, { destinatario, canale, telefono, email });
  await audit(req, 'ride.share', { entita: 'ride', entitaId: req.params.id, dettagli: { destinatario, canale } });
  res.json(out);
}));

// ── Subappalto ──
r.post('/rides/:id/affida', GESTIONE, asyncHandler(async (req, res) => {
  const { supplierId, compenso, nota } = req.body || {};
  if (!/^[a-f0-9]{24}$/i.test(supplierId || '')) throw new AppError('Fornitore mancante', 400);
  if (!(Number(compenso) >= 0)) throw new AppError('Compenso non valido', 400);
  const out = await network.affida(req.tenantId, req.params.id, { supplierId, compenso: Number(compenso), nota: nota ? String(nota).slice(0, 300) : undefined });
  await audit(req, 'ride.affida', { entita: 'ride', entitaId: req.params.id, dettagli: { supplierId, compenso, rete: out.rete } });
  res.json(out);
}));
r.post('/rides/:id/revoca', GESTIONE, asyncHandler(async (req, res) => {
  const out = await network.revoca(req.tenantId, req.params.id);
  await audit(req, 'ride.revoca', { entita: 'ride', entitaId: req.params.id });
  res.json(out);
}));
r.post('/rides/:id/rifiuta', GESTIONE, asyncHandler(async (req, res) => {
  const out = await network.rifiutaDaRete(req.tenantId, req.params.id, { nota: req.body?.nota ? String(req.body.nota).slice(0, 300) : undefined });
  await audit(req, 'ride.rifiuta_rete', { entita: 'ride', entitaId: req.params.id });
  res.json(out);
}));

// ── Voli e treni ──
r.post('/rides/:id/tracking/refresh', asyncHandler(async (req, res) => {
  const q = { _id: req.params.id, tenantId: req.tenantId };
  if (req.user.ruolo === 'autista') q.driverId = req.user._id;
  const ride = await Ride.findOne(q);
  if (!ride) throw new AppError('Corsa non trovata', 404);
  res.json(await tracking.refreshRide(ride, { notifica: false }));
}));

// ── Scadenzario ──
r.get('/deadlines', GESTIONE, asyncHandler(async (req, res) => {
  const q = { tenantId: req.tenantId };
  if (req.query.completata !== 'tutte') q.completata = req.query.completata === 'true';
  res.json(await Deadline.find(q).sort({ scadenza: 1 }).limit(1000).populate('vehicleId', 'targa marcaModello').populate('userId', 'nome cognome'));
}));
r.post('/deadlines', GESTIONE, validate(S.deadline), asyncHandler(async (req, res) => {
  await assertRefs(req.tenantId, [[Vehicle, req.body.vehicleId], [User, req.body.userId]]);
  const d = await Deadline.create({ ...req.body, tenantId: req.tenantId });
  await audit(req, 'deadline.create', { entita: 'deadline', entitaId: d._id });
  res.status(201).json(d);
}));
r.patch('/deadlines/:id', GESTIONE, validate(S.deadline.innerType().partial()), asyncHandler(async (req, res) => {
  await assertRefs(req.tenantId, [[Vehicle, req.body.vehicleId], [User, req.body.userId]]);
  const d = await Deadline.findOneAndUpdate({ _id: req.params.id, tenantId: req.tenantId }, { $set: req.body }, { new: true, runValidators: true });
  if (!d) throw new AppError('Scadenza non trovata', 404);
  res.json(d);
}));
r.post('/deadlines/:id/complete', GESTIONE, asyncHandler(async (req, res) => {
  const nuova = req.body?.nuovaScadenza ? new Date(req.body.nuovaScadenza) : undefined;
  if (nuova && Number.isNaN(nuova.getTime())) throw new AppError('Data non valida', 400);
  const out = await deadlines.complete(req.tenantId, req.params.id, { nuovaScadenza: nuova });
  await audit(req, 'deadline.complete', { entita: 'deadline', entitaId: req.params.id });
  res.json(out);
}));
r.delete('/deadlines/:id', GESTIONE, asyncHandler(async (req, res) => {
  const d = await Deadline.findOneAndDelete({ _id: req.params.id, tenantId: req.tenantId });
  if (!d) throw new AppError('Scadenza non trovata', 404);
  await audit(req, 'deadline.delete', { entita: 'deadline', entitaId: d._id });
  res.json(d);
}));

// ── Fornitori (il collegamento al collega della rete si fa per partita IVA) ──
r.get('/suppliers', GESTIONE, asyncHandler(async (req, res) => {
  const q = { tenantId: req.tenantId };
  if (req.query.attivo !== undefined) q.attivo = req.query.attivo === 'true';
  const list = await Supplier.find(q).sort({ denominazione: 1 }).populate('tenantCollegatoId', 'rete');
  res.json(list.map((s) => {
    const o = s.toJSON();
    o.rete = s.tenantCollegatoId ? (s.tenantCollegatoId.rete?.accettaAffidamenti ? 'attiva' : 'non_attiva') : null;
    o.tenantCollegatoId = s.tenantCollegatoId?._id;
    return o;
  }));
}));
r.post('/suppliers', GESTIONE, validate(S.supplier), asyncHandler(async (req, res) => {
  const s = new Supplier({ ...req.body, tenantId: req.tenantId });
  await network.linkColleague(req.tenantId, s);
  await s.save();
  await audit(req, 'supplier.create', { entita: 'supplier', entitaId: s._id });
  res.status(201).json(s);
}));
r.patch('/suppliers/:id', GESTIONE, validate(S.supplier.partial()), asyncHandler(async (req, res) => {
  const s = await Supplier.findOne({ _id: req.params.id, tenantId: req.tenantId });
  if (!s) throw new AppError('Fornitore non trovato', 404);
  Object.assign(s, req.body);
  if ('partitaIva' in req.body) await network.linkColleague(req.tenantId, s);
  await s.save();
  res.json(s);
}));
r.delete('/suppliers/:id', GESTIONE, asyncHandler(async (req, res) => {
  const s = await Supplier.findOneAndUpdate({ _id: req.params.id, tenantId: req.tenantId }, { attivo: false }, { new: true });
  if (!s) throw new AppError('Fornitore non trovato', 404);
  res.json(s);
}));

// ── Tariffe ──
r.use('/tariffs', (req, _res, next) => {
  // una sola tariffa predefinita
  if (['POST', 'PATCH'].includes(req.method) && req.body?.predefinita === true) {
    Tariff.updateMany({ tenantId: req.tenantId }, { predefinita: false }).then(() => next(), next);
  } else next();
}, crudRouter(Tariff, S.tariff, { name: 'tariff', readRoles: ['studio', 'titolare'], sort: { predefinita: -1, nome: 1 } }));

// ── Preventivi e richieste online ──
r.get('/quotes', GESTIONE, asyncHandler(async (req, res) => {
  const q = { tenantId: req.tenantId };
  if (req.query.stato) q.stato = { $in: String(req.query.stato).split(',') };
  res.json(await Quote.find(q).sort({ createdAt: -1 }).limit(500).populate('customerId', 'denominazione nome cognome email'));
}));
r.post('/quotes/calc', GESTIONE, asyncHandler(async (req, res) => {
  const parsed = S.quote.shape.servizio.safeParse(req.body?.servizio || {});
  if (!parsed.success) throw new AppError('Dati del servizio non validi', 422, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  const servizio = parsed.data;
  res.json(await quotes.calc(req.tenantId, servizio, { tariffId: req.body?.tariffId }));
}));
r.post('/quotes', GESTIONE, validate(S.quote), asyncHandler(async (req, res) => {
  await assertRefs(req.tenantId, [[require('../models/Customer'), req.body.customerId], [Tariff, req.body.tariffId]]);
  const q = await quotes.create(req.tenantId, req.body);
  await audit(req, 'quote.create', { entita: 'quote', entitaId: q._id });
  res.status(201).json(q);
}));
r.patch('/quotes/:id', GESTIONE, validate(S.quote.partial()), asyncHandler(async (req, res) => {
  await assertRefs(req.tenantId, [[require('../models/Customer'), req.body.customerId], [Tariff, req.body.tariffId]]);
  res.json(await quotes.update(req.tenantId, req.params.id, req.body));
}));
r.post('/quotes/:id/send', GESTIONE, asyncHandler(async (req, res) => {
  const out = await quotes.send(req.tenantId, req.params.id);
  await audit(req, 'quote.send', { entita: 'quote', entitaId: req.params.id, dettagli: { email: out.emailInviata } });
  res.json(out);
}));
r.post('/quotes/:id/convert', GESTIONE, asyncHandler(async (req, res) => {
  const out = await quotes.convert(req.tenantId, req.params.id);
  await audit(req, 'quote.convert', { entita: 'quote', entitaId: req.params.id, dettagli: { rideId: out.ride._id } });
  res.json(out);
}));
r.post('/quotes/:id/reject', GESTIONE, asyncHandler(async (req, res) => {
  const q = await Quote.findOneAndUpdate({ _id: req.params.id, tenantId: req.tenantId, stato: { $in: ['richiesta', 'bozza', 'inviato'] } }, { stato: 'rifiutato', rispostaAt: new Date() }, { new: true });
  if (!q) throw new AppError('Preventivo non trovato o già chiuso', 404);
  res.json(q);
}));

// ── Impostazioni: rete e prenotazioni online ──
r.get('/settings/operativita', GESTIONE, asyncHandler(async (req, res) => {
  const t = await Tenant.findById(req.tenantId).select('rete prenotazioniOnline denominazione nome cognome');
  res.json({ rete: t.rete || { accettaAffidamenti: false }, prenotazioniOnline: t.prenotazioniOnline || { attiva: false } });
}));
r.patch('/settings/operativita', GESTIONE, validate(S.tenantSettings), asyncHandler(async (req, res) => {
  const set = {};
  if (req.body.rete) set['rete.accettaAffidamenti'] = req.body.rete.accettaAffidamenti;
  if (req.body.prenotazioniOnline) {
    const p = req.body.prenotazioniOnline;
    if (p.attiva && !p.slug) throw new AppError('Per attivare le prenotazioni online scegli un indirizzo (slug)', 422);
    if (p.tariffId) await assertRefs(req.tenantId, [[Tariff, p.tariffId]]);
    for (const [k, v] of Object.entries(p)) set[`prenotazioniOnline.${k}`] = v ?? undefined;
  }
  try {
    const t = await Tenant.findByIdAndUpdate(req.tenantId, { $set: set }, { new: true, runValidators: true }).select('rete prenotazioniOnline');
    await audit(req, 'tenant.settings_operativita', { entita: 'tenant', entitaId: req.tenantId, dettagli: req.body });
    res.json({ rete: t.rete, prenotazioniOnline: t.prenotazioniOnline });
  } catch (e) {
    if (e.code === 11000) throw new AppError('Indirizzo già usato da un altro cliente: scegline un altro', 409);
    throw e;
  }
}));

// ── Statistiche ──
r.get('/stats', GESTIONE, asyncHandler(async (req, res) => {
  const oggi = isoDateRome();
  const da = isoDate(req.query.da) ? req.query.da : `${oggi.slice(0, 4)}-01-01`;
  const a = isoDate(req.query.a) ? req.query.a : oggi;
  if (da > a) throw new AppError('Periodo non valido', 400);
  res.json({ da, a, ...(await stats(req.tenantId, { da, a })) });
}));

// ── Notifiche del cliente ──
r.get('/notifications', GESTIONE, asyncHandler(async (req, res) => {
  const q = { destinatario: 'tenant', tenantId: req.tenantId };
  if (req.query.nonLette === 'true') q.letta = false;
  res.json(await Notification.find(q).sort({ createdAt: -1 }).limit(100));
}));
r.post('/notifications/:id/read', GESTIONE, asyncHandler(async (req, res) => {
  const n = await Notification.findOneAndUpdate({ _id: req.params.id, destinatario: 'tenant', tenantId: req.tenantId }, { letta: true }, { new: true });
  if (!n) throw new AppError('Notifica non trovata', 404);
  res.json(n);
}));
r.post('/notifications/read-all', GESTIONE, asyncHandler(async (req, res) => {
  await Notification.updateMany({ destinatario: 'tenant', tenantId: req.tenantId, letta: false }, { letta: true });
  res.json({ ok: true });
}));

// ── Agenda per la dashboard: servizi di oggi/domani e scadenze vicine ──
r.get('/agenda', asyncHandler(async (req, res) => {
  const oggi = isoDateRome();
  const dopodomani = isoDateRome(addDays(new Date(), 2));
  const q = { tenantId: req.tenantId, stato: { $in: ['prenotata', 'assegnata', 'aperta'] }, inizio: { $gte: zonedToUtc(`${oggi}T00:00`, 'Europe/Rome'), $lt: zonedToUtc(`${dopodomani}T00:00`, 'Europe/Rome') } };
  if (req.user.ruolo === 'autista') q.driverId = req.user._id;
  const servizi = await Ride.find(q).sort({ inizio: 1 }).limit(100).populate('driverId', 'nome cognome').populate('vehicleId', 'targa').populate('customerId', 'denominazione nome cognome');
  const scadenze = req.user.ruolo === 'autista' ? [] : await Deadline.find({ tenantId: req.tenantId, completata: false, scadenza: { $lte: addDays(new Date(), 30) } }).sort({ scadenza: 1 }).limit(20).populate('vehicleId', 'targa').populate('userId', 'nome cognome');
  const richieste = req.user.ruolo === 'autista' ? 0 : await Quote.countDocuments({ tenantId: req.tenantId, stato: 'richiesta' });
  res.json({ servizi, scadenze, richiesteOnline: richieste, daAssegnare: servizi.filter((s) => s.stato === 'prenotata').length });
}));

module.exports = r;
