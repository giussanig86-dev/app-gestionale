/**
 * Cifratura applicativa AES-256-GCM per i segreti che dobbiamo conservare
 * (chiavi private mTLS, PKCS#12, password del merchant e dei cassieri MF1).
 *
 * Le credenziali AdE (password e PIN dell'incaricato) NON passano mai da qui:
 * vengono inoltrate ad A-Cube e scartate (vedi services/appointee.js).
 *
 * Formato: v1:<iv>:<authTag>:<ciphertext> (hex). Il prefisso di versione permette
 * la rotazione della chiave o il passaggio a un KMS/vault esterno.
 */
const crypto = require('crypto');
const { env } = require('./env');

const PREFIX = 'v1';

function key() {
  if (!/^[0-9a-f]{64}$/i.test(env.ENCRYPTION_KEY)) throw new Error('ENCRYPTION_KEY non configurata');
  return Buffer.from(env.ENCRYPTION_KEY, 'hex');
}

function encrypt(plain) {
  if (plain === undefined || plain === null || plain === '') return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return [PREFIX, iv.toString('hex'), cipher.getAuthTag().toString('hex'), enc.toString('hex')].join(':');
}

function decrypt(payload) {
  if (!payload) return payload;
  const [v, iv, tag, data] = String(payload).split(':');
  if (v !== PREFIX || !iv || !tag || data === undefined) throw new Error('Formato cifrato non riconosciuto');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'hex')), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt };
