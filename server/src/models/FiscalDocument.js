/**
 * Documento fiscale emesso: fattura SdI, fattura semplificata o scontrino.
 * Il sottodocumento `acube` contiene i riferimenti presso il fornitore (A-Cube o Openapi,
 * vedi `fornitore`): uuid = id del documento sul fornitore.
 */
const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const lineSchema = new mongoose.Schema({
  voce: String,
  descrizione: String,
  quantita: Number,
  lordo: Number,
  imponibile: Number,
  imposta: Number,
  aliquota: Number,
  natura: String,
  riferimentoNormativo: String,
}, { _id: false });

const fiscalDocumentSchema = new mongoose.Schema({
  tenantId: tenantRef,
  rideId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ride', index: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  tipo: { type: String, enum: ['fattura', 'fattura_semplificata', 'scontrino', 'nota_credito'], required: true },
  canale: { type: String, enum: ['sdi', 'web_ade', 'art24', 'openapi'], required: true },
  fornitore: { type: String, enum: ['acube', 'openapi'], default: 'acube' },
  // fatture: numero interno; scontrini: numero AdE (document_number) quando disponibile
  numero: String,
  data: { type: Date, required: true, index: true },
  righe: [lineSchema],
  totaleImponibile: Number,
  totaleImposta: Number,
  bollo: Number,
  totale: Number,
  metodoPagamento: String,
  stato: {
    type: String,
    enum: ['da_inviare', 'in_invio', 'inviato', 'consegnato', 'non_consegnato', 'accettato', 'rifiutato',
      'scartato', 'errore', 'annullato', 'reso', 'archiviato'],
    default: 'da_inviare',
    index: true,
  },
  statoAcube: String,
  errore: { categoria: String, codice: String, messaggio: String, at: Date },
  acube: {
    uuid: { type: String, index: true },
    transactionId: String,
    documentNumber: String,
    documentDate: String,
    cashRegisterId: { type: mongoose.Schema.Types.ObjectId, ref: 'CashRegister' },
    pemSerial: String,
    pdfUrl: String,
  },
  notificheSdi: [{ tipo: String, data: Date, descrizione: String, _id: false }],
  conservazione: { stato: { type: String, enum: ['non_richiesta', 'richiesta', 'conservato', 'errore'], default: 'non_richiesta' }, at: Date },
  // documento collegato (annullo, reso, re-invio di fattura scartata)
  collegatoA: { type: mongoose.Schema.Types.ObjectId, ref: 'FiscalDocument' },
  payload: { type: mongoose.Schema.Types.Mixed, select: false },
  esportatoDatevAt: Date,
}, { timestamps: true });

fiscalDocumentSchema.index({ tenantId: 1, tipo: 1, data: -1 });

module.exports = mongoose.models.FiscalDocument || mongoose.model('FiscalDocument', fiscalDocumentSchema);
