/** Turno di un autista, con il mezzo abbinato. */
const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const shiftSchema = new mongoose.Schema({
  tenantId: tenantRef,
  driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle' },
  inizio: { type: Date, required: true },
  fine: { type: Date, required: true },
  note: { type: String, trim: true, maxlength: 200 },
}, { timestamps: true });

shiftSchema.index({ tenantId: 1, inizio: 1 });
shiftSchema.pre('validate', function (next) {
  if (this.fine && this.inizio && this.fine <= this.inizio) return next(new Error('Il turno deve finire dopo l\'inizio'));
  next();
});

module.exports = mongoose.models.Shift || mongoose.model('Shift', shiftSchema);
