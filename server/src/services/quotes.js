/**
 * Preventivi (manuali o da richiesta online): calcolo con il tariffario, invio con link,
 * accettazione del cliente → corsa "prenotata".
 */
const Quote = require('../models/Quote');
const Tariff = require('../models/Tariff');
const Tenant = require('../models/Tenant');
const Ride = require('../models/Ride');
const Customer = require('../models/Customer');
const Counter = require('../models/Counter');
const AppError = require('../utils/AppError');
const { env } = require('../config/env');
const { calcolaPrezzo, findTratta } = require('../operations/pricing');
const { newToken, hashToken, isTokenShape } = require('../utils/tokens');
const { round2 } = require('../utils/money');
const { isoDateRome } = require('../utils/dates');
const { notify, sendEmail } = require('./notifications');

const VALIDITA_GIORNI = 15;
const RETENTION_GIORNI = 90;

async function tariffFor(tenantId, { tariffId, tipoServizio } = {}) {
  if (tariffId) return Tariff.findOne({ _id: tariffId, tenantId, attiva: true });
  return (await Tariff.findOne({ tenantId, attiva: true, predefinita: true }))
    || Tariff.findOne({ tenantId, attiva: true, tipoServizio: { $in: [tipoServizio || '*', '*'] } });
}

async function calc(tenantId, servizio, { tariffId } = {}) {
  const tariff = await tariffFor(tenantId, { tariffId, tipoServizio: servizio.tipoServizio });
  if (!tariff) return { importo: 0, righe: [], nessunaTariffa: true };
  return { ...calcolaPrezzo({ tariff, ...servizio }), tariffId: tariff._id, tariffa: tariff.nome };
}

async function nextNumber(tenantId, date = new Date()) {
  const anno = isoDateRome(date).slice(0, 4);
  return `P${anno}-${String(await Counter.next(`${tenantId}:PREV:${anno}`)).padStart(4, '0')}`;
}

/** Crea un preventivo; senza righe le calcola dal tariffario. */
async function create(tenantId, data) {
  const q = new Quote({ ...data, tenantId, numero: await nextNumber(tenantId) });
  if (!q.righe?.length) {
    const r = await calc(tenantId, q.servizio || {}, { tariffId: data.tariffId });
    q.righe = r.righe;
    q.tariffId = r.tariffId;
  }
  q.totale = round2((q.righe || []).reduce((s, r) => s + Number(r.importo || 0), 0));
  if (!q.validoFino) q.validoFino = new Date(Date.now() + VALIDITA_GIORNI * 86400000);
  await q.save();
  return q;
}

async function update(tenantId, id, data) {
  const q = await Quote.findOne({ _id: id, tenantId });
  if (!q) throw new AppError('Preventivo non trovato', 404);
  if (['accettato', 'convertito'].includes(q.stato)) throw new AppError('Preventivo già accettato', 409);
  Object.assign(q, data);
  if (data.righe) q.totale = round2(q.righe.reduce((s, r) => s + Number(r.importo || 0), 0));
  if (q.stato === 'richiesta' && q.totale > 0) q.stato = 'bozza';
  await q.save();
  return q;
}

async function recipient(q) {
  if (q.contatto?.email) return { email: q.contatto.email, nome: q.contatto.nome };
  if (q.customerId) {
    const c = await Customer.findById(q.customerId).lean();
    return { email: c?.email, nome: c?.denominazione || [c?.nome, c?.cognome].filter(Boolean).join(' ') };
  }
  return {};
}

/** Genera il link per il cliente (e lo invia per email se possibile). */
async function send(tenantId, id) {
  const q = await Quote.findOne({ _id: id, tenantId });
  if (!q) throw new AppError('Preventivo non trovato', 404);
  if (!(q.totale > 0)) throw new AppError('Il preventivo non ha un importo', 422);
  if (['accettato', 'convertito'].includes(q.stato)) throw new AppError('Preventivo già accettato', 409);
  const token = newToken();
  q.tokenHash = hashToken(token);
  q.stato = 'inviato';
  q.inviatoAt = new Date();
  if (!q.validoFino || q.validoFino < new Date()) q.validoFino = new Date(Date.now() + VALIDITA_GIORNI * 86400000);
  await q.save();
  const url = `${env.CLIENT_ORIGIN}/q/${token}`;
  const tenant = await Tenant.findById(tenantId).lean();
  const to = await recipient(q);
  const nomeVettore = tenant.denominazione || [tenant.nome, tenant.cognome].filter(Boolean).join(' ');
  const text = `Gentile ${to.nome || 'cliente'},\nle inviamo il preventivo ${q.numero} di ${nomeVettore}: ${q.totale.toFixed(2)} € IVA inclusa.\nPer i dettagli e per accettarlo: ${url}\nValido fino al ${q.validoFino.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' })}.`;
  const emailInviata = to.email ? await sendEmail({ to: to.email, subject: `Preventivo ${q.numero}`, text }) : false;
  return { url, testo: text, emailInviata, quote: q };
}

