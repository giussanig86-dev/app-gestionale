/** Cliente NCC/taxi dello studio = tenant. */
const mongoose = require('mongoose');
const { addressSchema } = require('./_common');

const STEP = { done: { type: Boolean, default: false }, at: Date, note: String, _id: false };

const tenantSchema = new mongoose.Schema({
  codiceCliente: { type: String, trim: true, index: true },
  // Anagrafica fiscale
  formaGiuridica: { type: String, enum: ['ditta_individuale', 'societa'], default: 'ditta_individuale' },
  denominazione: { type: String, trim: true },
  nome: { type: String, trim: true },
  cognome: { type: String, trim: true },
  partitaIva: { type: String, required: true, unique: true, match: /^\d{11}$/ },
  codiceFiscale: { type: String, uppercase: true, trim: true },
  regimeFiscale: { type: String, enum: ['forfettario', 'semplificato'], required: true },
  tipoAttivita: { type: String, enum: ['ncc', 'taxi'], required: true },
  codiciAteco: [{ type: String, trim: true }],
  sede: addressSchema,
  email: { type: String, lowercase: true, trim: true },
  pec: { type: String, lowercase: true, trim: true },
  telefono: { type: String, trim: true },
  iban: { type: String, trim: true },

  // Fornitore fiscale (fatture SdI e scontrini): A-Cube oppure Openapi, scelto per cliente.
  fornitore: { type: String, enum: ['acube', 'openapi'], default: 'acube' },
  // Corrispettivi A-Cube: binario A (web AdE) o B (art. 24). Il cambio binario è solo questo flag.
  // Con fornitore "openapi" non si usa: gli scontrini passano dal PEM Openapi.
  corrispettiviMode: { type: String, enum: ['web', 'art24'], default: 'web' },
  // Documento di default verso privati quando il committente non chiede fattura
  documentoPrivati: { type: String, enum: ['scontrino', 'fattura'], default: 'scontrino' },
  serieFatture: { type: String, default: 'FE' },

  onboarding: {
    stato: { type: String, enum: ['bozza', 'in_corso', 'completato', 'sospeso'], default: 'bozza' },
    steps: {
      anagrafica: STEP,
      brc: STEP,
      nominaIncaricato: STEP, // operazione manuale sul portale Fatture e Corrispettivi
      assignIncaricato: STEP,
      numerazione: STEP,
      testInvio: STEP,
      // binario B
      merchant: STEP,
      ateco: STEP,
      pem: STEP,
      pemAttivato: STEP,
      pemConfigurato: STEP,
      // Openapi
      openapiConfig: STEP,
      codiceDestinatario: STEP, // manuale: PIC7CPS registrato sul portale AdE per le fatture passive
      storeOnline: STEP,
    },
  },

  acube: {
    brcFiscalId: String,
    numberingSequenceName: String,
    appointeeAssignedAt: Date,
    // art. 24
    merchantUuid: String,
    merchantEmail: String,
    merchantPasswordEnc: { type: String, select: false },
    pemSerial: String,
    pemRegistrationKeyEnc: { type: String, select: false },
    pemStatus: { type: String, enum: ['sconosciuto', 'online', 'offline', 'inattivo'], default: 'sconosciuto' },
    pemLastCheckAt: Date,
  },

  // Openapi: configurazione IT (chiave = partita IVA), store (PEM) e stato del rinnovo
  openapi: {
    configuredAt: Date,
    storeId: String,
    storeLabel: String,
    pemSerial: String,
    storeStatus: String, // NEW | REGISTERED | ACTIVATED | ONLINE | OFFLINE | DISCARDED | ERROR
    operationalStatus: String, // OPEN | CLOSED | CLOSING | INACTIVE
    storeActive: Boolean,
    paidUntil: Date,
    deactivatedReason: String,
    renewalNoticeSentAt: Date,
    customerInvoice: Boolean,
    supplierInvoice: Boolean,
    eReceipts: Boolean,
    lastCloseAt: Date,
    lastCloseError: String,
    lastCheckAt: Date,
  },

  // Rete tra colleghi: ricevere servizi in subappalto da altri clienti dello studio
  rete: {
    accettaAffidamenti: { type: Boolean, default: false },
  },
  // Prenotazioni online (pagina pubblica /prenota/:slug, anche in iframe sul sito del cliente)
  prenotazioniOnline: {
    attiva: { type: Boolean, default: false },
    slug: { type: String, trim: true, lowercase: true, match: /^[a-z0-9-]{3,40}$/, index: { unique: true, sparse: true } },
    messaggio: { type: String, trim: true, maxlength: 500 },
    tariffId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tariff' },
    mostraPrezzi: { type: Boolean, default: true },
    telefono: { type: String, trim: true, maxlength: 20 },
  },

  attivo: { type: Boolean, default: true },
  note: String,
}, { timestamps: true });

tenantSchema.virtual('ragioneSociale').get(function () {
  return this.denominazione || [this.nome, this.cognome].filter(Boolean).join(' ');
});
tenantSchema.set('toJSON', { virtuals: true });

module.exports = mongoose.models.Tenant || mongoose.model('Tenant', tenantSchema);
