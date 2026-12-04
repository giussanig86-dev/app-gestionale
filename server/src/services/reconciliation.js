/**
 * Riconciliazione corrispettivi (§6): totali del gestionale vs fornitore.
 *  - A-Cube binario A: GET /receipts (le daily-receipt-reports sono solo file, senza totali);
 *  - A-Cube binario B: ricevute del PEM via MF1;
 *  - Openapi: GET /IT-e-receipts (paginazione skip/limit).
 */
const FiscalDocument = require('../models/FiscalDocument');
const CashRegister = require('../models/CashRegister');
const { toCents, fromCents } = require('../utils/money');
const { isoDateRome } = require('../utils/dates');

/** Funzione pura: confronta due mappe giorno → centesimi. */
function compareDaily(local, remote, { tolleranzaCent = 0 } = {}) {
  const days = [...new Set([...Object.keys(local), ...Object.keys(remote)])].sort();
  return days.map((d) => {
    const l = local[d] || 0;
    const r = remote[d] || 0;
    return { data: d, gestionale: fromCents(l), acube: fromCents(r), differenza: fromCents(l - r), ok: Math.abs(l - r) <= tolleranzaCent };
  });
}

function localTotals(docs) {
  const out = {};
  for (const d of docs) {
    if (d.tipo !== 'scontrino' || !d.acube?.uuid || ['annullato', 'errore'].includes(d.stato)) continue;
    const day = isoDateRome(d.data);
    out[day] = (out[day] || 0) + (d.stato === 'reso' ? -1 : 1) * toCents(d.totale);
  }
  return out;
}

function remoteTotals(receipts, dateField = 'document_date') {
  const out = {};
  for (const r of receipts) {
    if (['failed', 'voided', 'error'].includes(r.status)) continue;
    const day = String(r[dateField] || r.created_at || '').slice(0, 10);
    if (!day) continue;
    const sign = r.type === 'sale' ? 1 : r.type === 'return' ? -1 : 0;
    out[day] = (out[day] || 0) + sign * toCents(r.total_amount);
  }
  return out;
}

function nextDay(isoDay) {
  const d = new Date(`${isoDay}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function fetchAll(fn, query) {
  const all = [];
  for (let page = 1; page < 50; page += 1) {
    const items = await fn({ ...query, page, itemsPerPage: 100 });
    all.push(...items);
    if (items.length < 100) break;
  }
  return all;
}

async function reconcile({ tenant, da, a }) {
  const docs = await FiscalDocument.find({ tenantId: tenant._id, tipo: 'scontrino', data: { $gte: new Date(`${da}T00:00:00Z`), $lte: new Date(`${a}T23:59:59Z`) } }).lean();
  const local = localTotals(docs.filter((d) => { const x = isoDateRome(d.data); return x >= da && x <= a; }));
  let remote = {};
  const acube = require('../acube');
  if (tenant.fornitore === 'openapi') {
    // filtro per giorno (document_date) e paginazione skip/limit
    const api = require('../openapi').api();
    const list = [];
    for (let day = da; day <= a; day = nextDay(day)) {
      for (let skip = 0; skip < 5000; skip += 100) {
        const page = await api.listEReceipts({ fiscal_id: tenant.partitaIva, document_date: day, skip, limit: 100 }, { tenantId: tenant._id, operation: 'openapi.reconcile' }) || [];
        list.push(...page.map((r) => ({ ...r, document_date: day })));
        if (page.length < 100) break;
      }
    }
    remote = remoteTotals(list);
  } else if (tenant.corrispettiviMode === 'art24') {
    const regs = await CashRegister.find({ tenantId: tenant._id }).lean();
    const serials = [...new Set(regs.map((r) => r.pemSerial))];
    const { resolveForReceipt } = require('./cashRegisters');
    for (const serial of serials) {
      const { api } = await resolveForReceipt({ tenant });
      const list = await fetchAll((q) => api.listPemReceipts(serial, q, { tenantId: tenant._id, operation: 'mf1.reconcile' }), {});
      const part = remoteTotals(list, 'document_datetime');
      for (const [k, v] of Object.entries(part)) remote[k] = (remote[k] || 0) + v;
    }
  } else {
    const list = await fetchAll((q) => acube.general().listReceipts(q, { tenantId: tenant._id, operation: 'receipt.reconcile' }), {
      'business_registry_configuration.fiscal_id': tenant.partitaIva,
      'document_date[after]': da,
      'document_date[before]': a,
    });
    remote = remoteTotals(list);
  }
  return compareDaily(local, remote);
}

module.exports = { reconcile, compareDaily, localTotals, remoteTotals };
