/** Semaforo per cliente nella console dello studio (§7). */
const Tenant = require('../models/Tenant');
const RetryJob = require('../models/RetryJob');
const FiscalDocument = require('../models/FiscalDocument');
const { requiredSteps } = require('./onboarding');

/** Funzione pura. */
function computeStatus(tenant, { appointeeStato, jobs = {}, scartate = 0 } = {}) {
  const segnali = [];
  const steps = requiredSteps(tenant);
  const mancanti = steps.filter((s) => !tenant.onboarding?.steps?.[s]?.done);
  if (mancanti.length) segnali.push({ livello: 'giallo', codice: 'onboarding', testo: `Onboarding incompleto: ${mancanti.join(', ')}` });
  if (tenant.corrispettiviMode === 'web' && !tenant.onboarding?.steps?.assignIncaricato?.done) {
    segnali.push({ livello: 'giallo', codice: 'nomina', testo: 'Incaricato AdE non ancora collegato' });
  }
  if (tenant.corrispettiviMode === 'web' && ['errore_auth', 'scaduta'].includes(appointeeStato)) {
    segnali.push({ livello: 'rosso', codice: 'credenziali', testo: 'Credenziali AdE dell\'incaricato non valide o scadute' });
  }
  if (jobs.bloccato) segnali.push({ livello: 'rosso', codice: 'invii_bloccati', testo: `${jobs.bloccato} invii bloccati` });
  if (jobs.in_attesa) segnali.push({ livello: 'giallo', codice: 'invii_in_coda', testo: `${jobs.in_attesa} invii in coda di re-invio` });
  if (scartate) segnali.push({ livello: 'rosso', codice: 'scartate', testo: `${scartate} fatture scartate da gestire` });
  if (tenant.corrispettiviMode === 'art24' && ['offline', 'inattivo'].includes(tenant.acube?.pemStatus)) {
    segnali.push({ livello: 'rosso', codice: 'pem', testo: `PEM ${tenant.acube.pemStatus}` });
  }
  const livello = segnali.some((s) => s.livello === 'rosso') ? 'rosso' : segnali.length ? 'giallo' : 'verde';
  return { livello, segnali };
}

async function overview() {
  const [tenants, appointee, jobAgg, scartateAgg] = await Promise.all([
    Tenant.find({ attivo: true }).lean({ virtuals: true }),
    require('./appointee').getActive(),
    RetryJob.aggregate([{ $match: { stato: { $in: ['in_attesa', 'bloccato'] } } }, { $group: { _id: { t: '$tenantId', s: '$stato' }, n: { $sum: 1 } } }]),
    FiscalDocument.aggregate([{ $match: { stato: 'scartato' } }, { $group: { _id: '$tenantId', n: { $sum: 1 } } }]),
  ]);
  const jobs = {};
  for (const j of jobAgg) { const k = String(j._id.t); jobs[k] = jobs[k] || {}; jobs[k][j._id.s] = j.n; }
  const scartate = Object.fromEntries(scartateAgg.map((s) => [String(s._id), s.n]));
  return tenants.map((t) => ({
    _id: t._id,
    codiceCliente: t.codiceCliente,
    ragioneSociale: t.denominazione || [t.nome, t.cognome].filter(Boolean).join(' '),
    partitaIva: t.partitaIva,
    tipoAttivita: t.tipoAttivita,
    regimeFiscale: t.regimeFiscale,
    corrispettiviMode: t.corrispettiviMode,
    onboarding: t.onboarding?.stato,
    ...computeStatus(t, { appointeeStato: appointee?.stato, jobs: jobs[String(t._id)], scartate: scartate[String(t._id)] }),
  }));
}

module.exports = { computeStatus, overview };