async function findByToken(token) {
  if (!isTokenShape(token)) throw new AppError('Link non valido', 404);
  const q = await Quote.findOne({ tokenHash: hashToken(token) });
  if (!q) throw new AppError('Link non valido', 404);
  return q;
}

async function publicView(token) {
  const q = await findByToken(token);
  const t = await Tenant.findById(q.tenantId).lean();
  const scaduto = q.stato === 'inviato' && q.validoFino && q.validoFino < new Date();
  return {
    numero: q.numero,
    stato: scaduto ? 'scaduto' : q.stato,
    validoFino: q.validoFino,
    vettore: { ragioneSociale: t.denominazione || [t.nome, t.cognome].filter(Boolean).join(' '), partitaIva: t.partitaIva, telefono: t.telefono, email: t.email },
    servizio: q.servizio,
    righe: q.righe,
    totale: q.totale,
  };
}

/** Risposta del cliente dal link: accettato → corsa prenotata. */
async function respond(token, { esito }) {
  if (!['accetta', 'rifiuta'].includes(esito)) throw new AppError('Esito non valido', 400);
  const q = await findByToken(token);
  if (q.stato !== 'inviato') throw new AppError(`Preventivo ${q.stato}`, 409);
  if (q.validoFino && q.validoFino < new Date()) { q.stato = 'scaduto'; await q.save(); throw new AppError('Preventivo scaduto', 410); }
  q.rispostaAt = new Date();
  let ride = null;
  if (esito === 'accetta') {
    q.stato = 'accettato';
    ride = await toRide(q);
  } else {
    q.stato = 'rifiutato';
  }
  await q.save();
  await notify({
    destinatario: 'tenant', tenantId: q.tenantId, livello: esito === 'accetta' ? 'avviso' : 'info',
    titolo: `Preventivo ${q.numero} ${esito === 'accetta' ? 'accettato: corsa prenotata' : 'rifiutato'}`,
    messaggio: `${q.servizio?.partenza || ''} → ${q.servizio?.arrivo || ''}, ${q.totale.toFixed(2)} €`,
    link: esito === 'accetta' ? '/app/planning' : '/app/preventivi',
  });
  return { ok: true, esito };
}

/** Converte il preventivo in corsa prenotata (anche manualmente dalla console del titolare). */
async function toRide(q) {
  if (q.rideId) return Ride.findById(q.rideId);
  const s = q.servizio || {};
  if (!s.inizio) throw new AppError('Il preventivo non ha data e ora del servizio', 422);
  const ride = await Ride.create({
    tenantId: q.tenantId,
    customerId: q.customerId,
    stato: 'prenotata',
    inizio: s.inizio,
    partenza: s.partenza,
    arrivo: s.arrivo,
    km: s.km,
    tipoServizio: s.tipoServizio || 'extraurbano',
    passeggeri: s.passeggeri,
    tariffa: q.totale,
    riferimentoPasseggero: q.contatto?.nome ? q.contatto.nome.slice(0, 60) : undefined,
    note: [s.note, q.contatto?.telefono && `Tel. ${q.contatto.telefono}`].filter(Boolean).join(' · ').slice(0, 500) || undefined,
    ...(s.trasportoNumero ? { trasporto: { tipo: s.trasportoTipo || 'volo', numero: s.trasportoNumero } } : {}),
    origine: { tipo: q.origine === 'online' ? 'online' : 'preventivo', quoteId: q._id },
  });
  q.rideId = ride._id;
  if (q.stato !== 'accettato') q.stato = 'convertito';
  return ride;
}

async function convert(tenantId, id) {
  const q = await Quote.findOne({ _id: id, tenantId });
  if (!q) throw new AppError('Preventivo non trovato', 404);
  const ride = await toRide(q);
  await q.save();
  return { quote: q, ride };
}

