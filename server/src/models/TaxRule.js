/**
 * Tabella regole IVA modificabile dallo studio (§5: niente aliquote cablate nel codice).
 * Una regola con tenantId vale solo per quel cliente e prevale su quella generale.
 * '*' = qualsiasi valore.
 */
const mongoose = require('mongoose');

const taxRuleSchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', default: null, index: true },
  regimeFiscale: { type: String, enum: ['forfettario', 'semplificato', '*'], default: '*' },
  tipoAttivita: { type: String, enum: ['ncc', 'taxi', '*'], default: '*' },
  tipoServizio: { type: String, enum: ['urbano', 'extraurbano', '*'], default: '*' },
  voce: { type: String, enum: ['corsa', 'extra', 'pedaggio', 'bollo', '*'], default: '*' },
  aliquota: { type: Number, required: true, min: 0, max: 100 },
  natura: { type: String, default: null }, // obbligatoria se aliquota 0 (N1…N7)
  riferimentoNormativo: { type: String, maxlength: 100 },
  descrizione: String,
  validata: { type: Boolean, default: false },
  validataDa: String,
  validataIl: Date,
  attiva: { type: Boolean, default: true },
}, { timestamps: true });

taxRuleSchema.pre('validate', function (next) {
  if (this.aliquota === 0 && !this.natura) return next(new Error('Con aliquota 0 va indicata la natura (N1…N7)'));
  if (this.aliquota > 0 && this.natura) return next(new Error('La natura si indica solo con aliquota 0'));
  next();
});

module.exports = mongoose.models.TaxRule || mongoose.model('TaxRule', taxRuleSchema);
