/** Committente / cliente finale dell'NCC: privato (scontrino) o B2B (fattura). */
const mongoose = require('mongoose');
const { addressSchema, tenantRef } = require('./_common');

const customerSchema = new mongoose.Schema({
  tenantId: tenantRef,
  tipo: { type: String, enum: ['privato', 'b2b'], required: true },
  categoria: { type: String, enum: ['agenzia', 'hotel', 'piattaforma', 'azienda', 'pa', 'privato', 'altro'], default: 'altro' },
  denominazione: { type: String, trim: true },
  nome: { type: String, trim: true },
  cognome: { type: String, trim: true },
  partitaIva: { type: String, trim: true },
  codiceFiscale: { type: String, trim: true, uppercase: true },
  nazione: { type: String, default: 'IT', uppercase: true },
  codiceDestinatario: { type: String, trim: true, uppercase: true },
  pec: { type: String, trim: true, lowercase: true },
  sede: addressSchema,
  email: { type: String, trim: true, lowercase: true },
  // auto: B2B → fattura, privato → default del tenant
  documento: { type: String, enum: ['auto', 'fattura', 'scontrino'], default: 'auto' },
  attivo: { type: Boolean, default: true },
}, { timestamps: true });

customerSchema.virtual('nomeVisualizzato').get(function () {
  return this.denominazione || [this.nome, this.cognome].filter(Boolean).join(' ');
});
customerSchema.set('toJSON', { virtuals: true });

module.exports = mongoose.models.Customer || mongoose.model('Customer', customerSchema);
