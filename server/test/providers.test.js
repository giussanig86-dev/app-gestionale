const test = require('node:test');
const assert = require('node:assert/strict');
const { getReceiptProvider, WebAdeProvider, Art24Provider } = require('../src/providers');
const { buildLines } = require('../src/fiscal/lines');
const F = require('./fixtures');

const lines = buildLines({ ride: F.rideExtra, tenant: F.tenantSemplificato, rules: F.rules });

test('factory: il flag corrispettiviMode sceglie il binario', () => {
  assert.ok(getReceiptProvider({ corrispettiviMode: 'web' }, { generalApi: {} }) instanceof WebAdeProvider);
  assert.ok(getReceiptProvider({ corrispettiviMode: 'art24' }, { cashRegisterResolver: async () => ({}) }) instanceof Art24Provider);
  assert.throws(() => getReceiptProvider({ corrispettiviMode: 'xyz' }));
});

test('binario A: emissione asincrona, stato normalizzato', async () => {
  const calls = [];
  const api = {
    createReceipt: async (body) => { calls.push(body); return { uuid: 'r1', status: 'new' }; },
    getReceipt: async () => ({ uuid: 'r1', status: 'ready', document_number: '0001-0042', transaction_id: 't' }),
    voidReceipt: async (uuid) => { calls.push(['void', uuid]); },
  };
  const p = new WebAdeProvider(api);
  const r = await p.issue({ tenant: F.tenantSemplificato, lines, metodoPagamento: 'carta' });
  assert.equal(r.stato, 'in_invio');
  assert.equal(calls[0].fiscal_id, F.tenantSemplificato.partitaIva);
  const doc = { acube: { uuid: 'r1' } };
  const ref = await p.refresh({ tenant: F.tenantSemplificato, document: doc });
  assert.equal(ref.stato, 'inviato');
  assert.equal(ref.documentNumber, '0001-0042');
  assert.equal((await p.void({ tenant: F.tenantSemplificato, document: doc })).stato, 'annullato');
});

test('binario A: scontrino fallito → errore con codice', async () => {
  const p = new WebAdeProvider({ createReceipt: async () => ({ uuid: 'r2', status: 'failed', error_code: 'AUTH', error_message: 'Credenziali scadute' }) });
  const r = await p.issue({ tenant: F.tenantSemplificato, lines, metodoPagamento: 'contanti' });
  assert.equal(r.stato, 'errore');
  assert.equal(r.errore.messaggio, 'Credenziali scadute');
});

test('binario B: emissione sincrona con la cassa dell\'autista, annullo e reso', async () => {
  const calls = [];
  const api = {
    issueReceipt: async (body) => { calls.push(['issue', body]); return { uuid: 'm1', type: 'sale', status: 'ready', document_number: '0001-0001', document_datetime: '2026-12-04T10:00:00', is_voidable: true, is_returnable: true, pdf_url: 'https://x/pdf' }; },
    voidReceipt: async (body) => { calls.push(['void', body]); return { uuid: 'm2', type: 'void', status: 'ready', document_number: '0001-0002', document_datetime: 'x' }; },
    voidViaDifferentDevice: async (body) => { calls.push(['voidDiff', body]); return { uuid: 'm3', status: 'ready', document_number: '0001-0003' }; },
    returnReceipt: async (body) => { calls.push(['return', body]); return { uuid: 'm4', type: 'return', status: 'ready', document_number: '0001-0004' }; },
  };
  const cashRegister = { _id: 'cr1', pemSerial: 'ABCD-123456' };
  const p = new Art24Provider(async () => ({ api, cashRegister }));
  const r = await p.issue({ tenant: F.tenantSemplificato, lines, metodoPagamento: 'contanti' });
  assert.equal(r.stato, 'inviato');
  assert.equal(r.documentNumber, '0001-0001');
  assert.equal(r.pemSerial, 'ABCD-123456');
  assert.equal(calls[0][1].items[0].vat_rate_code, '10.00');

  const doc = { acube: { uuid: 'm1', documentNumber: '0001-0001', pemSerial: 'ABCD-123456', documentDate: '2026-12-04T10:00:00' }, righe: lines, metodoPagamento: 'contanti' };
  await p.void({ tenant: F.tenantSemplificato, document: doc });
  assert.deepEqual(calls[1], ['void', { document_number: '0001-0001' }]);

  await p.void({ tenant: F.tenantSemplificato, document: { ...doc, acube: { ...doc.acube, pemSerial: 'ZZZZ-999999' } } });
  assert.equal(calls[2][0], 'voidDiff', 'documento di un altro PEM');
  assert.equal(calls[2][1].device_id, 'ZZZZ-999999');

  const ret = await p.refund({ tenant: F.tenantSemplificato, document: doc, items: [{ id: '1', quantity: 1 }] });
  assert.deepEqual(calls[3][1], { document_number: '0001-0001', items: [{ id: 1, quantity: '1.00' }] });
  assert.equal(ret.documentNumber, '0001-0004');
});
