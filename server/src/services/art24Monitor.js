/**
 * Monitoraggio PEM (binario B): periodi di inattività ed eventi dal lato MF2.
 * Un periodo di inattività aperto (senza fine) → PEM "inattivo"; in caso di
 * mancata trasmissione si usano gli emergency report MF2 (§9).
 */
const Tenant = require('../models/Tenant');
const { notify } = require('./notifications');

function pemStatusFrom({ inactivity = [] }) {
  const open = inactivity.find((p) => !p.ends_at && !p.end_date && !p.ended_at);
  return open ? 'inattivo' : 'online';
}

async function checkAll() {
  const acube = require('../acube');
  const tenants = await Tenant.find({ corrispettiviMode: 'art24', 'acube.pemSerial': { $exists: true, $ne: null } });
  for (const t of tenants) {
    try {
      const inactivity = await acube.mf2().listInactivityPeriods({ pem: t.acube.pemSerial, itemsPerPage: 10 }, { tenantId: t._id, operation: 'mf2.inactivity' });
      const stato = pemStatusFrom({ inactivity });
      if (stato !== 'online' && t.acube.pemStatus !== stato) {
        await notify({ livello: 'avviso', tenantId: t._id, titolo: `PEM ${t.acube.pemSerial} ${stato}`, messaggio: 'Verificare il dispositivo; se la cassa non trasmette usare gli emergency report MF2.', link: `/studio/clienti/${t._id}` });
      }
      t.acube.pemStatus = stato;
    } catch (e) {
      t.acube.pemStatus = 'offline';
    }
    t.acube.pemLastCheckAt = new Date();
    await t.save();
  }
}

module.exports = { checkAll, pemStatusFrom };
