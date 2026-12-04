/** Coda errori con re-invio (§3A, §7). */
const mongoose = require('mongoose');

const retryJobSchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true },
  tipo: { type: String, enum: ['emetti_documento', 'aggiorna_stato'], required: true },
  documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'FiscalDocument', required: true },
  categoria: { type: String, enum: ['ade_auth', 'validazione', 'rete', 'sdi_scarto', 'servizio_ade', 'sconosciuto'], required: true },
  stato: { type: String, enum: ['in_attesa', 'bloccato', 'completato', 'abbandonato'], default: 'in_attesa', index: true },
  tentativi: { type: Number, default: 0 },
  maxTentativi: { type: Number, default: 8 },
  prossimoTentativo: { type: Date, default: Date.now, index: true },
  ultimoErrore: String,
}, { timestamps: true });

retryJobSchema.index({ documentId: 1, stato: 1 });

module.exports = mongoose.models.RetryJob || mongoose.model('RetryJob', retryJobSchema);
