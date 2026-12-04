/** Notifiche in console + email allo studio per gli eventi critici. */
const Notification = require('../models/Notification');
const { env } = require('../config/env');

let transporter;
function mailer() {
  if (!env.SMTP.host) return null;
  if (!transporter) {
    const nodemailer = require('nodemailer');
    transporter = nodemailer.createTransport({
      host: env.SMTP.host, port: env.SMTP.port, secure: env.SMTP.port === 465,
      auth: env.SMTP.user ? { user: env.SMTP.user, pass: env.SMTP.password } : undefined,
    });
  }
  return transporter;
}

/**
 * @param {object} n { titolo, messaggio, livello, tenantId, destinatario, chiave, link, email, emailTo }
 * `emailTo`: per le notifiche al cliente NCC (destinatario "tenant"), indirizzo a cui inviarle.
 * Con `chiave` la notifica è creata una sola volta (deduplica).
 */
async function notify(n) {
  if (n.chiave) {
    const existing = await Notification.findOne({ chiave: n.chiave });
    if (existing) return existing;
  }
  const doc = await Notification.create({
    destinatario: n.destinatario || 'studio',
    tenantId: n.tenantId,
    livello: n.livello || 'info',
    titolo: n.titolo,
    messaggio: n.messaggio,
    link: n.link,
    chiave: n.chiave,
  });
  if ((n.destinatario || 'studio') === 'tenant' && n.emailTo) {
    await sendEmail({ to: n.emailTo, subject: n.titolo, text: `${n.messaggio || ''}\n\n${n.link ? `${env.CLIENT_ORIGIN}${n.link}` : ''}` });
    return doc;
  }
  const sendMail = n.email ?? (n.livello === 'critico' || n.livello === 'avviso');
  const t = sendMail && (n.destinatario || 'studio') === 'studio' && env.STUDIO_ALERT_EMAILS.length ? mailer() : null;
  if (t) {
    t.sendMail({
      from: env.SMTP.from,
      to: env.STUDIO_ALERT_EMAILS.join(','),
      subject: `[Gestionale NCC] ${n.titolo}`,
      text: `${n.messaggio || ''}\n\n${n.link ? `${env.CLIENT_ORIGIN}${n.link}` : ''}`,
    }).catch((e) => console.error('Invio email di notifica fallito:', e.message));
  }
  return doc;
}

/** Email generica (servizi, preventivi): se SMTP non è configurato restituisce false. */
async function sendEmail({ to, subject, text }) {
  const t = mailer();
  if (!t || !to) return false;
  try {
    await t.sendMail({ from: env.SMTP.from, to, subject: `[Gestionale NCC] ${subject}`, text });
    return true;
  } catch (e) {
    console.error('Invio email fallito:', e.message);
    return false;
  }
}

module.exports = { notify, sendEmail };
