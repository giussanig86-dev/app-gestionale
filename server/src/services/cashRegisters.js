/**
 * Casse degli autisti.
 *  - A-Cube binario B: cassa MF1 per autista/dispositivo, certificato mTLS cifrato a riposo;
 *  - Openapi: registratore di cassa nello store del cliente + cassiere (nessun segreto da custodire).
 */
const crypto = require('crypto');
const CashRegister = require('../models/CashRegister');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { encrypt, decrypt } = require('../config/crypto');

const acube = () => require('../acube');

function randomPassword(len = 24) {
  // garantisce maiuscola, minuscola, cifra e simbolo
  const base = crypto.randomBytes(len).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, len - 4);
  return `${base}Aa1!`;
}

async function merchantCredentials(tenantId) {
  const t = await Tenant.findById(tenantId).select('+acube.merchantPasswordEnc');
  if (!t?.acube?.merchantEmail || !t.acube.merchantPasswordEnc) throw new AppError('Merchant MF2 non configurato per il cliente', 409);
  return { tenant: t, email: t.acube.merchantEmail, password: decrypt(t.acube.merchantPasswordEnc) };
}

/** Crea cassiere + cassa per un autista e salva il certificato cifrato. */
async function createForDriver({ tenantId, userId, nome }) {
  const t = await Tenant.findById(tenantId);
  if (!t) throw new AppError('Cliente non trovato', 404);
  if (t.fornitore === 'openapi') return require('./openapiStore').createCashRegisterForDriver({ tenant: t, userId, nome });
  const { tenant, email, password } = await merchantCredentials(tenantId);
  if (!tenant.acube.pemSerial) throw new AppError('PEM non ancora creato', 409);
  const user = await User.findOne({ _id: userId, tenantId });
  if (!user) throw new AppError('Autista non trovato', 404);

  const mf1 = acube().mf1({ email, password });
  const ctx = { tenantId, operation: 'mf1.cash-register.create' };
  const cashierPassword = randomPassword(32);
  const cashier = await mf1.createCashier({
    email: user.email, password: cashierPassword, name: `${user.nome || ''} ${user.cognome || ''}`.trim() || user.email, display_name: user.nome || null,
  }, { ...ctx, operation: 'mf1.cashier.create' });
  const reg = await mf1.createCashRegister({ pemSerialNumber: tenant.acube.pemSerial, name: nome || `Cassa ${user.nome || user.email}` }, ctx);
  const cert = reg.mtls_certificate;
  const cr = await CashRegister.create({
    tenantId,
    userId,
    nome: reg.name,
    pemSerial: reg.pem_serial_number,
    acubeUuid: reg.uuid,
    certificatePemEnc: encrypt(cert.pem.certificate),
    privateKeyEnc: encrypt(cert.pem.private_key),
    pkcs12Enc: encrypt(cert.pkcs12),
    cashierUuid: cashier.uuid,
    cashierEmail: user.email,
    cashierPasswordEnc: encrypt(cashierPassword),
  });
  user.cashRegisterId = cr._id;
  await user.save();
  return cr;
}

/** Resolver usato da Art24Provider: cassa dell'autista o, in mancanza, la prima attiva del tenant. */
async function resolveForReceipt(ctx) {
  const tenantId = ctx.tenant._id;
  let cr;
  const sel = '+certificatePemEnc +privateKeyEnc +cashierPasswordEnc';
  if (ctx.document?.acube?.cashRegisterId) cr = await CashRegister.findOne({ _id: ctx.document.acube.cashRegisterId, tenantId, attiva: true, fornitore: { $ne: 'openapi' } }).select(sel);
  if (!cr && ctx.driverId) {
    const u = await User.findById(ctx.driverId).lean();
    if (u?.cashRegisterId) cr = await CashRegister.findOne({ _id: u.cashRegisterId, tenantId, attiva: true, fornitore: { $ne: 'openapi' } }).select(sel);
  }
  if (!cr) cr = await CashRegister.findOne({ tenantId, attiva: true, fornitore: { $ne: 'openapi' } }).select(sel);
  if (!cr) throw new AppError('Nessuna cassa MF1 attiva per il cliente', 409);
  const api = acube().mf1Fiscal({
    email: cr.cashierEmail,
    password: decrypt(cr.cashierPasswordEnc),
    certificate: decrypt(cr.certificatePemEnc),
    privateKey: decrypt(cr.privateKeyEnc),
    cacheKey: String(cr._id),
  });
  return { api, cashRegister: cr };
}

/**
 * Openapi: store, registratore di cassa e cassiere per lo scontrino. Si usa la cassa del documento
 * (se già emesso), poi quella dell'autista; senza cassa dedicata Openapi usa quella predefinita dello store.
 */
async function resolveOpenapiTarget(ctx) {
  const tenantId = ctx.tenant._id;
  let cr;
  if (ctx.document?.acube?.cashRegisterId) cr = await CashRegister.findOne({ _id: ctx.document.acube.cashRegisterId, tenantId, fornitore: 'openapi', attiva: true });
  if (!cr && ctx.driverId) {
    const u = await User.findById(ctx.driverId).lean();
    if (u?.cashRegisterId) cr = await CashRegister.findOne({ _id: u.cashRegisterId, tenantId, fornitore: 'openapi', attiva: true });
  }
  const storeId = cr?.openapiStoreId || ctx.tenant.openapi?.storeId;
  if (!storeId) throw new AppError('Store Openapi non configurato per il cliente', 409);
  return {
    storeId,
    crId: cr?.openapiCrId,
    cashierId: cr?.openapiCashierId,
    cashRegister: cr || undefined,
    pemSerial: ctx.tenant.openapi?.pemSerial,
  };
}

async function closeJournal(tenantId) {
  const t = await Tenant.findById(tenantId);
  if (t?.fornitore === 'openapi') return require('./openapiStore').closeStore(t);
  const { tenant, email, password } = await merchantCredentials(tenantId);
  return acube().mf1({ email, password }).closeJournal(tenant.acube.pemSerial, { tenantId, operation: 'mf1.pem.close' });
}

module.exports = { createForDriver, resolveForReceipt, resolveOpenapiTarget, merchantCredentials, closeJournal, randomPassword };
