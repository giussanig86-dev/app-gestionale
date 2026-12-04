/** Coda errori con re-invio automatico (backoff) o manuale dalla console. */
const RetryJob = require('../models/RetryJob');
const { RETRYABLE, nextAttemptAt } = require('../fiscal/errorClassifier');

async function enqueue(doc, categoria, messaggio) {
  const retryable = RETRYABLE.has(categoria);
  const existing = await RetryJob.findOne({ documentId: doc._id, stato: { $in: ['in_attesa', 'bloccato'] } });
  const job = existing || new RetryJob({ tenantId: doc.tenantId, documentId: doc._id, tipo: 'emetti_documento', categoria });
  job.categoria = categoria;
  job.ultimoErrore = messaggio;
  if (existing) job.tentativi += 1;
  if (retryable && job.tentativi < job.maxTentativi) {
    job.stato = 'in_attesa';
    job.prossimoTentativo = nextAttemptAt(job.tentativi);
  } else {
    job.stato = 'bloccato';
  }
  await job.save();
  if (job.stato === 'bloccato' && retryable) {
    await require('./notifications').notify({
      livello: 'avviso', tenantId: doc.tenantId,
      titolo: 'Invio fiscale fallito dopo tutti i tentativi',
      messaggio: messaggio, link: '/studio/coda-errori', chiave: `retry-esaurito:${job._id}`,
    });
  }
  return job;
}

async function complete(documentId) {
  await RetryJob.updateMany({ documentId, stato: { $in: ['in_attesa', 'bloccato'] } }, { stato: 'completato' });
}

/** Esegue i job scaduti. */
async function processDue({ limit = 50, now = new Date() } = {}) {
  const { sendDocument } = require('./emission');
  const jobs = await RetryJob.find({ stato: 'in_attesa', prossimoTentativo: { $lte: now } }).sort({ prossimoTentativo: 1 }).limit(limit);
  const results = [];
  for (const job of jobs) {
    const doc = await sendDocument(job.documentId, { fromRetry: true });
    results.push({ jobId: job._id, stato: doc.stato });
  }
  return results;
}

/** Re-invio manuale dalla console (anche per i job bloccati). */
async function retryNow(jobId) {
  const { sendDocument } = require('./emission');
  const job = await RetryJob.findById(jobId);
  if (!job) throw new Error('Job non trovato');
  job.stato = 'in_attesa';
  job.prossimoTentativo = new Date();
  await job.save();
  return sendDocument(job.documentId, { fromRetry: true });
}

async function abandon(jobId) {
  return RetryJob.findByIdAndUpdate(jobId, { stato: 'abbandonato' }, { new: true });
}

/** Dopo l'aggiornamento delle credenziali AdE: sblocca tutti i job ade_auth. */
async function unblockCategory(categoria) {
  const r = await RetryJob.updateMany(
    { categoria, stato: { $in: ['bloccato', 'in_attesa'] } },
    { stato: 'in_attesa', prossimoTentativo: new Date(), tentativi: 0 },
  );
  return r.modifiedCount;
}

module.exports = { enqueue, complete, processDue, retryNow, abandon, unblockCategory };
