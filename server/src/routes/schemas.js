const { z } = require('zod');

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'id non valido');
const address = z.object({
  via: z.string().min(1).max(60),
  civico: z.string().max(8).optional(),
  cap: z.string().regex(/^\d{5}$/),
  comune: z.string().min(1).max(60),
  provincia: z.string().length(2).optional(),
  nazione: z.string().length(2).default('IT'),
});

const tenant = z.object({
  codiceCliente: z.string().optional(),
  formaGiuridica: z.enum(['ditta_individuale', 'societa']).default('ditta_individuale'),
  denominazione: z.string().max(80).optional(),
  nome: z.string().max(60).optional(),
  cognome: z.string().max(60).optional(),
  partitaIva: z.string().regex(/^\d{11}$/, 'partita IVA di 11 cifre'),
  codiceFiscale: z.string().regex(/^([A-Z0-9]{16}|\d{11})$/i).optional(),
  regimeFiscale: z.enum(['forfettario', 'semplificato']),
  tipoAttivita: z.enum(['ncc', 'taxi']),
  codiciAteco: z.array(z.string()).max(5).default([]),
  sede: address,
  email: z.string().email(),
  pec: z.string().email().optional(),
  telefono: z.string().optional(),
  iban: z.string().optional(),
  fornitore: z.enum(['acube', 'openapi']).optional(),
  corrispettiviMode: z.enum(['web', 'art24']).default('web'),
  documentoPrivati: z.enum(['scontrino', 'fattura']).default('scontrino'),
  serieFatture: z.string().max(10).optional(),
  note: z.string().optional(),
}).refine((t) => t.denominazione || (t.nome && t.cognome), 'denominazione oppure nome e cognome');

const customer = z.object({
  tipo: z.enum(['privato', 'b2b']),
  categoria: z.enum(['agenzia', 'hotel', 'piattaforma', 'azienda', 'pa', 'privato', 'altro']).default('altro'),
  denominazione: z.string().max(80).optional(),
  nome: z.string().max(60).optional(),
  cognome: z.string().max(60).optional(),
  partitaIva: z.string().max(28).optional(),
  codiceFiscale: z.string().max(16).optional(),
  nazione: z.string().length(2).default('IT'),
  codiceDestinatario: z.string().regex(/^[A-Za-z0-9]{6,7}$/).optional(),
  pec: z.string().email().optional(),
  sede: address.optional(),
  email: z.string().email().optional(),
  documento: z.enum(['auto', 'fattura', 'scontrino']).default('auto'),
});

const ride = z.object({
  driverId: objectId.optional(),
  vehicleId: objectId.optional(),
  customerId: objectId.optional(),
  inizio: z.coerce.date(),
  fine: z.coerce.date().optional(),
  partenza: z.string().max(200).optional(),
  arrivo: z.string().max(200).optional(),
  km: z.number().min(0).optional(),
  tipoServizio: z.enum(['urbano', 'extraurbano']),
  tariffa: z.number().min(0).default(0),
  extra: z.array(z.object({ descrizione: z.string().max(200), importo: z.number().min(0) })).default([]),
  pedaggi: z.number().min(0).default(0),
  prezziIvaInclusa: z.boolean().default(true),
  metodoPagamento: z.enum(['contanti', 'carta', 'bonifico', 'app', 'da_incassare']).default('contanti'),
  documentoRichiesto: z.enum(['auto', 'fattura', 'scontrino', 'nessuno']).default('auto'),
  riferimentoPasseggero: z.string().max(60).optional(),
  note: z.string().max(500).optional(),
  // prenotazione: nasce "prenotata" (da assegnare) invece che "aperta"
  stato: z.enum(['prenotata', 'aperta']).optional(),
  passeggeri: z.number().int().min(1).max(60).optional(),
  durataStimataMin: z.number().int().min(5).max(1440).optional(),
  trasporto: z.object({
    tipo: z.enum(['volo', 'treno', 'nave']),
    numero: z.string().trim().min(2).max(12),
    stato: z.string().max(60).optional(),
  }).nullable().optional(),
});

