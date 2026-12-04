/** Tariffario del cliente NCC: tratte a prezzo fisso e calcolo a km con maggiorazioni. Importi IVA inclusa. */
const mongoose = require('mongoose');
const { tenantRef } = require('./_common');

const tariffSchema = new mongoose.Schema({
  tenantId: tenantRef,
  nome: { type: String, required: true, trim: true, maxlength: 60 },
  tipoServizio: { type: String, enum: ['urbano', 'extraurbano', '*'], default: '*' },
  quotaFissa: { type: Number, min: 0, default: 0 },
  perKm: { type: Number, min: 0, default: 0 },
  minimo: { type: Number, min: 0, default: 0 },
  // passeggeri oltre la soglia: supplemento a persona
  passeggeriInclusi: { type: Number, min: 1, default: 4 },
  supplementoPasseggero: { type: Number, min: 0, default: 0 },
  maggiorazioneNotturnaPct: { type: Number, min: 0, max: 200, default: 0 }, // 22:00-06:00
  maggiorazioneFestivaPct: { type: Number, min: 0, max: 200, default: 0 }, // domeniche e festivi nazionali
  arrotondamento: { type: Number, enum: [0, 0.5, 1, 5], default: 0 },
  tratte: [{
    da: { type: String, required: true, trim: true, maxlength: 100 },
    a: { type: String, required: true, trim: true, maxlength: 100 },
    prezzo: { type: Number, required: true, min: 0 },
    bidirezionale: { type: Boolean, default: true },
  }],
  predefinita: { type: Boolean, default: false },
  attiva: { type: Boolean, default: true },
}, { timestamps: true });

module.exports = mongoose.models.Tariff || mongoose.model('Tariff', tariffSchema);
