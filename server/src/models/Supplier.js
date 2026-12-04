/**
 * Fornitore / collega a cui affidare servizi in subappalto. Se è un cliente dello studio che accetta
 * affidamenti dalla rete (Tenant.rete.accettaAffidamenti), il servizio gli arriva direttamente
 * nel gestionale; altrimenti riceve un link.
 */
const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const supplierSchema = new mongoose.Schema({
  tenantId: tenantRef,
  denominazione: { type: String, required: true, trim: true, maxlength: 80 },
  partitaIva: { type: String, trim: true, match: /^\d{11}$/ },
  email: { type: String, trim: true, lowercase: true },
  telefono: { type: String, trim: true, maxlength: 20 },
  note: { type: String, trim: true, maxlength: 300 },
  tenantCollegatoId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant' },
  attivo: { type: Boolean, default: true },
}, { timestamps: true });

module.exports = mongoose.models.Supplier || mongoose.model('Supplier', supplierSchema);
