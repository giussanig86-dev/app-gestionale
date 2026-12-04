const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const expenseSchema = new mongoose.Schema({
  tenantId: tenantRef,
  data: { type: Date, required: true, index: true },
  categoria: { type: String, enum: ['carburante', 'manutenzione', 'pedaggi', 'assicurazione', 'leasing', 'telefono', 'altro'], required: true },
  descrizione: { type: String, trim: true },
  fornitore: { type: String, trim: true },
  importo: { type: Number, required: true, min: 0 },
  iva: { type: Number, min: 0, default: 0 },
  documento: { type: String, enum: ['fattura', 'scontrino', 'ricevuta', 'nessuno'], default: 'scontrino' },
  vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle' },
  passiveInvoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'PassiveInvoice' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  esportatoDatevAt: Date,
}, { timestamps: true });

module.exports = mongoose.models.Expense || mongoose.model('Expense', expenseSchema);
