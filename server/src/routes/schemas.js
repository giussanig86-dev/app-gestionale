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

module.exports = {
  objectId, address, tenant, customer, ride, vehicle, expense, user, taxRule, appointee, credentials,
  openapiRenew, openapiOffline, openapiInactivity,
};
