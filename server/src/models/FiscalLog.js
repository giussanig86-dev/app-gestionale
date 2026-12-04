/** Log invii e audit di ogni chiamata fiscale verso A-Cube e Openapi (payload già ripulito dai segreti). */
const mongoose = require('mongoose');

const fiscalLogSchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'FiscalDocument', index: true },
  operation: String,
  channel: { type: String, enum: ['general', 'mf1', 'mf2', 'openapi', 'webhook', 'interno'] },
  method: String,
  path: String,
  status: Number,
  ok: Boolean,
  request: mongoose.Schema.Types.Mixed,
  response: mongoose.Schema.Types.Mixed,
  durationMs: Number,
}, { timestamps: { createdAt: true, updatedAt: false } });

fiscalLogSchema.index({ createdAt: -1 });

module.exports = mongoose.models.FiscalLog || mongoose.model('FiscalLog', fiscalLogSchema);
