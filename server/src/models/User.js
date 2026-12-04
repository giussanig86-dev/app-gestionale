const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  nome: { type: String, trim: true },
  cognome: { type: String, trim: true },
  // studio = amministratore piattaforma; titolare e autista appartengono a un tenant
  ruolo: { type: String, enum: ['studio', 'titolare', 'autista'], required: true },
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true },
  dispositivo: { type: String, trim: true },
  cashRegisterId: { type: mongoose.Schema.Types.ObjectId, ref: 'CashRegister' },
  attivo: { type: Boolean, default: true },
  lastLoginAt: Date,
}, { timestamps: true });

userSchema.pre('validate', function (next) {
  if (this.ruolo !== 'studio' && !this.tenantId) return next(new Error('tenantId obbligatorio per titolare e autista'));
  next();
});

userSchema.methods.setPassword = async function (pw) { this.passwordHash = await bcrypt.hash(pw, 12); };
userSchema.methods.checkPassword = function (pw) { return bcrypt.compare(pw, this.passwordHash); };
userSchema.set('toJSON', { transform: (_d, r) => { delete r.passwordHash; return r; } });

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
