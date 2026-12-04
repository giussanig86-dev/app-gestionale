/** Export periodico verso DATEV Koinos (§6). */
const FiscalDocument = require('../models/FiscalDocument');
const PassiveInvoice = require('../models/PassiveInvoice');
const Expense = require('../models/Expense');
const Customer = require('../models/Customer');
const Vehicle = require('../models/Vehicle');
const Tenant = require('../models/Tenant');
const ExportRun = require('../models/ExportRun');
const { toCents, fromCents } = require('../utils/money');
const { isoDateRome } = require('../utils/dates');

const EXPORTERS = { 'generic-csv': require('./exporters/genericCsv') };

/** Intervallo [da, a] inclusivo in date locali → filtro su Date (UTC, con margine fuso). */
function range(da, a) {
  return { $gte: new Date(`${da}T00:00:00+02:00`), $lt: new Date(new Date(`${a}T00:00:00+01:00`).getTime() + 86400000) };
}
const inRange = (d, da, a) => { const x = isoDateRome(d); return x >= da && x <= a; };

/** Funzione pura: aggrega gli scontrini per giorno e aliquota/natura (esclusi annullati). */
function aggregateCorrispettivi(docs) {
  const map = new Map();
  for (const d of docs) {
    if (d.tipo !== 'scontrino' || ['annullato', 'errore', 'da_inviare'].includes(d.stato)) continue;
    const day = isoDateRome(d.data);
    for (const l of d.righe || []) {
      const k = `${day}|${l.aliquota}|${l.natura || ''}`;
      const g = map.get(k) || { data: day, aliquota: l.aliquota, natura: l.natura, canale: d.canale, lordoC: 0, imponibileC: 0, impostaC: 0, ids: new Set() };
      const sign = d.stato === 'reso' ? -1 : 1;
      g.lordoC += sign * toCents(l.lordo);
      g.imponibileC += sign * toCents(l.imponibile);
      g.impostaC += sign * toCents(l.imposta);
      g.ids.add(String(d._id));
      map.set(k, g);
    }
  }
  return [...map.values()].sort((x, y) => (x.data + x.aliquota).localeCompare(y.data + y.aliquota)).map((g) => ({
    data: g.data, aliquota: g.aliquota, natura: g.natura, canale: g.canale,
    lordo: fromCents(g.lordoC), imponibile: fromCents(g.imponibileC), imposta: fromCents(g.impostaC), documenti: g.ids.size,
  }));
}

function invoiceSummary(doc) {
  const map = new Map();
  for (const l of doc.righe || []) {
    const k = `${l.aliquota}|${l.natura || ''}`;
    const g = map.get(k) || { aliquota: l.aliquota, natura: l.natura, imponibileC: 0 };
    g.imponibileC += toCents(l.imponibile);
    map.set(k, g);
  }
  return [...map.values()].map((g) => ({ aliquota: g.aliquota, natura: g.natura, imponibile: fromCents(g.imponibileC), imposta: fromCents(Math.round(g.imponibileC * g.aliquota / 100)) }));
}

async function collect(tenantId, da, a) {
  const docs = (await FiscalDocument.find({ tenantId, data: range(da, a) }).lean()).filter((d) => inRange(d.data, da, a));
  const customers = new Map((await Customer.find({ tenantId }).lean()).map((c) => [String(c._id), c]));
  const vehicles = new Map((await Vehicle.find({ tenantId }).lean()).map((v) => [String(v._id), v]));
  const fattureAttive = docs
    .filter((d) => d.tipo === 'fattura' && !['da_inviare', 'errore', 'scartato', 'archiviato'].includes(d.stato))
    .map((d) => {
      const c = customers.get(String(d.customerId)) || {};
      return {
        numero: d.numero, data: isoDateRome(d.data), tipo: 'TD01', bollo: d.bollo, totale: d.totale, stato: d.stato, uuid: d.acube?.uuid,
        cliente: { nome: c.denominazione || [c.nome, c.cognome].filter(Boolean).join(' '), partitaIva: c.partitaIva, codiceFiscale: c.codiceFiscale },
        riepilogo: invoiceSummary(d),
      };
    });
  const fatturePassive = (await PassiveInvoice.find({ tenantId, data: range(da, a) }).lean()).filter((d) => inRange(d.data, da, a));
  const spese = (await Expense.find({ tenantId, data: range(da, a) }).lean()).filter((d) => inRange(d.data, da, a))
    .map((s) => ({ ...s, targa: vehicles.get(String(s.vehicleId))?.targa }));
  return { fattureAttive, fatturePassive, corrispettivi: aggregateCorrispettivi(docs), spese };
}

async function runExport({ tenantId, da, a, formato = 'generic-csv', userId, avviatoDa = 'utente' }) {
  const exporter = EXPORTERS[formato];
  if (!exporter) throw new Error(`Formato export sconosciuto: ${formato}`);
  const tenant = await Tenant.findById(tenantId).lean();
  const data = await collect(tenantId, da, a);
  const files = exporter.build({ tenant, ...data });
  return ExportRun.create({ tenantId, formato, periodo: { da, a }, files, avviatoDa, userId });
}

module.exports = { runExport, collect, aggregateCorrispettivi, EXPORTERS };
