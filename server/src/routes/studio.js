/** Console dello studio (§7): clienti, onboarding, incaricato, coda errori, regole IVA. */
const express = require('express');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const TaxRule = require('../models/TaxRule');
const RetryJob = require('../models/RetryJob');
const FiscalLog = require('../models/FiscalLog');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const CashRegister = require('../models/CashRegister');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const S = require('./schemas');
const { validate } = require('../middleware/validate');
const { requireAuth, requireRole } = require('../middleware/auth');
const { audit } = require('../services/audit');
const consoleStatus = require('../services/consoleStatus');
const onboarding = require('../services/onboarding');
const appointee = require('../services/appointee');
const retryQueue = require('../services/retryQueue');
const settings = require('../services/settings');
const cashRegisters = require('../services/cashRegisters');
const { reconcile } = require('../services/reconciliation');
const openapiStore = require('../services/openapiStore');
const { env } = require('../config/env');

const r = express.Router();
r.use(requireAuth, requireRole('studio'));

// ── Clienti ──
r.get('/tenants', asyncHandler(async (_req, res) => res.json(await consoleStatus.overview())));

r.post('/tenants', validate(S.tenant), asyncHandler(async (req, res) => {
  const t = await Tenant.create({ ...req.body, fornitore: req.body.fornitore || env.FORNITORE_DEFAULT, onboarding: { stato: 'bozza', steps: {} } });
  await audit(req, 'tenant.create', { tenantId: t._id, entita: 'tenant', entitaId: t._id });
  res.status(201).json(t);
}));

r.get('/tenants/:id', asyncHandler(async (req, res) => {
  const t = await Tenant.findById(req.params.id);
  if (!t) throw new AppError('Cliente non trovato', 404);
  const [utenti, casse] = await Promise.all([
    User.find({ tenantId: t._id }),
    CashRegister.find({ tenantId: t._id }),
  ]);
  res.json({ tenant: t, utenti, casse, steps: onboarding.requiredSteps(t), progress: onboarding.refreshState(t) });
}));

r.patch('/tenants/:id', validate(S.tenant.innerType().partial()), asyncHandler(async (req, res) => {
  const t = await Tenant.findById(req.params.id);
  if (!t) throw new AppError('Cliente non trovato', 404);
  const prevMode = t.corrispettiviMode;
  if (req.body.corrispettiviMode === 'art24' && prevMode !== 'art24') {
    // Il cambio di binario è il solo flag, ma il binario B deve essere pronto
    const ready = ['merchant', 'ateco', 'pem', 'pemAttivato', 'pemConfigurato'].every((s) => t.onboarding?.steps?.[s]?.done);
    const casse = await CashRegister.countDocuments({ tenantId: t._id, attiva: true });
    if (!ready || !casse) throw new AppError('Prima di passare all\'art. 24 completa merchant, ATECO, PEM e almeno una cassa', 409);
    if (env.ACUBE_ENV === 'production' && process.env.ART24_PRODUCTION_ENABLED !== 'true') {
      throw new AppError('Binario art. 24 non ancora abilitato in produzione (accreditamento da aprile 2027)', 409);
    }
  }
  if (req.body.fornitore === 'openapi' && t.fornitore !== 'openapi' && t.onboarding?.stato === 'completato') {
    // cliente già operativo su A-Cube: il passaggio richiede lo store Openapi pronto
    if (!t.onboarding?.steps?.storeOnline?.done) throw new AppError('Prima di passare a Openapi completa configurazione e store Openapi (step openapiConfig e storeOnline)', 409);
  }
  Object.assign(t, req.body);
  onboarding.refreshState(t);
  await t.save();
  await audit(req, 'tenant.update', { tenantId: t._id, entita: 'tenant', entitaId: t._id, dettagli: req.body });
  res.json(t);
}));

r.post('/tenants/:id/onboarding/:step', asyncHandler(async (req, res) => {
  const out = await onboarding.runStep(req.params.id, req.params.step, req.body || {});
  await audit(req, `onboarding.${req.params.step}`, { tenantId: out.tenant._id, entita: 'tenant', entitaId: out.tenant._id });
  res.json(out);
}));

r.post('/tenants/:id/users', validate(S.user), asyncHandler(async (req, res) => {
  const { password, ...data } = req.body;
  const u = new User({ ...data, tenantId: req.params.id });
  await u.setPassword(password);
  await u.save();
  await audit(req, 'user.create', { tenantId: req.params.id, entita: 'user', entitaId: u._id });
  res.status(201).json(u);
}));

