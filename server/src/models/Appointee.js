/**
 * Incaricato unico dello studio per la procedura web AdE (binario A).
 * Qui NON ci sono password né PIN: solo le date per lo scadenzario.
 */
const mongoose = require('mongoose');

const appointeeSchema = new mongoose.Schema({
  fiscalId: { type: String, required: true, unique: true, uppercase: true },
  nome: { type: String, required: true },
  email: { type: String, required: true },
  telefono: { type: String, match: /^\+\d{8,}$/ },
  acubeId: String,
  credenzialiAggiornateIl: Date,
  passwordScadeIl: Date,
  avvisiInviati: [{ soglia: Number, at: Date, _id: false }],
  stato: { type: String, enum: ['da_configurare', 'ok', 'in_scadenza', 'scaduta', 'errore_auth'], default: 'da_configurare' },
  ultimoErroreAuth: { at: Date, messaggio: String },
  attivo: { type: Boolean, default: true },
}, { timestamps: true });

module.exports = mongoose.models.Appointee || mongoose.model('Appointee', appointeeSchema);