const vehicle = z.object({
  targa: z.string().min(5).max(10),
  marcaModello: z.string().optional(),
  posti: z.number().int().positive().optional(),
  licenza: z.object({ tipo: z.enum(['ncc', 'taxi']), numero: z.string().optional(), comune: z.string().optional(), scadenza: z.coerce.date().optional() }),
});

const expense = z.object({
  data: z.coerce.date(),
  categoria: z.enum(['carburante', 'manutenzione', 'pedaggi', 'assicurazione', 'leasing', 'telefono', 'altro']),
  descrizione: z.string().optional(),
  fornitore: z.string().optional(),
  importo: z.number().min(0),
  iva: z.number().min(0).default(0),
  documento: z.enum(['fattura', 'scontrino', 'ricevuta', 'nessuno']).default('scontrino'),
  vehicleId: objectId.optional(),
});

const user = z.object({
  email: z.string().email(),
  password: z.string().min(10),
  nome: z.string().optional(),
  cognome: z.string().optional(),
  ruolo: z.enum(['titolare', 'autista']),
  dispositivo: z.string().optional(),
});

const taxRule = z.object({
  tenantId: objectId.nullable().optional(),
  regimeFiscale: z.enum(['forfettario', 'semplificato', '*']).default('*'),
  tipoAttivita: z.enum(['ncc', 'taxi', '*']).default('*'),
  tipoServizio: z.enum(['urbano', 'extraurbano', '*']).default('*'),
  voce: z.enum(['corsa', 'extra', 'pedaggio', 'bollo', '*']).default('*'),
  aliquota: z.number().min(0).max(100),
  natura: z.enum(['N1', 'N2.1', 'N2.2', 'N3.1', 'N3.2', 'N3.3', 'N3.4', 'N3.5', 'N3.6', 'N4', 'N5', 'N6.1', 'N6.2', 'N6.3', 'N6.4', 'N6.5', 'N6.6', 'N6.7', 'N6.8', 'N6.9', 'N7']).nullable().optional(),
  riferimentoNormativo: z.string().max(100).optional(),
  descrizione: z.string().optional(),
  attiva: z.boolean().default(true),
});

const appointee = z.object({
  nome: z.string().min(2),
  fiscalId: z.string().regex(/^[A-Z0-9]{16}$/i),
  email: z.string().email(),
  telefono: z.string().regex(/^\+\d{8,}$/, 'formato +39...').optional(),
});

const credentials = z.object({
  password: z.string().min(8),
  pin: z.string().min(4),
  username: z.string().optional(),
});

// Openapi: azioni sullo store dalla console
const dt = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, 'formato AAAA-MM-GGTHH:MM:SS');
const openapiRenew = z.object({ years: z.coerce.number().int().min(1).max(10).default(1) });
const openapiOffline = z.object({
  outage_started_at: dt,
  reason: z.enum(['pem-software-problems', 'pem-hardware-problems']),
  notes: z.string().max(1000).optional(),
});
const openapiInactivity = z.object({ start_at: dt, end_at: dt });

// ── Planning, scadenzario, fornitori, tariffe, preventivi ──
const shift = z.object({
  driverId: objectId,
  vehicleId: objectId.optional(),
  inizio: z.coerce.date(),
  fine: z.coerce.date(),
  note: z.string().max(200).optional(),
}).refine((x) => x.fine > x.inizio, { message: 'Il turno deve finire dopo l\'inizio', path: ['fine'] });

const DEADLINE_TIPI = ['revisione', 'assicurazione', 'bollo', 'tagliando', 'licenza', 'ztl', 'patente', 'cqc', 'kb', 'visita_medica', 'altro'];
const deadline = z.object({
  soggetto: z.enum(['veicolo', 'autista', 'azienda']),
  vehicleId: objectId.optional(),
  userId: objectId.optional(),
  tipo: z.enum(DEADLINE_TIPI),
  descrizione: z.string().max(200).optional(),
  scadenza: z.coerce.date(),
  ricorrenzaMesi: z.number().int().min(1).max(120).nullable().optional(),
  avvisi: z.array(z.number().int().min(0).max(365)).max(8).optional(),
  note: z.string().max(300).optional(),
}).refine((x) => (x.soggetto !== 'veicolo' || x.vehicleId) && (x.soggetto !== 'autista' || x.userId), { message: 'Indica il mezzo o l\'autista', path: ['soggetto'] });

