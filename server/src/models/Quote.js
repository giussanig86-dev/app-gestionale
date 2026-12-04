/**
 * Preventivo e richiesta di prenotazione online. Accettato → diventa una corsa "prenotata".
 * GDPR: dei richiedenti online si tengono solo nome e un recapito, cancellati dopo
 * `contatto` scaduto (job di retention).
 */
const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const quoteSchema = new mongoose.Schema({
  tenantId: tenantRef,
  numero: { type: String, index: true },
  origine: { type: String, enum: ['manuale', 'online'], default: 'manuale' },
  stato: { type: String, enum: ['richiesta', 'bozza', 'inviato', 'accettato', 'rifiutato', 'scaduto', 'convertito'], default: 'bozza', index: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  contatto: {
    nome: { type: String, trim: true, maxlength: 80 },
    email: { type: String, trim: true, lowercase: true, maxlength: 120 },
    telefono: { type: String, trim: true, maxlength: 20 },
    consensoAt: Date,
  },
  servizio: {
    inizio: Date,
    partenza: { type: String, trim: true, maxlength: 200 },
    arrivo: { type: String, trim: true, maxlength: 200 },
    km: { type: Number, min: 0 },
    tipoServizio: { type: String, enum: ['urbano', 'extraurbano'], default: 'extraurbano' },
    passeggeri: { type: Number, min: 1, max: 60 },
    trasportoTipo: { type: String, enum: ['volo', 'treno', 'nave'] },
    trasportoNumero: { type: String, trim: true, uppercase: true, maxlength: 12 },
    note: { type: String, trim: true, maxlength: 500 },
  },
  tariffId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tariff' },
  righe: [{ descrizione: { type: String, maxlength: 200 }, importo: Number, _id: false }],
  totale: { type: Number, min: 0, default: 0 }, // IVA inclusa
  validoFino: Date,
  tokenHash: { type: String, index: true, select: false },
  inviatoAt: Date,
  rispostaAt: Date,
  rideId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ride' },
  note: { type: String, trim: true, maxlength: 500 },
}, { timestamps: true });

quoteSchema.index({ tenantId: 1, createdAt: -1 });

module.exports = mongoose.models.Quote || mongoose.model('Quote', quoteSchema);
