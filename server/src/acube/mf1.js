/**
 * MF1 (operatività di cassa, art. 24).
 *  - operazioni gestionali (cassieri, casse, attivazione e chiusura PEM): solo Bearer;
 *  - operazioni fiscali (emissione, annullo, reso, eventi, SWID): Bearer + mTLS con il
 *    certificato della cassa → si usa `forCashRegister(cert)`.
 */
const E = require('./endpoints').mf1;
const { members } = require('./http');

function createMf1Api(http) {
  return {
    createCashier: (body, ctx) => http.post(E.cashiers, body, { context: ctx }),
    /** → { uuid, mtls_certificate: { pem: { certificate, private_key }, pkcs12, pkcs12_password } } */
    createCashRegister: ({ pemSerialNumber, name }, ctx) =>
      http.post(E.cashRegisters, { pem_serial_number: pemSerialNumber, name }, { context: ctx }),
    listCashRegisters: (ctx) => http.get(E.cashRegisters, { context: ctx }).then(members),
    listPems: (ctx) => http.get(E.pems, { context: ctx }).then(members),
    getPem: (serial, ctx) => http.get(E.pem(serial), { context: ctx }),
    /** Richiede il certificato all'AdE. registration_key obbligatoria per i PEM cloud. */
    activatePem: (serial, registrationKey, ctx) =>
      http.post(E.pemActivation(serial), { registration_key: registrationKey }, { context: ctx }),
    /** Chiusura giornaliera (altrimenti automatica 24 h dopo il primo documento). */
    closeJournal: (serial, ctx) => http.post(E.pemClose(serial), undefined, { context: ctx }),
  };
}

/** API fiscali in mTLS: `http` deve essere creato con il dispatcher della cassa. */
function createMf1FiscalApi(http) {
  return {
    issueReceipt: (body, ctx) => http.post(E.receipts, body, { context: ctx }),
    getReceipt: (uuid, ctx) => http.get(E.receipt(uuid), { context: ctx }),
    getReturnData: (uuid, ctx) => http.get(E.receiptReturnData(uuid), { context: ctx }),
    voidReceipt: (body, ctx) => http.post(E.void, body, { context: ctx }),
    voidViaDifferentDevice: (body, ctx) => http.post(E.voidViaDifferentDevice, body, { context: ctx }),
    voidWithProof: (body, ctx) => http.post(E.voidWithProof, body, { context: ctx }),
    returnReceipt: (body, ctx) => http.post(E.return, body, { context: ctx }),
    returnViaDifferentDevice: (body, ctx) => http.post(E.returnViaDifferentDevice, body, { context: ctx }),
    returnWithProof: (body, ctx) => http.post(E.returnWithProof, body, { context: ctx }),
    listPemReceipts: (serial, query, ctx) => http.get(E.pemReceipts(serial), { query, context: ctx }).then(members),
    listPemDeviceEvents: (serial, query, ctx) => http.get(E.pemDeviceEvents(serial), { query, context: ctx }).then(members),
    getSwid: (serial, ctx) => http.get(E.pemSwid(serial), { context: ctx }),
    openInactivityPeriod: (serial, body, ctx) => http.post(E.pemInactivityPeriod(serial), body, { context: ctx }),
  };
}

module.exports = { createMf1Api, createMf1FiscalApi };
