const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  destinatario: { type: String, enum: ['studio', 'tenant'], default: 'studio', index: true },
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true },
  livello: { type: String, enum: ['info', 'avviso', 'critico'], default: 'info' },
  titolo: { type: String, required: true },
  messaggio: String,
  link: String,
  chiave: { type: String, unique: true, sparse: true }, // deduplica
  letta: { type: Boolean, default: false },
}, { timestamps: true });

module.exports = mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
