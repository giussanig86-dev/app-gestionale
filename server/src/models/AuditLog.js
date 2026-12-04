/** Audit delle operazioni degli utenti sul gestionale (chi ha fatto cosa). */
const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  azione: { type: String, required: true },
  entita: String,
  entitaId: String,
  dettagli: mongoose.Schema.Types.Mixed,
  ip: String,
}, { timestamps: { createdAt: true, updatedAt: false } });

module.exports = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);
