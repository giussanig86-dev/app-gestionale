/** MF2 (lato erogatore, art. 24): merchant, ATECO, PEM, configurazione, eventi. Bearer dello studio. */
const E = require('./endpoints').mf2;
const { members } = require('./http');

/** Regex della password merchant dallo schema MF2 (min 10, maiuscola, minuscola, cifra, simbolo). */
const MERCHANT_PASSWORD_RE = /^((?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[!@#$%^&*])(?=.{10,}).*)$/;

function createMf2Api(http) {
  return {
    createMerchant: (body, ctx) => {
      if (!MERCHANT_PASSWORD_RE.test(body.password || '')) {
        throw new Error('Password merchant non conforme: almeno 10 caratteri con maiuscola, minuscola, cifra e simbolo (!@#$%^&*)');
      }
      return http.post(E.merchants, body, { context: ctx, logBody: true });
    },
    getMerchant: (uuid, ctx) => http.get(E.merchant(uuid), { context: ctx }),
    updateMerchant: (uuid, body, ctx) => http.put(E.merchant(uuid), body, { context: ctx }),
    getAtecoCodes: (uuid, ctx) => http.get(E.merchantAteco(uuid), { context: ctx }),
    /** Lo schema richiede da 2 a 5 codici (minItems 2): vedi domanda aperta n. 4. */
    setAtecoCodes: (uuid, codes, ctx) => http.put(E.merchantAteco(uuid), { ateco_codes: codes }, { context: ctx }),
    listMerchantPems: (uuid, ctx) => http.get(E.merchantPems(uuid), { context: ctx }).then(members),
    /** → { serial_number, registration_key } */
    createPem: (body, ctx) => http.post(E.pems, body, { context: ctx }),
    getPem: (serial, ctx) => http.get(E.pem(serial), { context: ctx }),
    /** Tutti i campi sono obbligatori. Cambiare formato cancella il logo. */
    setPemConfiguration: (serial, cfg, ctx) => http.put(E.pemConfiguration(serial), cfg, { context: ctx }),
    uploadPemLogo: (serial, pngBuffer, ctx) =>
      http.request('PUT', E.pemLogo(serial), { body: pngBuffer, headers: { 'Content-Type': 'image/png' }, context: ctx }),
    discardPem: (serial, ctx) => http.post(E.pemDiscard(serial), {}, { context: ctx }),
    listEmergencyReports: (serial, ctx) => http.get(E.emergencyReports(serial), { context: ctx }).then(members),
    createEmergencyReport: (serial, body, ctx) => http.post(E.emergencyReports(serial), body, { context: ctx }),
    listDeviceEvents: (query, ctx) => http.get(E.deviceEvents, { query, context: ctx }).then(members),
    listDeviceEventTransmissions: (query, ctx) => http.get(E.deviceEventTransmissions, { query, context: ctx }).then(members),
    listInactivityPeriods: (query, ctx) => http.get(E.inactivityPeriods, { query, context: ctx }).then(members),
  };
}

module.exports = { createMf2Api, MERCHANT_PASSWORD_RE };
