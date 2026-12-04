/**
 * Openapi: configurazione IT del cliente, store (PEM), casse, chiusura giornaliera,
 * rinnovo annuale dello store e controllo del wallet.
 *
 * Il wallet Openapi non ha un endpoint di saldo: lo si controlla dai sintomi che la
 * configurazione espone (store disattivato "unpaid", paid_until vicino, avviso di rinnovo,
 * supplier_invoice tornato a false per credito esaurito).
 */
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const CashRegister = require('../models/CashRegister');
const AppError = require('../utils/AppError');
const { env } = require('../config/env');
const { isoDateRome } = require('../utils/dates');
const { notify } = require('./notifications');

const openapi = () => require('../openapi');

const CALLBACK_EVENTS = ['customer-invoice', 'supplier-invoice'];
const DAY = 86400000;

function callbackConfigs() {
  return CALLBACK_EVENTS.map((event) => ({
    event,
    callback: {
      method: 'JSON',
      url: `${env.PUBLIC_BASE_URL}/api/webhooks/openapi/${event}`,
      retry: 3,
      headers: env.OPENAPI_WEBHOOK_TOKEN ? { Authorization: `Bearer ${env.OPENAPI_WEBHOOK_TOKEN}` } : {},
    },
  }));
}

function merchantAddress(sede = {}) {
  return {
    street_address: String(sede.via || '').slice(0, 60),
    street_number: String(sede.civico || 'SNC').slice(0, 10),
    zip_code: sede.cap,
    city: sede.comune,
    province: String(sede.provincia || '').toUpperCase(),
  };
}

function storeLabel(tenant) {
  return String(tenant.ragioneSociale || tenant.denominazione || [tenant.nome, tenant.cognome].filter(Boolean).join(' ') || 'Sede').slice(0, 50);
}

/** Corpo di POST /IT-configurations (schema IT-configuration). Funzione pura. */
function buildConfiguration(tenant) {
  const address = merchantAddress(tenant.sede);
  return {
    fiscal_id: tenant.partitaIva,
    name: storeLabel(tenant),
    email: tenant.email,
    customer_invoice: true,
    supplier_invoice: true,
    e_receipts: true,
    merchant_address: address,
    stores: [{ label: storeLabel(tenant), address, cash_registers: [{ label: 'Cassa 1' }] }],
    api_configurations: callbackConfigs(),
  };
}

function findStore(cfg, storeId) {
  const stores = cfg?.stores || [];
  return (storeId && stores.find((s) => s.store_id === storeId)) || stores.find((s) => s.active !== false && s.status !== 'DISCARDED') || stores[0];
}

const parseDate = (s) => (s ? new Date(String(s).includes('T') ? s : String(s).replace(' ', 'T')) : undefined);

/** Imposta campi openapi.* sia su un documento Mongoose sia su un oggetto semplice. */
function setOpenapi(tenant, patch) {
  if (typeof tenant.set === 'function') {
    for (const [k, v] of Object.entries(patch)) tenant.set(`openapi.${k}`, v);
  } else {
    tenant.openapi = { ...(tenant.openapi || {}), ...patch };
  }
}

/** Copia sul tenant lo stato di configurazione e store (muta solo tenant). */
function applyConfiguration(tenant, cfg) {
  const store = findStore(cfg, tenant.openapi?.storeId);
  setOpenapi(tenant, {
    customerInvoice: cfg.customer_invoice,
    supplierInvoice: cfg.supplier_invoice,
    ...(cfg.e_receipts !== undefined ? { eReceipts: cfg.e_receipts } : {}),
    ...(store ? {
      storeId: store.store_id,
      storeLabel: store.label,
      pemSerial: store.pem_serial || undefined,
      storeStatus: store.status,
      operationalStatus: store.operational_status || undefined,
      storeActive: store.active,
      paidUntil: parseDate(store.paid_until),
      deactivatedReason: store.deactivated_reason || undefined,
      renewalNoticeSentAt: parseDate(store.renewal_notice_sent_at),
    } : {}),
    lastCheckAt: new Date(),
  });
  return store;
}