r.post('/tenants/:id/cash-registers', asyncHandler(async (req, res) => {
  const cr = await cashRegisters.createForDriver({ tenantId: req.params.id, userId: req.body?.userId, nome: req.body?.nome });
  await audit(req, 'cash-register.create', { tenantId: req.params.id, entita: 'cash-register', entitaId: cr._id });
  res.status(201).json({
    _id: cr._id, nome: cr.nome, fornitore: cr.fornitore, pemSerial: cr.pemSerial, acubeUuid: cr.acubeUuid,
    openapiCrId: cr.openapiCrId, openapiCashierId: cr.openapiCashierId,
  });
}));

r.post('/tenants/:id/close-journal', asyncHandler(async (req, res) => {
  const out = await cashRegisters.closeJournal(req.params.id);
  await audit(req, 'cassa.chiusura', { tenantId: req.params.id, entita: 'tenant', entitaId: req.params.id });
  res.json(out || { ok: true });
}));

r.get('/tenants/:id/reconciliation', asyncHandler(async (req, res) => {
  const t = await Tenant.findById(req.params.id);
  if (!t) throw new AppError('Cliente non trovato', 404);
  const { da, a } = req.query;
  if (!da || !a) throw new AppError('Indicare da e a (YYYY-MM-DD)', 400);
  res.json(await reconcile({ tenant: t, da, a }));
}));

// ── Openapi: store, rinnovo, wallet ──
async function openapiTenant(id) {
  const t = await Tenant.findById(id);
  if (!t) throw new AppError('Cliente non trovato', 404);
  if (t.fornitore !== 'openapi') throw new AppError('Il cliente non usa Openapi', 409);
  return t;
}
r.post('/tenants/:id/openapi/sync', asyncHandler(async (req, res) => {
  const t = await openapiTenant(req.params.id);
  await openapiStore.syncTenant(t);
  res.json(t.openapi);
}));
r.post('/tenants/:id/openapi/renew', validate(S.openapiRenew), asyncHandler(async (req, res) => {
  const t = await openapiTenant(req.params.id);
  await openapiStore.renewStore(t, req.body);
  await audit(req, 'openapi.store.renew', { tenantId: t._id, entita: 'tenant', entitaId: t._id, dettagli: req.body });
  res.json(t.openapi);
}));
r.post('/tenants/:id/openapi/supplier-invoice', asyncHandler(async (req, res) => {
  const t = await openapiTenant(req.params.id);
  await openapiStore.enableSupplierInvoice(t);
  await audit(req, 'openapi.supplier-invoice.enable', { tenantId: t._id, entita: 'tenant', entitaId: t._id });
  res.json(t.openapi);
}));
r.post('/tenants/:id/openapi/offline', validate(S.openapiOffline), asyncHandler(async (req, res) => {
  const t = await openapiTenant(req.params.id);
  const out = await openapiStore.storeCommunication(t, 'offline-communication', req.body);
  await audit(req, 'openapi.store.offline', { tenantId: t._id, entita: 'tenant', entitaId: t._id, dettagli: req.body });
  res.json(out);
}));
r.post('/tenants/:id/openapi/inactivity', validate(S.openapiInactivity), asyncHandler(async (req, res) => {
  const t = await openapiTenant(req.params.id);
  const out = await openapiStore.storeCommunication(t, 'inactivity-communication', req.body);
  await audit(req, 'openapi.store.inactivity', { tenantId: t._id, entita: 'tenant', entitaId: t._id, dettagli: req.body });
  res.json(out);
}));

// ── Incaricato AdE ──
r.get('/appointee', asyncHandler(async (_req, res) => {
  const a = await appointee.getActive();
  const s = await settings.getSettings(['incaricato.soglieAvviso']);
  res.json(a ? { ...a.toObject(), scadenza: appointee.computeExpiry(a, { soglie: s['incaricato.soglieAvviso'] }) } : null);
}));
r.post('/appointee', validate(S.appointee), asyncHandler(async (req, res) => {
  const a = await appointee.create(req.body);
  await audit(req, 'appointee.create', { entita: 'appointee', entitaId: a._id });
  res.status(201).json(a);
}));
/** Password e PIN: inoltrati ad A-Cube, mai salvati né loggati. */
r.put('/appointee/credentials', validate(S.credentials), asyncHandler(async (req, res) => {
  const out = await appointee.updateCredentials(req.body);
  await audit(req, 'appointee.credentials', { entita: 'appointee', entitaId: out.appointee._id, dettagli: { jobSbloccati: out.jobSbloccati } });
  res.json({ appointee: out.appointee, jobSbloccati: out.jobSbloccati });
}));

