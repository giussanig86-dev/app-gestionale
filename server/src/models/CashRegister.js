/**
 * Cassa di un autista.
 *  - A-Cube binario B: cassa MF1 con certificato mTLS cifrato;
 *  - Openapi: registratore di cassa (cr_id) dello store del cliente + cassiere.
 */
const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const cashRegisterSchema = new mongoose.Schema({
  tenantId: tenantRef,
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  nome: { type: String, required: true },
  fornitore: { type: String, enum: ['acube', 'openapi'], default: 'acube' },
  pemSerial: { type: String, required: function () { return this.fornitore !== 'openapi'; } },
  openapiStoreId: String,
  openapiCrId: { type: String, index: true },
  openapiCashierId: String,
  openapiStatus: String, // PENDING | ONLINE | ERROR
  acubeUuid: { type: String, unique: true, sparse: true },
  certificatePemEnc: { type: String, select: false },
  privateKeyEnc: { type: String, select: false },
  pkcs12Enc: { type: String, select: false },
  cashierUuid: String,
  cashierEmail: String,
  cashierPasswordEnc: { type: String, select: false },
  attiva: { type: Boolean, default: true },
}, { timestamps: true });

module.exports = mongoose.models.CashRegister || mongoose.model('CashRegister', cashRegisterSchema);
