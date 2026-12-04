const mongoose = require('mongoose');

const exportRunSchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true },
  formato: String,
  periodo: { da: String, a: String },
  files: [{ nome: String, righe: Number, contenuto: String, _id: false }],
  avviatoDa: { type: String, enum: ['utente', 'job'], default: 'utente' },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.models.ExportRun || mongoose.model('ExportRun', exportRunSchema);
