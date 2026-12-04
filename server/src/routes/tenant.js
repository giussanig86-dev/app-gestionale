/**
 * API del cliente NCC (titolare, autisti) e dello studio quando opera su un cliente (X-Tenant-Id).
 */
const express = require('express');
const Ride = require('../models/Ride');
const Vehicle = require('../models/Vehicle');
const Customer = require('../models/Customer');
const Expense = require('../models/Expense');
const User = require('../models/User');
const FiscalDocument = require('../models/FiscalDocument');
const PassiveInvoice = require('../models/PassiveInvoice');
const ExportRun = require('../models/ExportRun');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const S = require('./schemas');
const { validate } = require('../middleware/validate');
const { requireAuth, requireRole, tenantScope } = require('../middleware/auth');
const { crudRouter } = require('./crud');
const emission = require('../services/emission');
const documents = require('../services/documents');
const { runExport } = require('../services/datevExport');
const { audit } = require('../services/audit');
const network = require('../services/network');
const { isoDateRome } = require('../utils/dates');

const r = express.Router();
r.use(requireAuth, tenantScope);

r.use('/vehicles', crudRouter(Vehicle, S.vehicle, { name: 'vehicle', sort: { targa: 1 } }));
r.use('/customers', crudRouter(Customer, S.customer, { name: 'customer', writeRoles: ['studio', 'titolare', 'autista'], sort: { denominazione: 1, cognome: 1 } }));
r.use('/expenses', crudRouter(Expense, S.expense, { name: 'expense', writeRoles: ['studio', 'titolare', 'autista'], sort: { data: -1 } }));

// ── Utenti del cliente (autisti) ──
r.get('/users', requireRole('studio', 'titolare'), asyncHandler(async (req, res) => {
  res.json(await User.find({ tenantId: req.tenantId }).sort({ ruolo: 1, cognome: 1 }));
}));
r.post('/users', requireRole('studio', 'titolare'), validate(S.user), asyncHandler(async (req, res) => {
  const { password, ...data } = req.body;
  const u = new User({ ...data, tenantId: req.tenantId });
  await u.setPassword(password);
  await u.save();
  await audit(req, 'user.create', { entita: 'user', entitaId: u._id });
  res.status(201).json(u);
}));
r.patch('/users/:id', requireRole('studio', 'titolare'), asyncHandler(async (req, res) => {
  const allowed = ['nome', 'cognome', 'dispositivo', 'attivo'];
  const set = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => allowed.includes(k)));
  const u = await User.findOneAndUpdate({ _id: req.params.id, tenantId: req.tenantId }, { $set: set }, { new: true });
  if (!u) throw new AppError('Utente non trovato', 404);
  res.json(u);
}));

// ── Corse ──
function rideFilter(req) {
  const q = { tenantId: req.tenantId };
  if (req.user.ruolo === 'autista') q.driverId = req.user._id;
  return q;
}

r.get('/rides', asyncHandler(async (req, res) => {
  const q = rideFilter(req);
  if (req.query.stato) q.stato = req.query.stato;
  if (req.query.da || req.query.a) {
    q.inizio = {};
    if (req.query.da) q.inizio.$gte = new Date(`${req.query.da}T00:00:00`);
    if (req.query.a) q.inizio.$lte = new Date(`${req.query.a}T23:59:59`);
  }
  const rides = await Ride.find(q).sort({ inizio: -1 }).limit(Math.min(Number(req.query.limit) || 200, 1000))
    .populate('customerId', 'tipo denominazione nome cognome').populate('vehicleId', 'targa').populate('driverId', 'nome cognome');
  res.json(rides);
}));

r.get('/rides/:id', asyncHandler(async (req, res) => {
  const ride = await Ride.findOne({ ...rideFilter(req), _id: req.params.id }).populate('customerId vehicleId documento.fiscalDocumentId');
  if (!ride) throw new AppError('Corsa non trovata', 404);
  res.json(ride);
}));

r.post('/rides', validate(S.ride), asyncHandler(async (req, res) => {
  const data = { ...req.body, tenantId: req.tenantId };
  if (req.user.ruolo === 'autista') { data.driverId = req.user._id; data.stato = 'aperta'; }
  if (data.stato === 'prenotata' && data.driverId) data.stato = 'assegnata';
  if (data.stato === 'prenotata' && req.query.chiudi === 'true') throw new AppError('Una prenotazione non si chiude alla creazione', 422);
  if (!data.trasporto) delete data.trasporto;
  await assertOwned(req.tenantId, data);
  const ride = await Ride.create(data);
  // chiusura immediata se la corsa è registrata a fine servizio
  if (req.query.chiudi === 'true') {
    const out = await emission.closeRide(ride._id, { tenantId: req.tenantId, user: req.user });
    await audit(req, 'ride.create_and_close', { entita: 'ride', entitaId: ride._id });
    return res.status(201).json(out);
  }
  await audit(req, 'ride.create', { entita: 'ride', entitaId: ride._id });
  res.status(201).json({ ride });
}));