// ── Coda errori ──
r.get('/retry-jobs', asyncHandler(async (req, res) => {
  const q = { stato: { $in: (req.query.stato || 'in_attesa,bloccato').split(',') } };
  if (req.query.tenantId) q.tenantId = req.query.tenantId;
  res.json(await RetryJob.find(q).sort({ updatedAt: -1 }).limit(500)
    .populate('tenantId', 'denominazione nome cognome partitaIva')
    .populate('documentId', 'tipo canale numero data totale stato errore'));
}));
r.post('/retry-jobs/:id/retry', asyncHandler(async (req, res) => {
  const doc = await retryQueue.retryNow(req.params.id);
  await audit(req, 'retry.manual', { entita: 'retry-job', entitaId: req.params.id });
  res.json(doc);
}));
r.post('/retry-jobs/:id/abandon', asyncHandler(async (req, res) => {
  const job = await retryQueue.abandon(req.params.id);
  await audit(req, 'retry.abandon', { entita: 'retry-job', entitaId: req.params.id });
  res.json(job);
}));

// ── Regole IVA ──
r.get('/tax-rules', asyncHandler(async (_req, res) => res.json(await TaxRule.find().sort({ tenantId: 1, regimeFiscale: 1, tipoServizio: 1, voce: 1 }))));
r.post('/tax-rules', validate(S.taxRule), asyncHandler(async (req, res) => {
  const rule = await TaxRule.create(req.body);
  await audit(req, 'taxrule.create', { entita: 'taxrule', entitaId: rule._id, dettagli: req.body });
  res.status(201).json(rule);
}));
r.patch('/tax-rules/:id', validate(S.taxRule.partial()), asyncHandler(async (req, res) => {
  const rule = await TaxRule.findById(req.params.id);
  if (!rule) throw new AppError('Regola non trovata', 404);
  Object.assign(rule, req.body, { validata: false, validataDa: undefined, validataIl: undefined });
  await rule.save();
  await audit(req, 'taxrule.update', { entita: 'taxrule', entitaId: rule._id, dettagli: req.body });
  res.json(rule);
}));
r.post('/tax-rules/:id/validate', asyncHandler(async (req, res) => {
  const rule = await TaxRule.findByIdAndUpdate(req.params.id, { validata: true, validataDa: req.user.email, validataIl: new Date() }, { new: true });
  await audit(req, 'taxrule.validate', { entita: 'taxrule', entitaId: req.params.id });
  res.json(rule);
}));
r.delete('/tax-rules/:id', asyncHandler(async (req, res) => {
  const rule = await TaxRule.findByIdAndUpdate(req.params.id, { attiva: false }, { new: true });
  await audit(req, 'taxrule.disable', { entita: 'taxrule', entitaId: req.params.id });
  res.json(rule);
}));

// ── Impostazioni ──
r.get('/settings', asyncHandler(async (_req, res) => res.json(await settings.listSettings())));
r.put('/settings/:key', asyncHandler(async (req, res) => {
  const s = await settings.setSetting(req.params.key, req.body?.value);
  await audit(req, 'setting.update', { entita: 'setting', entitaId: req.params.key, dettagli: req.body });
  res.json(s);
}));

// ── Notifiche, log invii, audit ──
r.get('/notifications', asyncHandler(async (req, res) => {
  const q = { destinatario: 'studio' };
  if (req.query.nonLette === 'true') q.letta = false;
  res.json(await Notification.find(q).sort({ createdAt: -1 }).limit(200).populate('tenantId', 'denominazione nome cognome'));
}));
r.post('/notifications/:id/read', asyncHandler(async (req, res) => {
  res.json(await Notification.findByIdAndUpdate(req.params.id, { letta: true }, { new: true }));
}));
r.get('/fiscal-logs', asyncHandler(async (req, res) => {
  const q = {};
  if (req.query.tenantId) q.tenantId = req.query.tenantId;
  if (req.query.documentId) q.documentId = req.query.documentId;
  if (req.query.ok) q.ok = req.query.ok === 'true';
  res.json(await FiscalLog.find(q).sort({ createdAt: -1 }).limit(Math.min(Number(req.query.limit) || 100, 1000)));
}));
r.get('/audit', asyncHandler(async (req, res) => {
  const q = req.query.tenantId ? { tenantId: req.query.tenantId } : {};
  res.json(await AuditLog.find(q).sort({ createdAt: -1 }).limit(500).populate('userId', 'email'));
}));

module.exports = r;
