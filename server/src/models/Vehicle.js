const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const vehicleSchema = new mongoose.Schema({
  tenantId: tenantRef,
  targa: { type: String, required: true, uppercase: true, trim: true },
  marcaModello: { type: String, trim: true },
  posti: Number,
  licenza: {
    tipo: { type: String, enum: ['ncc', 'taxi'], required: true },
    numero: { type: String, trim: true },
    comune: { type: String, trim: true },
    scadenza: Date,
  },
  attivo: { type: Boolean, default: true },
}, { timestamps: true });
vehicleSchema.index({ tenantId: 1, targa: 1 }, { unique: true });

module.exports = mongoose.models.Vehicle || mongoose.model('Vehicle', vehicleSchema);
