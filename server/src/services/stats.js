/** Statistiche del cliente NCC: corse chiuse per mese, autista, mezzo, committente e origine. */
const mongoose = require('mongoose');
const Ride = require('../models/Ride');

const totale = { $add: ['$tariffa', '$pedaggi', { $sum: '$extra.importo' }] };

async function stats(tenantId, { da, a }) {
  const match = { tenantId: new mongoose.Types.ObjectId(String(tenantId)), stato: 'chiusa', inizio: { $gte: new Date(`${da}T00:00:00Z`), $lte: new Date(`${a}T23:59:59Z`) } };
  const group = (key) => [
    { $match: match },
    { $group: { _id: key, corse: { $sum: 1 }, totale: { $sum: totale }, km: { $sum: { $ifNull: ['$km', 0] } } } },
    { $sort: { totale: -1 } },
  ];
  const [mesi, autisti, mezzi, committenti, origini, affidate] = await Promise.all([
    Ride.aggregate([...group({ $dateToString: { format: '%Y-%m', date: '$inizio', timezone: 'Europe/Rome' } })]).then((r) => r.sort((x, y) => String(x._id).localeCompare(String(y._id)))),
    Ride.aggregate([...group('$driverId'), { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } }]),
    Ride.aggregate([...group('$vehicleId'), { $lookup: { from: 'vehicles', localField: '_id', foreignField: '_id', as: 'v' } }]),
    Ride.aggregate([...group('$customerId'), { $lookup: { from: 'customers', localField: '_id', foreignField: '_id', as: 'c' } }, { $limit: 20 }]),
    Ride.aggregate(group('$origine.tipo')),
    Ride.aggregate([{ $match: { ...match, 'affidamento.stato': 'completato' } }, { $group: { _id: null, corse: { $sum: 1 }, compensi: { $sum: '$affidamento.compenso' }, incassi: { $sum: totale } } }]),
  ]);
  const r2 = (n) => Math.round((n || 0) * 100) / 100;
  const row = (x, label) => ({ chiave: label, corse: x.corse, totale: r2(x.totale), km: Math.round(x.km || 0) });
  const totali = mesi.reduce((s, m) => ({ corse: s.corse + m.corse, totale: r2(s.totale + m.totale), km: s.km + Math.round(m.km || 0) }), { corse: 0, totale: 0, km: 0 });
  return {
    totali: { ...totali, medio: totali.corse ? r2(totali.totale / totali.corse) : 0 },
    mesi: mesi.map((m) => row(m, m._id)),
    autisti: autisti.map((x) => row(x, x.u?.[0] ? `${x.u[0].nome || ''} ${x.u[0].cognome || ''}`.trim() : 'Non assegnato / fornitore')),
    mezzi: mezzi.map((x) => row(x, x.v?.[0]?.targa || 'Non indicato')),
    committenti: committenti.map((x) => row(x, x.c?.[0] ? (x.c[0].denominazione || `${x.c[0].nome || ''} ${x.c[0].cognome || ''}`.trim()) : 'Privati')),
    origini: origini.map((x) => row(x, x._id || 'manuale')),
    subappalto: affidate[0] ? { corse: affidate[0].corse, compensi: r2(affidate[0].compensi), incassi: r2(affidate[0].incassi), margine: r2(affidate[0].incassi - affidate[0].compensi) } : { corse: 0, compensi: 0, incassi: 0, margine: 0 },
  };
}

module.exports = { stats };
