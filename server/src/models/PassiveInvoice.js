/** Fattura passiva ricevuta dallo SdI tramite A-Cube (webhook supplier-invoice). */
const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const passiveInvoiceSchema = new mongoose.Schema({
  tenantId: tenantRef,
  acubeUuid: { type: String, unique: true, sparse: true },
  fornitore: { denominazione: String, partitaIva: String, codiceFiscale: String },
  tipoDocumento: String,
  numero: String,
  data: Date,
  totale: Number,
  riepilogo: [{ aliquota: Number, natura: String, imponibile: Number, imposta: Number, _id: false }],
  categoriaSpesa: { type: String, enum: ['carburante', 'manutenzione', 'pedaggi', 'assicurazione', 'leasing', 'telefono', 'altro'] },
  expenseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Expense' },
  payload: { type: mongoose.Schema.Types.Mixed, select: false },
  esportatoDatevAt: Date,
}, { timestamps: true });

module.exports = mongoose.models.PassiveInvoice || mongoose.model('PassiveInvoice', passiveInvoiceSchema);
