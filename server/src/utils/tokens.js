/** Token per i link pubblici (servizio, preventivo): si salva solo l'hash SHA-256. */
const crypto = require('crypto');

const newToken = () => crypto.randomBytes(24).toString('base64url');
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const isTokenShape = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{20,64}$/.test(t);

module.exports = { newToken, hashToken, isTokenShape };