/**
 * Avvisi per lo studio a partire dalla configurazione Openapi. Funzione pura.
 * @returns {Array<{livello, chiave, titolo, messaggio}>}
 */
function storeAlerts(tenant, cfg, { now = new Date(), giorniPreavviso = 45, oreChiusura = 26, attendePassive = true } = {}) {
  const out = [];
  const id = String(tenant._id);
  const day = isoDateRome(now);
  const store = findStore(cfg, tenant.openapi?.storeId);
  if (!store) {
    return [{ livello: 'critico', chiave: `openapi-store-mancante:${id}:${day}`, titolo: 'Store Openapi assente', messaggio: 'La configurazione Openapi non ha store: gli scontrini non possono essere emessi.' }];
  }
  const sid = store.store_id;
  if (store.deactivated_reason === 'unpaid' || store.active === false) {
    out.push({
      livello: 'critico', chiave: `openapi-store-disattivo:${sid}:${store.deactivated_at || day}`,
      titolo: 'Store Openapi disattivato',
      messaggio: store.deactivated_reason === 'unpaid'
        ? 'Rinnovo annuale non pagato: ricaricare il wallet Openapi e riattivare lo store dalla console (Rinnova store).'
        : `Store non attivo (${store.deactivated_reason || 'motivo non indicato'}).`,
    });
  } else if (store.paid_until) {
    const giorni = Math.floor((parseDate(store.paid_until) - now) / DAY);
    if (giorni <= giorniPreavviso) {
      const urgente = giorni <= 7;
      out.push({
        livello: urgente ? 'critico' : 'avviso',
        chiave: `openapi-rinnovo:${sid}:${store.paid_until}:${urgente ? 'urgente' : 'preavviso'}`,
        titolo: `Rinnovo store Openapi tra ${Math.max(giorni, 0)} giorni`,
        messaggio: `Lo store è pagato fino al ${store.paid_until}. Verificare che il wallet Openapi abbia credito per il rinnovo${store.renewal_notice_sent_at ? ' (Openapi ha già inviato l\'avviso di rinnovo)' : ''}.`,
      });
    }
  }
  if (['OFFLINE', 'ERROR', 'DISCARDED'].includes(store.status)) {
    out.push({
      livello: 'critico', chiave: `openapi-store-stato:${sid}:${store.status}:${day}`,
      titolo: `Store Openapi ${store.status}`,
      messaggio: store.status === 'OFFLINE'
        ? 'Il PEM non trasmette. Se il guasto dura, inviare la comunicazione di fuori servizio e poi l\'emergency report.'
        : 'Il PEM è in errore o dismesso: contattare Openapi.',
    });
  }
  for (const cr of store.cash_registers || []) {
    if (cr.status === 'ERROR') {
      out.push({ livello: 'avviso', chiave: `openapi-cassa-errore:${cr.cr_id}:${day}`, titolo: `Cassa Openapi "${cr.label}" in errore`, messaggio: 'Il registratore di cassa risulta in errore presso Openapi.' });
    }
  }
  if (attendePassive && cfg.supplier_invoice === false) {
    out.push({
      livello: 'critico', chiave: `openapi-passive-off:${id}:${day}`,
      titolo: 'Ricezione fatture passive disattivata',
      messaggio: 'Openapi ha disattivato supplier_invoice, di solito per credito del wallet esaurito. Ricaricare il wallet e poi riattivare la ricezione dalla console.',
    });
  }
  const last = tenant.openapi?.lastCloseAt ? new Date(tenant.openapi.lastCloseAt) : null;
  if (store.status === 'ONLINE' && last && now - last > oreChiusura * 3600000) {
    out.push({
      livello: 'critico', chiave: `openapi-chiusura:${sid}:${day}`,
      titolo: 'Chiusura giornaliera Openapi non eseguita',
      messaggio: `Ultima chiusura: ${last.toISOString()}. Oltre 24 ore senza chiusura i nuovi scontrini vengono rifiutati: eseguire la chiusura dalla console.`,
    });
  }
  return out;
}

/** Legge la configurazione, aggiorna il tenant e notifica gli avvisi. */
async function syncTenant(tenant, { alerts = true } = {}) {
  const cfg = await openapi().api().getConfiguration(tenant.partitaIva, { tenantId: tenant._id, operation: 'openapi.configuration.get' });
  applyConfiguration(tenant, cfg);
  await syncCashRegisters(tenant, cfg);
  if (alerts) {
    const attendePassive = Boolean(tenant.onboarding?.steps?.codiceDestinatario?.done);
    for (const a of storeAlerts(tenant, cfg, { attendePassive })) {
      await notify({ ...a, tenantId: tenant._id, link: `/studio/clienti/${tenant._id}` });
    }
  }
  await tenant.save();
  return cfg;
}

async function syncCashRegisters(tenant, cfg) {
  const store = findStore(cfg, tenant.openapi?.storeId);
  for (const cr of store?.cash_registers || []) {
    await CashRegister.updateOne({ tenantId: tenant._id, openapiCrId: cr.cr_id }, { openapiStatus: cr.status });
  }
}

async function checkAll() {
  const tenants = await Tenant.find({ attivo: true, fornitore: 'openapi', 'openapi.configuredAt': { $ne: null } });
  for (const t of tenants) {
    try {
      await syncTenant(t);
    } catch (e) {
      await notify({
        livello: 'avviso', tenantId: t._id, titolo: 'Controllo Openapi non riuscito', messaggio: e.message,
        chiave: `openapi-check:${t._id}:${isoDateRome()}`, link: `/studio/clienti/${t._id}`,
      });
    }
  }
}

/** Chiusura fiscale giornaliera dello store (obbligatoria almeno ogni 24 ore mentre è ONLINE). */
async function closeStore(tenant) {
  if (!tenant.openapi?.storeId) throw new AppError('Store Openapi non configurato', 409);
  try {
    const r = await openapi().api().storeAction(tenant.openapi.storeId, 'close', {}, { tenantId: tenant._id, operation: 'openapi.store.close' });
    setOpenapi(tenant, { lastCloseAt: new Date(), lastCloseError: undefined });
    await tenant.save();
    return { ok: true, eventId: r?.event_id };
  } catch (e) {
    setOpenapi(tenant, { lastCloseError: String(e.message).slice(0, 500) });
    await tenant.save();
    await notify({
      livello: 'critico', tenantId: tenant._id, titolo: 'Chiusura giornaliera Openapi fallita',
      messaggio: `${e.message}. Ritentare dalla console: dopo 24 ore senza chiusura gli scontrini vengono rifiutati.`,
      chiave: `openapi-close-ko:${tenant._id}:${isoDateRome()}`, link: `/studio/clienti/${tenant._id}`,
    });
    throw e;
  }
}

async function closeAll() {
  const tenants = await Tenant.find({ attivo: true, fornitore: 'openapi', 'openapi.storeId': { $ne: null }, 'openapi.storeStatus': 'ONLINE' });
  const out = [];
  for (const t of tenants) {
    try { out.push({ tenantId: t._id, ...(await closeStore(t)) }); } catch (e) { out.push({ tenantId: t._id, ok: false, errore: e.message }); }
  }
  return out;
}

