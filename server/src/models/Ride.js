/**
 * Corsa / servizio. Importi IVA inclusa (quanto paga il cliente) salvo prezziIvaInclusa=false.
 * GDPR: niente dati del passeggero oltre a un riferimento opzionale breve.
 *
 * Ciclo di vita: prenotata → assegnata (autista/mezzo o fornitore) → aperta (in corso) → chiusa,
 * oppure annullata. Le corse registrate a fine servizio nascono direttamente "aperta".
 */
const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const rideSchema = new mongoose.Schema({
  tenantId: tenantRef,
  driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle' },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  stato: { type: String, enum: ['prenotata', 'assegnata', 'aperta', 'chiusa', 'annullata'], default: 'aperta', index: true },
  passeggeri: { type: Number, min: 1, max: 60 },
  durataStimataMin: { type: Number, min: 5, max: 1440 },
  // presa visione e accettazione dell'autista (app o link condiviso)
  accettataAt: Date,
  avviataAt: Date,
  origine: {
    tipo: { type: String, enum: ['manuale', 'preventivo', 'online', 'rete'], default: 'manuale' },
    quoteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Quote' },
    // corsa ricevuta da un collega della rete: tenant e corsa di chi l'ha affidata
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant' },
    rideId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ride' },
  },
  // volo / treno / nave da monitorare per l'orario di presa
  trasporto: {
    tipo: { type: String, enum: ['volo', 'treno', 'nave'] },
    numero: { type: String, trim: true, uppercase: true, maxlength: 12 },
    stato: String,
    previsto: Date,
    stimato: Date,
    ritardoMin: Number,
    dettaglio: { type: String, maxlength: 200 }, // terminal, binario, ultima stazione
    aggiornatoAt: Date,
    errore: String,
  },
  // invii del servizio (link con token: si salva solo l'hash)
  condivisioni: [{
    tokenHash: { type: String, index: true },
    destinatario: { type: String, enum: ['autista', 'fornitore'] },
    canale: { type: String, enum: ['whatsapp', 'telegram', 'email', 'link'] },
    inviatoA: { type: String, maxlength: 120 },
    inviatoAt: Date,
    scadeAt: Date,
    apertoAt: Date,
    aperture: { type: Number, default: 0 },
    confermatoAt: Date,
    rifiutatoAt: Date,
    nota: { type: String, maxlength: 300 },
  }],
  // subappalto a un fornitore o a un collega della rete
  affidamento: {
    supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
    compenso: { type: Number, min: 0 },
    stato: { type: String, enum: ['proposto', 'accettato', 'rifiutato', 'completato', 'revocato'] },
    tenantEsternoId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant' },
    rideEsternaId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ride' },
    at: Date,
    nota: { type: String, maxlength: 300 },
  },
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

rideSchema.index({ tenantId: 1, inizio: 1, stato: 1 });
rideSchema.index({ 'trasporto.numero': 1, inizio: 1 }, { sparse: true });

rideSchema.virtual('totale').get(function () {
  const extra = (this.extra || []).reduce((s, e) => s + (e.importo || 0), 0);
  return Math.round(((this.tariffa || 0) + extra + (this.pedaggi || 0)) * 100) / 100;
});
rideSchema.set('toJSON', {
  virtuals: true,
  transform: (_d, r) => { (r.condivisioni || []).forEach((c) => { delete c.tokenHash; }); return r; },
});

module.exports = mongoose.models.Ride || mongoose.model('Ride', rideSchema);
