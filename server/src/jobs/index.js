/** Job pianificati (ora italiana). */
const cron = require('node-cron');
const Tenant = require('../models/Tenant');
const retryQueue = require('../services/retryQueue');
const appointee = require('../services/appointee');
const { runExport } = require('../services/datevExport');
const { reconcile } = require('../services/reconciliation');
const art24Monitor = require('../services/art24Monitor');
const openapiStore = require('../services/openapiStore');
const { notify } = require('../services/notifications');
const deadlines = require('../services/deadlines');
const quotes = require('../services/quotes');
const tracking = require('../services/tracking');
const { isoDateRome, addDays } = require('../utils/dates');

const TZ = { timezone: 'Europe/Rome' };

function safe(name, fn) {
  let running = false;
  return async () => {
    if (running) return;
    running = true;
    try { await fn(); } catch (e) { console.error(`Job ${name} fallito:`, e); } finally { running = false; }
  };
}

function startJobs() {
  // coda di re-invio
  cron.schedule('*/5 * * * *', safe('retry', () => retryQueue.processDue()), TZ);
  // scadenzario password incaricato
  cron.schedule('0 8 * * *', safe('incaricato', () => appointee.checkExpiry()), TZ);
  // export giornaliero del giorno precedente (il mensile si lancia dalla console)
  cron.schedule('30 2 * * *', safe('export', async () => {
    const ieri = isoDateRome(addDays(new Date(), -1));
    for (const t of await Tenant.find({ attivo: true, 'onboarding.stato': 'completato' })) {
      await runExport({ tenantId: t._id, da: ieri, a: ieri, avviatoDa: 'job' });
    }
  }), TZ);
  // riconciliazione corrispettivi del giorno precedente
  cron.schedule('0 4 * * *', safe('riconciliazione', async () => {
    const ieri = isoDateRome(addDays(new Date(), -1));
    for (const t of await Tenant.find({ attivo: true, 'onboarding.stato': 'completato' })) {
      const rows = await reconcile({ tenant: t, da: ieri, a: ieri }).catch((e) => [{ errore: e.message }]);
      const ko = rows.filter((r) => r.errore || !r.ok);
      if (ko.length) {
        await notify({
          livello: 'avviso', tenantId: t._id, titolo: `Differenze corrispettivi ${ieri}`,
          messaggio: ko.map((r) => r.errore || `${r.data}: gestionale ${r.gestionale} / fornitore ${r.acube}`).join('; '),
          link: `/studio/clienti/${t._id}`, chiave: `riconciliazione:${t._id}:${ieri}`,
        });
      }
    }
  }), TZ);
  // stato dei PEM art. 24
  cron.schedule('*/30 * * * *', safe('pem', () => art24Monitor.checkAll()), TZ);
  // Openapi: chiusura fiscale giornaliera degli store (obbligatoria almeno ogni 24 ore)
  cron.schedule('50 23 * * *', safe('openapi-chiusura', () => openapiStore.closeAll()), TZ);
  // Openapi: stato degli store, rinnovo annuale, wallet (sintomi) e chiusure mancate
  cron.schedule('20 * * * *', safe('openapi-monitor', () => openapiStore.checkAll()), TZ);
  // scadenzario mezzi e autisti (avvisi a 30/15/7/1/0 giorni e dopo la scadenza)
  cron.schedule('30 7 * * *', safe('scadenze', () => deadlines.checkAll()), TZ);
  // preventivi scaduti e cancellazione dei recapiti delle richieste online vecchie (GDPR)
  cron.schedule('15 3 * * *', safe('preventivi', () => quotes.housekeeping()), TZ);
  // stato di voli e treni dei servizi imminenti
  cron.schedule('*/10 * * * *', safe('tracking', () => tracking.refreshAll()), TZ);
}

module.exports = { startJobs };
