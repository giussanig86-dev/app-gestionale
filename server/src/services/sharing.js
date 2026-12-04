/**
 * Invio del servizio all'autista o al fornitore con un link personale (WhatsApp, Telegram, email
 * o copia). Il link apre una pagina pubblica con i dati del servizio, registra l'apertura
 * e permette di confermare o rifiutare. Si salva solo l'hash del token.
 */
const Ride = require('../models/Ride');
const Tenant = require('../models/Tenant');
const AppError = require('../utils/AppError');
const { env } = require('../config/env');
const { newToken, hashToken, isTokenShape } = require('../utils/tokens');
const { sendEmail, notify } = require('./notifications');

const VALIDITA_ORE_DOPO = 48;

function messaggio(ride, tenant, url, { compenso } = {}) {
  const quando = new Date(ride.inizio).toLocaleString('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'full', timeStyle: 'short' });
  return [
    `Servizio ${tenant.ragioneSociale || ''}`.trim(),
    quando,
    `${ride.partenza || '?'} → ${ride.arrivo || '?'}`,
    ride.passeggeri ? `${ride.passeggeri} passeggeri` : null,
    ride.trasporto?.numero ? `${ride.trasporto.tipo || 'volo'} ${ride.trasporto.numero}` : null,
    compenso != null ? `Compenso ${compenso.toFixed(2)} €` : null,
    `Dettagli e conferma: ${url}`,
  ].filter(Boolean).join('\n');
}

/** Link "deep" per i canali (niente API di WhatsApp/Telegram: si apre l'app con il testo). */
function channelLinks(text, { telefono, email, subject }) {
  const t = encodeURIComponent(text);
  const phone = String(telefono || '').replace(/[^\d]/g, '').replace(/^00/, '');
  const intl = phone && !phone.startsWith('39') && phone.length <= 10 ? `39${phone}` : phone;
  return {
    whatsapp: `https://wa.me/${intl || ''}?text=${t}`,
    telegram: `https://t.me/share/url?url=${encodeURIComponent(text.split('\n').pop().replace(/^.*?: /, ''))}&text=${t}`,
    email: `mailto:${email || ''}?subject=${encodeURIComponent(subject)}&body=${t}`,
  };
}

async function share(tenantId, rideId, { destinatario = 'autista', canale = 'link', telefono, email } = {}) {
  const ride = await Ride.findOne({ _id: rideId, tenantId }).populate('driverId', 'nome cognome email').populate('affidamento.supplierId');
  if (!ride) throw new AppError('Corsa non trovata', 404);
  if (['chiusa', 'annullata'].includes(ride.stato)) throw new AppError('Servizio già chiuso o annullato', 409);
  if (destinatario === 'fornitore' && !ride.affidamento?.supplierId) throw new AppError('Prima affida la corsa a un fornitore', 409);
  const tenant = await Tenant.findById(tenantId);
  const token = newToken();
  const url = `${env.CLIENT_ORIGIN}/s/${token}`;
  const sup = ride.affidamento?.supplierId;
  const to = destinatario === 'fornitore'
    ? { telefono: telefono || sup?.telefono, email: email || sup?.email }
    : { telefono, email: email || ride.driverId?.email };
  const text = messaggio(ride, tenant, url, destinatario === 'fornitore' ? { compenso: ride.affidamento.compenso } : {});
  const subject = `Servizio del ${new Date(ride.inizio).toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' })}`;
  let emailInviata = false;
  if (canale === 'email') {
    if (!to.email) throw new AppError('Indirizzo email mancante', 422);
    emailInviata = await sendEmail({ to: to.email, subject, text });
  }
  ride.condivisioni.push({
    tokenHash: hashToken(token), destinatario, canale,
    inviatoA: canale === 'email' ? to.email : to.telefono || undefined,
    inviatoAt: new Date(),
    scadeAt: new Date(new Date(ride.inizio).getTime() + VALIDITA_ORE_DOPO * 3600000),
  });
  await ride.save();
  return { url, testo: text, link: channelLinks(text, { ...to, subject }), emailInviata };
}

async function findByToken(token) {
  if (!isTokenShape(token)) throw new AppError('Link non valido', 404);
  const h = hashToken(token);
  const ride = await Ride.findOne({ 'condivisioni.tokenHash': h })
    .populate('vehicleId', 'targa marcaModello licenza').populate('driverId', 'nome cognome').populate('customerId', 'tipo denominazione');
  const c = ride?.condivisioni.find((x) => x.tokenHash === h);
  if (!ride || !c) throw new AppError('Link non valido', 404);
  if (c.scadeAt && c.scadeAt < new Date()) throw new AppError('Link scaduto', 410);
  return { ride, c };
}

/** Dati mostrati dalla pagina pubblica: niente prezzi al cliente, compenso solo al fornitore. */
async function publicView(token) {
  const { ride, c } = await findByToken(token);
  if (!c.apertoAt) c.apertoAt = new Date();
  c.aperture = (c.aperture || 0) + 1;
  await ride.save();
  const tenant = await Tenant.findById(ride.tenantId).lean({ virtuals: true });
  return {
    destinatario: c.destinatario,
    confermatoAt: c.confermatoAt,
    rifiutatoAt: c.rifiutatoAt,
    vettore: {
      ragioneSociale: tenant.denominazione || [tenant.nome, tenant.cognome].filter(Boolean).join(' '),
      partitaIva: tenant.partitaIva,
      sede: tenant.sede ? `${tenant.sede.via || ''} ${tenant.sede.civico || ''}, ${tenant.sede.cap || ''} ${tenant.sede.comune || ''}`.trim() : undefined,
      telefono: tenant.telefono,
    },
    servizio: {
      stato: ride.stato,
      inizio: ride.inizio,
      partenza: ride.partenza,
      arrivo: ride.arrivo,
      km: ride.km,
      passeggeri: ride.passeggeri,
      riferimentoPasseggero: ride.riferimentoPasseggero,
      note: ride.note,
      tipoServizio: ride.tipoServizio,
      committente: ride.customerId?.tipo === 'b2b' ? ride.customerId.denominazione : undefined,
      trasporto: ride.trasporto?.numero ? ride.trasporto : undefined,
      veicolo: c.destinatario === 'autista' && ride.vehicleId
        ? { targa: ride.vehicleId.targa, modello: ride.vehicleId.marcaModello, licenza: ride.vehicleId.licenza } : undefined,
      autista: c.destinatario === 'autista' && ride.driverId ? `${ride.driverId.nome || ''} ${ride.driverId.cognome || ''}`.trim() : undefined,
      compenso: c.destinatario === 'fornitore' ? ride.affidamento?.compenso : undefined,
    },
  };
}

async function respond(token, { esito, nota } = {}) {
  if (!['conferma', 'rifiuta'].includes(esito)) throw new AppError('Esito non valido', 400);
  const { ride, c } = await findByToken(token);
  if (['chiusa', 'annullata'].includes(ride.stato)) throw new AppError('Servizio non più attivo', 409);
  if (esito === 'conferma') { c.confermatoAt = new Date(); c.rifiutatoAt = undefined; } else { c.rifiutatoAt = new Date(); c.confermatoAt = undefined; }
  c.nota = nota ? String(nota).slice(0, 300) : undefined;
  if (c.destinatario === 'autista' && esito === 'conferma') ride.accettataAt = ride.accettataAt || new Date();
  if (c.destinatario === 'fornitore' && ride.affidamento) {
    ride.affidamento.stato = esito === 'conferma' ? 'accettato' : 'rifiutato';
    ride.affidamento.at = new Date();
    if (esito === 'rifiuta' && !ride.driverId) ride.stato = 'prenotata';
  }
  await ride.save();
  await notify({
    destinatario: 'tenant', tenantId: ride.tenantId, livello: esito === 'conferma' ? 'info' : 'avviso',
    titolo: `Servizio ${esito === 'conferma' ? 'confermato' : 'rifiutato'} da ${c.destinatario}`,
    messaggio: `${new Date(ride.inizio).toLocaleString('it-IT', { timeZone: 'Europe/Rome' })} ${ride.partenza || ''} → ${ride.arrivo || ''}${c.nota ? ` · ${c.nota}` : ''}`,
    link: '/app/planning',
  });
  return { ok: true, esito };
}

module.exports = { share, publicView, respond, messaggio, channelLinks };