r.patch('/rides/:id', validate(S.ride.partial()), asyncHandler(async (req, res) => {
  const ride = await Ride.findOne({ ...rideFilter(req), _id: req.params.id });
  if (!ride) throw new AppError('Corsa non trovata', 404);
  if (!['prenotata', 'assegnata', 'aperta'].includes(ride.stato)) throw new AppError('Si modificano solo le corse non ancora chiuse', 409);
  if (req.user.ruolo === 'autista') delete req.body.driverId;
  // lo stato si cambia con le azioni dedicate (assegna, avvia, chiudi, annulla)
  delete req.body.stato;
  if (req.body.trasporto === null) { ride.trasporto = undefined; delete req.body.trasporto; }
  await assertOwned(req.tenantId, req.body);
  Object.assign(ride, req.body);
  await ride.save();
  res.json(ride);
}));

r.post('/rides/:id/close', asyncHandler(async (req, res) => {
  const ride = await Ride.findOne({ ...rideFilter(req), _id: req.params.id });
  if (!ride) throw new AppError('Corsa non trovata', 404);
  const out = await emission.closeRide(ride._id, { tenantId: req.tenantId, user: req.user, fine: req.body?.fine ? new Date(req.body.fine) : undefined });
  await audit(req, 'ride.close', { entita: 'ride', entitaId: ride._id, dettagli: { documento: out.document?._id } });
  res.json(out);
}));

r.post('/rides/:id/cancel', asyncHandler(async (req, res) => {
  const ride = await Ride.findOne({ ...rideFilter(req), _id: req.params.id });
  if (!ride) throw new AppError('Corsa non trovata', 404);
  if (!['prenotata', 'assegnata', 'aperta'].includes(ride.stato)) throw new AppError('Una corsa chiusa con documento emesso va stornata dal documento', 409);
  if (['proposto', 'accettato'].includes(ride.affidamento?.stato)) {
    const revocata = await network.revoca(req.tenantId, ride._id);
    ride.affidamento = revocata.affidamento;
  }
  ride.stato = 'annullata';
  await ride.save();
  await network.syncFromExternal(ride);
  await audit(req, 'ride.cancel', { entita: 'ride', entitaId: ride._id });
  res.json(ride);
}));

async function assertOwned(tenantId, data) {
  const checks = [[Customer, data.customerId], [Vehicle, data.vehicleId], [User, data.driverId]];
  for (const [M, id] of checks) {
    if (id && !(await M.exists({ _id: id, tenantId }))) throw new AppError(`${M.modelName} non appartiene al cliente`, 422);
  }
}

// ── Planning, scadenzario, fornitori, preventivi, statistiche ──
r.use(require('./operations'));

// ── Documenti fiscali ──
r.get('/documents', asyncHandler(async (req, res) => {
  const q = { tenantId: req.tenantId };
  if (req.user.ruolo === 'autista') q.driverId = req.user._id;
  for (const k of ['tipo', 'stato', 'canale']) if (req.query[k]) q[k] = req.query[k];
  if (req.query.da || req.query.a) {
    q.data = {};
    if (req.query.da) q.data.$gte = new Date(`${req.query.da}T00:00:00`);
    if (req.query.a) q.data.$lte = new Date(`${req.query.a}T23:59:59`);
  }
  res.json(await FiscalDocument.find(q).sort({ data: -1 }).limit(Math.min(Number(req.query.limit) || 200, 2000)).populate('customerId', 'denominazione nome cognome'));
}));

r.get('/documents/:id', asyncHandler(async (req, res) => {
  const doc = await FiscalDocument.findOne({ _id: req.params.id, tenantId: req.tenantId }).select('+payload').populate('customerId');
  if (!doc) throw new AppError('Documento non trovato', 404);
  res.json(doc);
}));

const docAction = (fn, action, roles = ['studio', 'titolare']) => [
  requireRole(...roles),
  asyncHandler(async (req, res) => {
    const out = await fn(req);
    await audit(req, `document.${action}`, { entita: 'document', entitaId: req.params.id });
    res.json(out);
  }),
];