const supplier = z.object({
  denominazione: z.string().min(1).max(80),
  partitaIva: z.string().regex(/^\d{11}$/, 'Partita IVA di 11 cifre').optional().or(z.literal('').transform(() => undefined)),
  email: z.string().email().optional().or(z.literal('').transform(() => undefined)),
  telefono: z.string().max(20).optional(),
  note: z.string().max(300).optional(),
  attivo: z.boolean().optional(),
});

const tariff = z.object({
  nome: z.string().min(1).max(60),
  tipoServizio: z.enum(['urbano', 'extraurbano', '*']).default('*'),
  quotaFissa: z.number().min(0).default(0),
  perKm: z.number().min(0).default(0),
  minimo: z.number().min(0).default(0),
  passeggeriInclusi: z.number().int().min(1).default(4),
  supplementoPasseggero: z.number().min(0).default(0),
  maggiorazioneNotturnaPct: z.number().min(0).max(200).default(0),
  maggiorazioneFestivaPct: z.number().min(0).max(200).default(0),
  arrotondamento: z.union([z.literal(0), z.literal(0.5), z.literal(1), z.literal(5)]).default(0),
  tratte: z.array(z.object({ da: z.string().min(1).max(100), a: z.string().min(1).max(100), prezzo: z.number().min(0), bidirezionale: z.boolean().default(true) })).max(300).default([]),
  predefinita: z.boolean().default(false),
  attiva: z.boolean().default(true),
});

const quoteServizio = z.object({
  inizio: z.coerce.date().optional(),
  partenza: z.string().max(200).optional(),
  arrivo: z.string().max(200).optional(),
  km: z.number().min(0).optional(),
  tipoServizio: z.enum(['urbano', 'extraurbano']).default('extraurbano'),
  passeggeri: z.number().int().min(1).max(60).optional(),
  trasportoTipo: z.enum(['volo', 'treno', 'nave']).optional(),
  trasportoNumero: z.string().max(12).optional(),
  note: z.string().max(500).optional(),
});
const quote = z.object({
  customerId: objectId.optional(),
  contatto: z.object({ nome: z.string().max(80).optional(), email: z.string().email().optional().or(z.literal('').transform(() => undefined)), telefono: z.string().max(20).optional() }).optional(),
  servizio: quoteServizio,
  tariffId: objectId.optional(),
  righe: z.array(z.object({ descrizione: z.string().min(1).max(200), importo: z.number() })).max(30).optional(),
  validoFino: z.coerce.date().optional(),
  note: z.string().max(500).optional(),
});

const onlineBooking = z.object({
  nome: z.string().min(2).max(80),
  email: z.string().email().max(120).optional().or(z.literal('').transform(() => undefined)),
  telefono: z.string().max(20).optional(),
  inizio: z.coerce.date(),
  partenza: z.string().min(2).max(200),
  arrivo: z.string().min(2).max(200),
  passeggeri: z.coerce.number().int().min(1).max(60).optional(),
  trasportoTipo: z.enum(['volo', 'treno', 'nave']).optional().or(z.literal('').transform(() => undefined)),
  trasportoNumero: z.string().max(12).optional(),
  note: z.string().max(500).optional(),
  consenso: z.literal(true, { errorMap: () => ({ message: 'Serve il consenso al trattamento dei dati' }) }),
  website: z.string().max(200).optional(), // honeypot: se compilato la richiesta si ignora
});

const tenantSettings = z.object({
  rete: z.object({ accettaAffidamenti: z.boolean() }).optional(),
  prenotazioniOnline: z.object({
    attiva: z.boolean(),
    slug: z.string().regex(/^[a-z0-9-]{3,40}$/, 'Solo minuscole, numeri e trattini (3-40)').optional(),
    messaggio: z.string().max(500).optional(),
    tariffId: objectId.nullable().optional(),
    mostraPrezzi: z.boolean().default(true),
    telefono: z.string().max(20).optional(),
  }).optional(),
});

module.exports = {
  shift, deadline, supplier, tariff, quote, onlineBooking, tenantSettings,
  objectId, address, tenant, customer, ride, vehicle, expense, user, taxRule, appointee, credentials,
  openapiRenew, openapiOffline, openapiInactivity,
};