// ── Prenotazioni online ────────────────────────────────────────────────

async function bookingPage(slug) {
  const t = await Tenant.findOne({ 'prenotazioniOnline.slug': String(slug).toLowerCase(), 'prenotazioniOnline.attiva': true, attivo: true }).lean();
  if (!t) throw new AppError('Pagina di prenotazione non trovata', 404);
  const po = t.prenotazioniOnline;
  const tariff = po.tariffId ? await Tariff.findOne({ _id: po.tariffId, tenantId: t._id, attiva: true }).lean() : null;
  return {
    tenant: t,
    tariff,
    view: {
      ragioneSociale: t.denominazione || [t.nome, t.cognome].filter(Boolean).join(' '),
      messaggio: po.messaggio,
      telefono: po.telefono || t.telefono,
      tratte: (tariff?.tratte || []).map((x) => ({ da: x.da, a: x.a, ...(po.mostraPrezzi ? { prezzo: x.prezzo } : {}) })),
      mostraPrezzi: po.mostraPrezzi,
    },
  };
}

/** Richiesta dal modulo pubblico: diventa un preventivo "richiesta" da lavorare. */
async function onlineRequest(slug, body) {
  const { tenant, tariff } = await bookingPage(slug);
  if (body.website) return { ok: true }; // honeypot anti-spam: si ignora in silenzio
  if (!body.consenso) throw new AppError('Serve il consenso al trattamento dei dati', 422);
  if (!body.email && !body.telefono) throw new AppError('Indicare email o telefono', 422);
  const inizio = new Date(body.inizio);
  if (Number.isNaN(inizio.getTime()) || inizio < new Date(Date.now() - 3600000)) throw new AppError('Data e ora non valide', 422);
  const servizio = {
    inizio, partenza: body.partenza, arrivo: body.arrivo, passeggeri: body.passeggeri,
    tipoServizio: 'extraurbano', trasportoTipo: body.trasportoTipo, trasportoNumero: body.trasportoNumero, note: body.note,
  };
  const tratta = tariff ? findTratta(tariff, body.partenza, body.arrivo) : null;
  const prezzo = tratta ? calcolaPrezzo({ tariff, ...servizio }) : null;
  const q = await Quote.create({
    tenantId: tenant._id,
    numero: await nextNumber(tenant._id),
    origine: 'online',
    stato: 'richiesta',
    contatto: { nome: body.nome, email: body.email, telefono: body.telefono, consensoAt: new Date() },
    servizio,
    tariffId: tariff?._id,
    righe: prezzo?.righe || [],
    totale: prezzo?.importo || 0,
  });
  await notify({
    destinatario: 'tenant', tenantId: tenant._id, livello: 'avviso',
    titolo: `Nuova richiesta di prenotazione ${q.numero}`,
    messaggio: `${inizio.toLocaleString('it-IT', { timeZone: 'Europe/Rome' })} · ${body.partenza} → ${body.arrivo}${prezzo ? ` · ${prezzo.importo.toFixed(2)} € da tariffario` : ''}`,
    link: '/app/preventivi', emailTo: tenant.email,
  });
  return { ok: true, numero: q.numero, prezzoIndicativo: tenant.prenotazioniOnline.mostraPrezzi && prezzo ? prezzo.importo : undefined };
}

/** GDPR: dopo 90 giorni si cancellano i recapiti delle richieste non diventate corse; si marcano gli scaduti. */
async function housekeeping(now = new Date()) {
  const scaduti = await Quote.updateMany({ stato: 'inviato', validoFino: { $lt: now } }, { stato: 'scaduto' });
  const limite = new Date(now.getTime() - RETENTION_GIORNI * 86400000);
  const puliti = await Quote.updateMany(
    { origine: 'online', stato: { $in: ['richiesta', 'bozza', 'inviato', 'rifiutato', 'scaduto'] }, updatedAt: { $lt: limite }, 'contatto.nome': { $ne: null } },
    { $unset: { contatto: 1 } },
  );
  return { scaduti: scaduti.modifiedCount, puliti: puliti.modifiedCount };
}

module.exports = { calc, create, update, send, publicView, respond, convert, toRide, bookingPage, onlineRequest, housekeeping, nextNumber, tariffFor };
