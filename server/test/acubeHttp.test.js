const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const auth = require('../src/acube/auth');
const { createHttp } = require('../src/acube/http');
const { createGeneralApi } = require('../src/acube/general');
const { AcubeError } = require('../src/acube/errors');

function fakeJwt(expSecondsFromNow) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b({ alg: 'none' })}.${b({ exp: Math.floor(Date.now() / 1000) + expSecondsFromNow })}.x`;
}

async function startFake(handler) {
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    handler(req, res, body ? JSON.parse(body) : undefined);
  });
  await new Promise((r) => server.listen(0, r));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

test('login, cache del token e refresh automatico su 401', async () => {
  auth.clearCache();
  let logins = 0;
  let calls = 0;
  const { server, url } = await startFake((req, res, body) => {
    if (req.url === '/login') {
      logins += 1;
      assert.deepEqual(body, { email: 'studio@example.it', password: 'pw' });
      res.end(JSON.stringify({ token: fakeJwt(3600) }));
      return;
    }
    calls += 1;
    if (calls === 1) { res.statusCode = 401; res.end('{}'); return; }
    assert.match(req.headers.authorization, /^Bearer /);
    res.statusCode = 202;
    res.end(JSON.stringify({ uuid: 'abc' }));
  });
  const creds = { email: 'studio@example.it', password: 'pw' };
  const api = createGeneralApi(createHttp({ baseUrl: url, tokenProvider: ({ force }) => auth.getToken(creds, { force, loginUrl: url }) }));
  const r = await api.sendInvoice({ x: 1 });
  assert.equal(r.uuid, 'abc');
  assert.equal(logins, 2, 'un login iniziale + uno forzato dopo il 401');
  await auth.getToken(creds, { loginUrl: url });
  assert.equal(logins, 2, 'token in cache');
  server.close();
});

test('errori A-Cube: messaggio leggibile da ConstraintViolation', async () => {
  const { server, url } = await startFake((_req, res) => {
    res.statusCode = 422;
    res.setHeader('content-type', 'application/problem+json');
    res.end(JSON.stringify({ title: 'An error occurred', violations: [{ propertyPath: 'items[0].vat_rate_code', message: 'Valore non valido' }] }));
  });
  const api = createGeneralApi(createHttp({ baseUrl: url }));
  await assert.rejects(api.createReceipt({}), (e) => {
    assert.ok(e instanceof AcubeError);
    assert.equal(e.status, 422);
    assert.match(e.message, /items\[0\]\.vat_rate_code: Valore non valido/);
    return true;
  });
  server.close();
});

test('log invii: password e PIN delle credenziali AdE mai registrati', async () => {
  const logged = [];
  const { server, url } = await startFake((req, res, body) => {
    assert.equal(body.password, 'Segreta!2026');
    assert.equal(body.pin, '1234567890');
    res.statusCode = 204;
    res.end();
  });
  const api = createGeneralApi(createHttp({ baseUrl: url, onCall: (e) => logged.push(e) }));
  await api.setAppointeeCredentials('RSSMRA80A01G388X', { password: 'Segreta!2026', pin: '1234567890' }, { operation: 'appointee.credentials' });
  const dump = JSON.stringify(logged);
  assert.ok(!dump.includes('Segreta!2026'));
  assert.ok(!dump.includes('1234567890'));
  assert.equal(logged[0].request, '[omesso]');
  assert.equal(logged[0].operation, 'appointee.credentials');
  server.close();
});

test('log invii: chiavi segrete rimosse anche nelle risposte (certificato cassa MF1)', async () => {
  const logged = [];
  const { server, url } = await startFake((_req, res) => {
    res.statusCode = 201;
    res.end(JSON.stringify({ uuid: 'u', mtls_certificate: { pem: { certificate: 'CERT', private_key: 'KEY' }, pkcs12: 'P12', pkcs12_password: 'PW' } }));
  });
  const { createMf1Api } = require('../src/acube/mf1');
  const api = createMf1Api(createHttp({ baseUrl: url, onCall: (e) => logged.push(e) }));
  const r = await api.createCashRegister({ pemSerialNumber: 'ABCD-123456', name: 'Cassa 1' });
  assert.equal(r.mtls_certificate.pem.private_key, 'KEY', 'il chiamante riceve i dati');
  const dump = JSON.stringify(logged);
  for (const s of ['"CERT"', '"KEY"', '"P12"', '"PW"']) assert.ok(!dump.includes(s), `${s} nel log`);
  server.close();
});

test('collection Hydra normalizzate in array', async () => {
  const { server, url } = await startFake((req, res) => {
    assert.match(req.url, /business_registry_configuration\.fiscal_id=0123/);
    res.end(JSON.stringify({ 'hydra:member': [{ uuid: 'a' }, { uuid: 'b' }], 'hydra:totalItems': 2 }));
  });
  const api = createGeneralApi(createHttp({ baseUrl: url }));
  const list = await api.listReceipts({ 'business_registry_configuration.fiscal_id': '0123', page: 1 });
  assert.deepEqual(list.map((x) => x.uuid), ['a', 'b']);
  server.close();
});
