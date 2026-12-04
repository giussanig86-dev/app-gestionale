/** Cassa MF1 (binario B): una per autista/dispositivo, con certificato mTLS cifrato. */
const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const cashRegisterSchema = new mongoose.Schema({
  tenantId: tenantRef,
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  nome: { type: String, required: true },
  pemSerial: { type: String, required: true },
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