/** Riattivazione o pagamento anticipato dello store (9 €/anno dal wallet). */
async function renewStore(tenant, { years = 1 } = {}) {
  if (!tenant.openapi?.storeId) throw new AppError('Store Openapi non configurato', 409);
  const { CODES } = openapi();
  try {
    await openapi().api().renewStore(tenant.openapi.storeId, { active: true, years: Number(years) }, { tenantId: tenant._id, operation: 'openapi.store.renew' });
  } catch (e) {
    if (e.code === CODES.INSUFFICIENT_CREDIT || e.status === 402) throw new AppError('Credito del wallet Openapi insufficiente: ricaricare e riprovare', 402);
    if (e.code === CODES.STORE_DISMISSED) throw new AppError('Store dismesso: non può essere riattivato', 409);
    if (e.code === CODES.BAD_YEARS) throw new AppError('Numero di anni non valido (1-10)', 422);
    throw e;
  }
  return syncTenant(tenant, { alerts: false });
}

/** Dopo la ricarica del wallet: riattiva la ricezione delle fatture passive. */
async function enableSupplierInvoice(tenant) {
  await openapi().api().patchConfiguration(tenant.partitaIva, { supplier_invoice: true }, { tenantId: tenant._id, operation: 'openapi.configuration.supplier-invoice' });
  return syncTenant(tenant, { alerts: false });
}

const COMMUNICATIONS = ['offline-communication', 'inactivity-communication', 'emergency-report'];

/** Comunicazioni di fuori servizio, inattività programmata ed emergency report. */
async function storeCommunication(tenant, action, body) {
  if (!COMMUNICATIONS.includes(action)) throw new AppError(`Azione non consentita: ${action}`, 400);
  if (!tenant.openapi?.storeId) throw new AppError('Store Openapi non configurato', 409);
  return openapi().api().storeAction(tenant.openapi.storeId, action, body, { tenantId: tenant._id, operation: `openapi.store.${action}` });
}

/** Registratore di cassa + cassiere Openapi per un autista. */
async function createCashRegisterForDriver({ tenant, userId, nome }) {
  if (!tenant.openapi?.storeId) throw new AppError('Store Openapi non ancora creato', 409);
  const user = await User.findOne({ _id: userId, tenantId: tenant._id });
  if (!user) throw new AppError('Autista non trovato', 404);
  const api = openapi().api();
  const ctx = { tenantId: tenant._id, operation: 'openapi.cash-register.create' };
  const label = String(nome || `Cassa ${user.nome || user.email}`).slice(0, 45) + ` ${String(user._id).slice(-4)}`;
  let cfg = await api.patchStore(tenant.partitaIva, tenant.openapi.storeId, { cash_registers: [{ label }] }, ctx);
  let store = findStore(cfg, tenant.openapi.storeId);
  let cr = (store?.cash_registers || []).find((c) => c.label === label);
  if (!cr) {
    cfg = await api.getConfiguration(tenant.partitaIva, { ...ctx, operation: 'openapi.configuration.get' });
    store = findStore(cfg, tenant.openapi.storeId);
    cr = (store?.cash_registers || []).find((c) => c.label === label);
  }
  if (!cr?.cr_id) throw new AppError('Openapi non ha restituito il registratore di cassa creato', 502);
  const name = `${user.nome || ''} ${user.cognome || ''}`.trim() || user.email;
  const cashier = await api.createCashier({ email: user.email, name, fiscal_id: tenant.partitaIva }, { ...ctx, operation: 'openapi.cashier.create' });
  const doc = await CashRegister.create({
    tenantId: tenant._id,
    userId,
    nome: label,
    fornitore: 'openapi',
    pemSerial: store.pem_serial || undefined,
    openapiStoreId: store.store_id,
    openapiCrId: cr.cr_id,
    openapiCashierId: cashier?.id,
    openapiStatus: cr.status,
    cashierEmail: user.email,
  });
  user.cashRegisterId = doc._id;
  await user.save();
  return doc;
}

module.exports = {
  CALLBACK_EVENTS, callbackConfigs, merchantAddress, buildConfiguration, findStore, applyConfiguration, storeAlerts,
  setOpenapi, syncTenant, checkAll, closeStore, closeAll, renewStore, enableSupplierInvoice, storeCommunication, createCashRegisterForDriver,
  COMMUNICATIONS,
};
