/**
 * Incaricato unico dello studio (binario A, §3A).
 * - una sola password Fisconline da rinnovare ogni 90 giorni per tutti i clienti;
 * - password e PIN passano solo in memoria verso A-Cube, mai su DB o log.
 */
const Appointee = require('../models/Appointee');
const Tenant = require('../models/Tenant');
const AppError = require('../utils/AppError');
const { addDays, daysUntil } = require('../utils/dates');
const { notify } = require('./notifications');
const { getSettings } = require('./settings');
const retryQueue = require('./retryQueue');

const acube = () => require('../acube');

async function getActive() {
  return Appointee.findOne({ attivo: true });
}

async function create({ nome, fiscalId, email, telefono }) {
  if (await Appointee.findOne({ attivo: true })) throw new AppError('Esiste già un incaricato attivo', 409);
  const res = await acube().general().createAppointee({
    name: nome, fiscal_id: fiscalId.toUpperCase(), email, phone_number: telefono || null,
  }, { operation: 'appointee.create' });
  return Appointee.create({ nome, fiscalId, email, telefono, acubeId: res?.id ? String(res.id) : undefined });
}

/**
 * Aggiorna password e PIN su A-Cube. Le credenziali non vengono restituite né salvate.
 */
async function updateCredentials({ password, pin, username }, { now = new Date() } = {}) {
  const a = await getActive();
  if (!a) throw new AppError('Nessun incaricato configurato', 404);
  if (!password || !pin) throw new AppError('Password e PIN sono obbligatori', 400);
  await acube().general().setAppointeeCredentials(a.fiscalId, { password, pin, username }, { operation: 'appointee.credentials' });
  const s = await getSettings(['incaricato.validitaPasswordGiorni']);
  a.credenzialiAggiornateIl = now;
  a.passwordScadeIl = addDays(now, Number(s['incaricato.validitaPasswordGiorni']));
  a.avvisiInviati = [];
  a.stato = 'ok';
  a.ultimoErroreAuth = undefined;
  await a.save();
  const sbloccati = await retryQueue.unblockCategory('ade_auth');
  return { appointee: a, jobSbloccati: sbloccati };
}

/** Collega l'incaricato alla BRC del cliente (richiede la nomina già fatta sul portale AdE). */
async function assignToTenant(tenant) {
  const a = await getActive();
  if (!a) throw new AppError('Nessun incaricato configurato', 404);
  if (!tenant.acube?.brcFiscalId) throw new AppError('Prima va creata la BusinessRegistryConfiguration', 409);
  const proxyingFiscalId = tenant.formaGiuridica === 'ditta_individuale' ? tenant.codiceFiscale : undefined;
  if (tenant.formaGiuridica === 'ditta_individuale' && !proxyingFiscalId) {
    throw new AppError('Per le ditte individuali serve il codice fiscale del titolare (proxying_fiscal_id)', 422);
  }
  await acube().general().assignAppointee(a.fiscalId, { fiscalId: tenant.acube.brcFiscalId, proxyingFiscalId }, { tenantId: tenant._id, operation: 'appointee.assign' });
  return a;
}

/**
 * Funzione pura: stato e soglie di avviso dovute.
 * `dovute` = soglie raggiunte e non ancora avvisate (ordinate dalla più urgente).
 * @returns {{ stato, giorni, dovute: number[] }}
 */
function computeExpiry(appointee, { now = new Date(), soglie = [15, 7, 1, 0] } = {}) {
  if (!appointee?.passwordScadeIl) return { stato: 'da_configurare', giorni: null, dovute: [] };
  const giorni = daysUntil(appointee.passwordScadeIl, now);
  const inviate = new Set((appointee.avvisiInviati || []).map((x) => x.soglia));
  const dovute = soglie.filter((s) => giorni <= s && !inviate.has(s)).sort((a, b) => a - b);
  let stato = 'ok';
  if (giorni <= 0) stato = 'scaduta';
  else if (giorni <= Math.max(...soglie)) stato = 'in_scadenza';
  if (appointee.stato === 'errore_auth') stato = 'errore_auth';
  return { stato, giorni, dovute };
}

/** Job giornaliero: alert a T-15, T-7, T-1 e alla scadenza. */
async function checkExpiry({ now = new Date() } = {}) {
  const a = await getActive();
  if (!a) return null;
  const s = await getSettings(['incaricato.soglieAvviso']);
  const { stato, giorni, dovute } = computeExpiry(a, { now, soglie: s['incaricato.soglieAvviso'] });
  if (dovute.length) {
    // un solo avviso (il più urgente); le soglie già superate si segnano come inviate
    const soglia = dovute[0];
    await notify({
      livello: giorni <= 1 ? 'critico' : 'avviso',
      titolo: giorni <= 0 ? 'Password Fisconline dell\'incaricato SCADUTA' : `Password Fisconline dell'incaricato in scadenza tra ${giorni} giorni`,
      messaggio: `Incaricato ${a.nome} (${a.fiscalId}). Scadenza: ${a.passwordScadeIl.toISOString().slice(0, 10)}. Rinnova la password sul portale AdE e aggiornala nel gestionale: finché non lo fai gli scontrini di tutti i clienti in binario A non partono.`,
      link: '/studio/incaricato',
      chiave: `incaricato-scadenza:${a.passwordScadeIl.toISOString().slice(0, 10)}:${soglia}`,
    });
    for (const x of dovute) a.avvisiInviati.push({ soglia: x, at: now });
  }
  if (a.stato !== 'errore_auth') a.stato = stato === 'da_configurare' ? a.stato : stato;
  await a.save();
  return { stato: a.stato, giorni };
}

/** Errore di autenticazione AdE rilevato in un invio o da webhook receipt-credentials. */
async function markAuthError(messaggio, { tenantId, now = new Date() } = {}) {
  const a = await getActive();
  if (a) {
    a.stato = 'errore_auth';
    a.ultimoErroreAuth = { at: now, messaggio: String(messaggio || '').slice(0, 500) };
    await a.save();
  }
  const tenant = tenantId ? await Tenant.findById(tenantId).lean() : null;
  await notify({
    livello: 'critico',
    tenantId,
    titolo: 'Errore di autenticazione AdE sugli scontrini',
    messaggio: `${tenant ? `Cliente ${tenant.denominazione || `${tenant.nome} ${tenant.cognome}`}: ` : ''}${messaggio || ''}. Gli invii sono in coda e ripartiranno dopo l'aggiornamento delle credenziali dell'incaricato.`,
    link: '/studio/incaricato',
    // una notifica per ora, per non sommergere lo studio
    chiave: `ade-auth:${now.toISOString().slice(0, 13)}`,
  });
}

module.exports = { getActive, create, updateCredentials, assignToTenant, computeExpiry, checkExpiry, markAuthError };
