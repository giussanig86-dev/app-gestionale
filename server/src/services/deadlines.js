/** Scadenzario di mezzi, autisti e azienda: avvisi al cliente NCC e rinnovo. */
const Deadline = require('../models/Deadline');
const Tenant = require('../models/Tenant');
const AppError = require('../utils/AppError');
const { sogliaRaggiunta, prossimaScadenza, ETICHETTE } = require('../operations/deadlines');
const { notify } = require('./notifications');

function titolo(d) {
  const chi = d.vehicleId?.targa || (d.userId && `${d.userId.nome || ''} ${d.userId.cognome || ''}`.trim()) || '';
  return `${ETICHETTE[d.tipo] || d.tipo}${chi ? ` · ${chi}` : ''}${d.descrizione ? ` (${d.descrizione})` : ''}`;
}

/** Job giornaliero: un avviso per soglia raggiunta, con email al titolare. */
async function checkAll(now = new Date()) {
  const list = await Deadline.find({ completata: false, scadenza: { $lte: new Date(now.getTime() + 120 * 86400000) } })
    .populate('vehicleId', 'targa').populate('userId', 'nome cognome');
  const tenants = new Map();
  let inviati = 0;
  for (const d of list) {
    const s = sogliaRaggiunta(d, now);
    if (!s) continue;
    if (!tenants.has(String(d.tenantId))) tenants.set(String(d.tenantId), await Tenant.findById(d.tenantId).lean());
    const t = tenants.get(String(d.tenantId));
    if (!t?.attivo) continue;
    const quando = s.giorni < 0 ? `scaduta da ${-s.giorni} giorni` : s.giorni === 0 ? 'scade oggi' : `scade tra ${s.giorni} giorni`;
    const n = await notify({
      destinatario: 'tenant', tenantId: d.tenantId, livello: s.livello,
      titolo: `${titolo(d)}: ${quando}`,
      messaggio: `Scadenza del ${new Date(d.scadenza).toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' })}.${d.note ? ` ${d.note}` : ''}`,
      link: '/app/scadenze', chiave: `scadenza:${d._id}:${s.soglia}`, emailTo: t.email,
    });
    if (n && n.createdAt && now - n.createdAt < 60000) inviati += 1;
  }
  return { controllate: list.length, inviati };
}

/** Rinnovo: segna completata e, se ricorrente, crea la scadenza successiva. */
async function complete(tenantId, id, { nuovaScadenza } = {}) {
  const d = await Deadline.findOne({ _id: id, tenantId });
  if (!d) throw new AppError('Scadenza non trovata', 404);
  d.completata = true;
  d.completataAt = new Date();
  await d.save();
  const next = nuovaScadenza ? new Date(nuovaScadenza) : prossimaScadenza(d.scadenza, d.ricorrenzaMesi);
  let successiva = null;
  if (next) {
    const o = d.toObject();
    delete o._id; delete o.createdAt; delete o.updatedAt; delete o.completataAt;
    successiva = await Deadline.create({ ...o, scadenza: next, completata: false });
  }
  return { completata: d, successiva };
}

module.exports = { checkAll, complete, titolo };
