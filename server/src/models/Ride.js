/**
 * Corsa / servizio. Importi IVA inclusa (quanto paga il cliente) salvo prezziIvaInclusa=false.
 * GDPR: niente dati del passeggero oltre a un riferimento opzionale breve.
 */
const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const rideSchema = new mongoose.Schema({
  tenantId: tenantRef,
  driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle' },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  stato: { type: String, enum: ['aperta', 'chiusa', 'annullata'], default: 'aperta', index: true },
  inizio: { type: Date, required: true, index: true },
  fine: Date,
  partenza: { type: String, trim: true, maxlength: 200 },
  arrivo: { type: String, trim: true, maxlength: 200 },
  km: { type: Number, min: 0 },
  tipoServizio: { type: String, enum: ['urbano', 'extraurbano'], required: true },
  tariffa: { type: Number, min: 0, default: 0 },
  extra: [{ descrizione: { type: String, trim: true }, importo: { type: Number, min: 0 }, _id: false }],
  pedaggi: { type: Number, min: 0, default: 0 },
  prezziIvaInclusa: { type: Boolean, default: true },
  metodoPagamento: { type: String, enum: ['contanti', 'carta', 'bonifico', 'app', 'da_incassare'], default: 'contanti' },
  documentoRichiesto: { type: String, enum: ['auto', 'fattura', 'scontrino', 'nessuno'], default: 'auto' },
  riferimentoPasseggero: { type: String, trim: true, maxlength: 60 },
  note: { type: String, trim: true, maxlength: 500 },
  documento: {
    tipo: { type: String, enum: ['fattura', 'scontrino', 'nessuno'] },
    fiscalDocumentId: { type: mongoose.Schema.Types.ObjectId, ref: 'FiscalDocument' },
    stato: String,
  },
}, { timestamps: true });

rideSchema.virtual('totale').get(function () {
  const extra = (this.extra || []).reduce((s, e) => s + (e.importo || 0), 0);
  return Math.round(((this.tariffa || 0) + extra + (this.pedaggi || 0)) * 100) / 100;
});
rideSchema.set('toJSON', { virtuals: true });

module.exports = mongoose.models.Ride || mongoose.model('Ride', rideSchema);
