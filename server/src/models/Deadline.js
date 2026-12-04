/** Scadenzario: mezzi (revisione, assicurazione, bollo…), autisti (patente, CQC, KB…) e azienda. */
const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const TIPI = ['revisione', 'assicurazione', 'bollo', 'tagliando', 'licenza', 'ztl', 'patente', 'cqc', 'kb', 'visita_medica', 'altro'];

const deadlineSchema = new mongoose.Schema({
  tenantId: tenantRef,
  soggetto: { type: String, enum: ['veicolo', 'autista', 'azienda'], required: true },
  vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle' },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  tipo: { type: String, enum: TIPI, required: true },
  descrizione: { type: String, trim: true, maxlength: 200 },
  scadenza: { type: Date, required: true, index: true },
  // dopo il rinnovo si crea la scadenza successiva (es. 12 mesi bollo, 24 revisione)
  ricorrenzaMesi: { type: Number, min: 1, max: 120 },
  // giorni prima della scadenza in cui avvisare
  avvisi: { type: [Number], default: [30, 15, 7, 1, 0] },
  completata: { type: Boolean, default: false, index: true },
  completataAt: Date,
  note: { type: String, trim: true, maxlength: 300 },
}, { timestamps: true });

module.exports = mongoose.models.Deadline || mongoose.model('Deadline', deadlineSchema);
module.exports.TIPI = TIPI;