r.post('/documents/:id/send', ...docAction((req) => emission.sendDocument(req.params.id, { fromRetry: true }), 'send'));
r.post('/documents/:id/refresh', ...docAction((req) => documents.refresh(req.tenantId, req.params.id), 'refresh', ['studio', 'titolare', 'autista']));
r.post('/documents/:id/void', ...docAction((req) => documents.voidReceipt(req.tenantId, req.params.id), 'void', ['studio', 'titolare', 'autista']));
r.post('/documents/:id/refund', ...docAction((req) => documents.refundReceipt(req.tenantId, req.params.id, req.body?.items), 'refund'));
r.post('/documents/:id/resend', ...docAction((req) => documents.resendInvoice(req.tenantId, req.params.id), 'resend'));
r.post('/documents/:id/archive', ...docAction((req) => documents.archiveRejectedInvoice(req.tenantId, req.params.id), 'archive'));
r.post('/documents/:id/preserve', ...docAction((req) => documents.preserveInvoice(req.tenantId, req.params.id), 'preserve'));
r.get('/documents/:id/pdf', asyncHandler(async (req, res) => {
  const { buffer, contentType } = await documents.invoicePdf(req.tenantId, req.params.id);
  res.type(contentType || 'application/pdf').send(buffer);
}));

// ── Fatture passive ──
r.get('/passive-invoices', requireRole('studio', 'titolare'), asyncHandler(async (req, res) => {
  res.json(await PassiveInvoice.find({ tenantId: req.tenantId }).sort({ data: -1 }).limit(500));
}));
r.patch('/passive-invoices/:id', requireRole('studio', 'titolare'), asyncHandler(async (req, res) => {
  const doc = await PassiveInvoice.findOneAndUpdate({ _id: req.params.id, tenantId: req.tenantId }, { categoriaSpesa: req.body?.categoriaSpesa }, { new: true, runValidators: true });
  if (!doc) throw new AppError('Fattura non trovata', 404);
  res.json(doc);
}));

// ── Export DATEV ──
r.post('/exports', requireRole('studio', 'titolare'), asyncHandler(async (req, res) => {
  const { da, a, formato } = req.body || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(da || '') || !/^\d{4}-\d{2}-\d{2}$/.test(a || '') || da > a) throw new AppError('Periodo non valido (da/a: YYYY-MM-DD)', 400);
  const run = await runExport({ tenantId: req.tenantId, da, a, formato, userId: req.user._id });
  res.status(201).json({ _id: run._id, periodo: run.periodo, files: run.files.map((f) => ({ nome: f.nome, righe: f.righe })) });
}));
r.get('/exports', requireRole('studio', 'titolare'), asyncHandler(async (req, res) => {
  res.json(await ExportRun.find({ tenantId: req.tenantId }).select('-files.contenuto').sort({ createdAt: -1 }).limit(100));
}));
r.get('/exports/:id/files/:nome', requireRole('studio', 'titolare'), asyncHandler(async (req, res) => {
  const run = await ExportRun.findOne({ _id: req.params.id, tenantId: req.tenantId });
  const f = run?.files.find((x) => x.nome === req.params.nome);
  if (!f) throw new AppError('File non trovato', 404);
  res.attachment(f.nome).type('text/csv; charset=utf-8').send(`﻿${f.contenuto}`);
}));

// ── Riepilogo per la dashboard ──
r.get('/summary', asyncHandler(async (req, res) => {
  const oggi = isoDateRome();
  const mese = oggi.slice(0, 7);
  const q = { tenantId: req.tenantId, stato: { $nin: ['annullato', 'errore', 'da_inviare', 'archiviato', 'scartato'] } };
  if (req.user.ruolo === 'autista') q.driverId = req.user._id;
  const docs = await FiscalDocument.find({ ...q, data: { $gte: new Date(`${mese}-01T00:00:00Z`) } }).lean();
  const sum = (arr) => Math.round(arr.reduce((s, d) => s + (d.stato === 'reso' ? -1 : 1) * (d.totale || 0), 0) * 100) / 100;
  const today = docs.filter((d) => isoDateRome(d.data) === oggi);
  res.json({
    oggi: { totale: sum(today), documenti: today.length },
    mese: { totale: sum(docs), fatture: docs.filter((d) => d.tipo === 'fattura').length, scontrini: docs.filter((d) => d.tipo === 'scontrino').length },
    corseAperte: await Ride.countDocuments({ ...rideFilter(req), stato: 'aperta' }),
    daAssegnare: await Ride.countDocuments({ tenantId: req.tenantId, stato: 'prenotata' }),
    documentiInErrore: await FiscalDocument.countDocuments({ tenantId: req.tenantId, stato: { $in: ['errore', 'scartato'] } }),
  });
}));

module.exports = r;
