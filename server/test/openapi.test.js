/**
 * Openapi (fornitore alternativo ad A-Cube): payload validati contro docs/openapi/openapi-invoice-it.json,
 * fornitore scontrini, XML FatturaPA, stati, avvisi su store/wallet e callback.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { requestValidator, schemaValidator } = require('./helpers/openapi');
const F = require('./fixtures');
const { buildLines } = require('../src/fiscal/lines');
const { buildInvoice } = require('../src/fiscal/invoiceBuilder');
const { buildOpenapiEReceipt, openapiPaymentsCents, cashRounding } = require('../src/fiscal/receiptBuilder');
const { toFatturaXml, progressivo } = require('../src/fiscal/fatturaXml');
const { fromOpenapiInvoice, OPENAPI_ERECEIPT } = require('../src/fiscal/status');
const { classify } = require('../src/fiscal/errorClassifier');
const { getReceiptProvider, providerForDocument, receiptChannel, OpenapiEReceiptProvider, WebAdeProvider, Art24Provider } = require('../src/providers');
const { createHttp } = require('../src/acube/http');
const { createOpenapiApi } = require('../src/openapi/api');
const { OpenapiError } = require('../src/openapi/errors');
const openapiStore = require('../src/services/openapiStore');
const { parseOpenapi, openapiRiepilogo } = require('../src/services/webhooks');
const { openapiSignals, computeStatus } = require('../src/services/consoleStatus');
const { requiredSteps, STEPS_OPENAPI } = require('../src/services/onboarding');
const { toCents } = require('../src/utils/money');

const SPEC = 'openapi-invoice-it.json';
const tenant = { ...F.tenantSemplificato, email: 'ncc@example.it', fornitore: 'openapi', openapi: { storeId: 'st1' } };
const linesExtra = buildLines({ ride: F.rideExtra, tenant: F.tenantSemplificato, rules: F.rules });
const linesForf = buildLines({ ride: F.rideExtra, tenant: F.tenantForfettario, rules: F.rules });

// Il corpo di POST /IT-e-receipts è oneOf [POSTEReceipt, POSTEReceiptProof, POSTEReceiptDifferentPem], ma
// POSTEReceiptProof ha gli stessi obbligatori di POSTEReceipt (proof è facoltativo): ogni vendita valida
// soddisfa entrambi e il oneOf "stretto" non può passare. Si valida quindi contro POSTEReceipt.
const validReceipt = schemaValidator(SPEC, 'POSTEReceipt');

function assertValid(result) {
  assert.ok(result.ok, result.errors.join('\n'));
}

// ── Scontrino E-Receipts ──────────────────────────────────────────────

test('E-Receipt: pagamento elettronico, valido per la specifica e in quadratura', () => {
  const body = buildOpenapiEReceipt({ tenant, lines: linesExtra, metodoPagamento: 'carta', storeId: 'st1', crId: 'cr1', cashierId: 'ca1' });
  assertValid(validReceipt(body));
  // non deve essere scambiato per un reso/annullo da altro dispositivo (type sale)
  assert.equal(schemaValidator(SPEC, 'POSTEReceiptDifferentPem')(body).ok, false);
  // e non porta "proof", che lo farebbe trattare come vendita con prova d'acquisto
  assert.equal(body.proof, undefined);
  assert.equal(body.fiscal_id, '01234567890');
  assert.equal(body.type, 'sale');
  assert.deepEqual(body.items.map((i) => i.id), [1, 2, 3]);
  assert.equal(body.items[0].vat_rate_code, '10.00');
  assert.equal(body.items[0].type, 'service');
  const total = linesExtra.reduce((s, l) => s + toCents(l.lordo), 0);
  assert.equal(openapiPaymentsCents(body), total);
  assert.equal(body.electronic_payment_amount, (total / 100).toFixed(2));
});

test('E-Receipt: forfettario con natura N2 e corsa da incassare', () => {
  const body = buildOpenapiEReceipt({ tenant, lines: linesForf, metodoPagamento: 'da_incassare' });
  assertValid(validReceipt(body));
  assert.ok(body.items.every((i) => i.vat_rate_code === 'N2'));
  assert.equal(openapiPaymentsCents(body), linesForf.reduce((s, l) => s + toCents(l.lordo), 0));
  assert.ok(body.services_uncollected_amount);
  assert.equal(body.store_id, undefined);
});

test('E-Receipt: contanti con arrotondamento ai 5 centesimi', () => {
  assert.deepEqual(cashRounding(1002), { cash: 1000, roundingUp: 0, roundingDown: 2 });
  assert.deepEqual(cashRounding(1003), { cash: 1005, roundingUp: 2, roundingDown: 0 });
  assert.deepEqual(cashRounding(1850), { cash: 1850, roundingUp: 0, roundingDown: 0 });
  const lines = [{ descrizione: 'Corsa urbana', quantita: 1, lordo: 18.53, imponibile: 16.85, imposta: 1.68, aliquota: 10 }];
  const body = buildOpenapiEReceipt({ tenant, lines, metodoPagamento: 'contanti' });
  assertValid(validReceipt(body));
  assert.equal(body.cash_payment_amount, '18.55');
  assert.equal(body.rounding_up, '0.02');
  assert.equal(openapiPaymentsCents(body), 1853);
  const exact = buildOpenapiEReceipt({ tenant, lines, metodoPagamento: 'contanti', arrotondaContanti: false });
  assert.equal(exact.cash_payment_amount, '18.53');
  assert.equal(exact.rounding_up, undefined);
});

test('E-Receipt: reso (PATCH) e codice fiscale del cliente', async () => {
  const validReturn = requestValidator(SPEC, 'patch', '/IT-e-receipts/{id}');
  const calls = [];
  const api = { returnEReceipt: async (id, body) => { calls.push([id, body]); return { id: 'r2', type: 'return', status: 'sent', document_number: '0001-0002' }; } };
  const p = new OpenapiEReceiptProvider({ api });
  const r = await p.refund({ tenant, document: { _id: 'd1', acube: { uuid: 'r1' } }, items: [{ id: '2', quantity: 1 }] });
  assert.deepEqual(calls[0], ['r1', { items: [{ id: 2, quantity: '1.00' }] }]);
  assertValid(validReturn(calls[0][1]));
  assert.equal(r.stato, 'inviato');
  const withCf = buildOpenapiEReceipt({ tenant, lines: linesExtra, metodoPagamento: 'carta', codiceFiscaleCliente: 'BNCNNA85M41F205Y', codiceLotteria: 'ABCDEFGH' });
  assert.equal(withCf.customer_tax_code, 'BNCNNA85M41F205Y');
  assert.equal(withCf.lottery_code, undefined);
  assertValid(validReceipt(withCf));
});

// ── Fornitore ─────────────────────────────────────────────────────────

test('factory: il fornitore openapi prevale sul binario A-Cube', () => {
  const deps = { openapiApi: {}, openapiTargetResolver: async () => ({}), generalApi: {}, cashRegisterResolver: async () => ({}) };
  assert.ok(getReceiptProvider({ fornitore: 'openapi', corrispettiviMode: 'art24' }, deps) instanceof OpenapiEReceiptProvider);
  assert.ok(getReceiptProvider({ fornitore: 'acube', corrispettiviMode: 'web' }, deps) instanceof WebAdeProvider);
  assert.ok(getReceiptProvider({ corrispettiviMode: 'art24' }, deps) instanceof Art24Provider);
  // annulli e resi seguono il canale di emissione, non il fornitore attuale
  assert.ok(providerForDocument({ fornitore: 'acube', corrispettiviMode: 'web' }, { canale: 'openapi' }, deps) instanceof OpenapiEReceiptProvider);
  assert.ok(providerForDocument({ fornitore: 'openapi' }, { canale: 'art24' }, deps) instanceof Art24Provider);
  assert.ok(providerForDocument({ fornitore: 'openapi' }, { canale: 'web_ade' }, deps) instanceof WebAdeProvider);
  assert.equal(receiptChannel({ fornitore: 'openapi', corrispettiviMode: 'art24' }), 'openapi');
  assert.equal(receiptChannel({ corrispettiviMode: 'art24' }), 'art24');
  assert.equal(receiptChannel({}), 'web_ade');
});

test('provider: emissione sincrona con cassa e cassiere dell\'autista', async () => {
  const calls = [];
  const api = {
    createEReceipt: async (body) => { calls.push(body); return { id: 'e1', status: 'sent', document_number: '0001-0001', document_date: '2026-12-04T10:00:00Z', total_amount: 125.4 }; },
    voidEReceipt: async (id) => { calls.push(['void', id]); return { id: 'e2', type: 'void', status: 'sent' }; },
    getEReceipt: async () => ({ id: 'e1', status: 'voided' }),
  };
  const cashRegister = { _id: 'cr-db', pemSerial: 'PEM-1' };
  const p = new OpenapiEReceiptProvider({ api, resolveTarget: async () => ({ storeId: 'st1', crId: 'cr1', cashierId: 'ca1', cashRegister }) });
  const r = await p.issue({ tenant, lines: linesExtra, metodoPagamento: 'carta' });
  assert.equal(r.uuid, 'e1');
  assert.equal(r.stato, 'inviato');
  assert.equal(r.documentNumber, '0001-0001');
  assert.equal(r.cashRegisterId, 'cr-db');
  assert.equal(calls[0].cr_id, 'cr1');
  assert.equal(calls[0].cashier_id, 'ca1');
  assertValid(validReceipt(calls[0]));
  const v = await p.void({ tenant, document: { acube: { uuid: 'e1' } } });
  assert.equal(v.stato, 'annullato');
  assert.equal((await p.refresh({ tenant, document: { acube: { uuid: 'e1' } } })).stato, 'annullato');
});

test('provider: sessione aperta da oltre 24 ore → chiusura e un nuovo tentativo', async () => {
  let n = 0;
  const actions = [];
  const api = {
    createEReceipt: async () => {
      n += 1;
      if (n === 1) throw new OpenapiError({ status: 400, method: 'POST', path: '/IT-e-receipts', body: { success: false, message: 'Cash session open for more than 24 hours: daily closure required', error: 400 } });
      return { id: 'e9', status: 'sent', document_number: '0002-0001' };
    },
    storeAction: async (storeId, action) => { actions.push([storeId, action]); return { success: true }; },
  };
  const p = new OpenapiEReceiptProvider({ api, resolveTarget: async () => ({ storeId: 'st1' }) });
  const r = await p.issue({ tenant, lines: linesExtra, metodoPagamento: 'carta' });
  assert.equal(r.uuid, 'e9');
  assert.deepEqual(actions, [['st1', 'close']]);

  // un errore diverso non provoca chiusure
  const api2 = { createEReceipt: async () => { throw new OpenapiError({ status: 400, method: 'POST', path: '/IT-e-receipts', body: { message: 'payments do not match items total', error: 400 } }); }, storeAction: async () => assert.fail('non deve chiudere') };
  await assert.rejects(new OpenapiEReceiptProvider({ api: api2, resolveTarget: async () => ({ storeId: 'st1' }) }).issue({ tenant, lines: linesExtra, metodoPagamento: 'carta' }), /payments/);
});

test('provider: dopo un errore di rete ritrova lo scontrino già emesso', async () => {
  const created = new Date('2026-12-04T10:00:00Z');
  let query;
  const api = {
    listEReceipts: async (q) => {
      query = q;
      return [
        { id: 'old', status: 'sent', total_amount: 125.4, created_at: '2026-12-04T08:00:00Z' },
        { id: 'used', status: 'sent', total_amount: 125.4, created_at: '2026-12-04T10:00:05Z' },
        { id: 'other', status: 'sent', total_amount: 50, created_at: '2026-12-04T10:00:06Z' },
        { id: 'hit', status: 'sent', total_amount: 125.4, created_at: '2026-12-04T10:00:07Z', document_number: '0001-0010' },
      ];
    },
  };
  const p = new OpenapiEReceiptProvider({ api });
  const r = await p.findOrphan({ tenant, document: { _id: 'd', createdAt: created, totale: 125.4 }, usedIds: new Set(['used']) });
  assert.equal(r.uuid, 'hit');
  assert.equal(r.documentNumber, '0001-0010');
  assert.equal(query.created_at, '2026-12-04');
  assert.equal(query.type, 'sale');
});

// ── Client HTTP ───────────────────────────────────────────────────────

function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const r = responses.shift();
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      headers: { get: () => r.contentType || 'application/json' },
      text: async () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)),
      arrayBuffer: async () => Buffer.from(r.body || ''),
    };
  };
  fn.calls = calls;
  return fn;
}

test('client: busta {data, success}, errori con codice Openapi, XML e PDF', async () => {
  const fetchImpl = fakeFetch([
    { status: 200, body: { data: { id: 'e1', status: 'sent' }, success: true, message: '', error: null } },
    { status: 402, body: { data: null, success: false, message: 'Insufficient credit', error: 610 } },
    { status: 200, body: { data: { id: 'i1', state: 'NEW' }, success: true } },
    { status: 200, body: '%PDF-1.4', contentType: 'application/pdf' },
    { status: 200, body: { data: null, success: false, message: 'e_receipts disabled', error: 338 } },
  ]);
  const logs = [];
  const http = createHttp({ baseUrl: 'https://test.invoice.openapi.com', tokenProvider: () => 'tok', fetchImpl, errorClass: OpenapiError, retryOn401: false, onCall: (e) => logs.push(e) });
  const api = createOpenapiApi(http);

  assert.deepEqual(await api.createEReceipt({ fiscal_id: 'x', items: [] }, { operation: 'op' }), { id: 'e1', status: 'sent' });
  assert.equal(fetchImpl.calls[0].init.headers.Authorization, 'Bearer tok');
  assert.equal(fetchImpl.calls[0].url, 'https://test.invoice.openapi.com/IT-e-receipts');

  const err = await api.renewStore('st1', { active: true, years: 1 }).catch((e) => e);
  assert.ok(err instanceof OpenapiError);
  assert.equal(err.code, 610);
  assert.equal(err.status, 402);
  assert.equal(fetchImpl.calls.length, 2, 'nessun nuovo tentativo con token statico');

  await api.sendInvoice('<p:FatturaElettronica/>');
  assert.equal(fetchImpl.calls[2].init.headers['Content-Type'], 'application/xml');
  assert.equal(fetchImpl.calls[2].init.body, '<p:FatturaElettronica/>');

  const pdf = await api.getEReceiptPdf('e1');
  assert.equal(pdf.buffer.toString(), '%PDF-1.4');
  assert.equal(fetchImpl.calls[3].init.headers['Content-Type'], 'application/pdf');

  await assert.rejects(api.createEReceipt({}), (e) => e instanceof OpenapiError && e.code === 338);
  assert.ok(logs.every((l) => !JSON.stringify(l).includes('Bearer tok')), 'il token non finisce nei log');
});

test('classificazione errori Openapi', () => {
  const e = (status, error) => new OpenapiError({ status, method: 'POST', path: '/IT-e-receipts', body: { success: false, message: 'x', error } });
  assert.equal(classify(e(403, 403)), 'validazione');
  assert.equal(classify(e(401, 401)), 'validazione');
  assert.equal(classify(e(400, 338)), 'validazione');
  assert.equal(classify(e(402, 610)), 'sconosciuto');
  assert.equal(classify(e(503)), 'rete');
});

// ── Configurazione, store, cassieri ───────────────────────────────────

test('configurazione IT valida per la specifica (POST /IT-configurations)', () => {
  const v = requestValidator(SPEC, 'post', '/IT-configurations');
  const body = openapiStore.buildConfiguration(tenant);
  assertValid(v(body));
  assert.equal(body.e_receipts, true);
  assert.equal(body.customer_invoice, true);
  assert.equal(body.supplier_invoice, true);
  assert.equal(body.merchant_address.province, 'PV');
  assert.equal(body.stores[0].cash_registers[0].label, 'Cassa 1');
  assert.deepEqual(body.api_configurations.map((c) => c.event), ['customer-invoice', 'supplier-invoice']);
  assert.match(body.api_configurations[0].callback.url, /\/api\/webhooks\/openapi\/customer-invoice$/);
  // senza civico Openapi rifiuterebbe l'indirizzo: "SNC"
  assert.equal(openapiStore.merchantAddress({ ...F.sede, civico: undefined }).street_number, 'SNC');
});

test('cassiere, cassa, rinnovo e comunicazioni dello store validi per la specifica', () => {
  assertValid(requestValidator(SPEC, 'post', '/IT-cashiers')({ email: 'autista@example.it', name: 'Luca Verdi', fiscal_id: '01234567890' }));
  assertValid(requestValidator(SPEC, 'patch', '/IT-configurations/{fiscal_id}/stores/{store_id}')({ cash_registers: [{ label: 'Cassa Luca 1a2b' }] }));
  assertValid(requestValidator(SPEC, 'patch', '/IT-store/{id}')({ active: true, years: 2 }));
  assert.equal(requestValidator(SPEC, 'patch', '/IT-store/{id}')({ active: true, years: 11 }).ok, false);
  assertValid(schemaValidator(SPEC, 'ITStoreOfflineRequest')({ outage_started_at: '2026-12-04T10:51:28', reason: 'pem-software-problems', notes: 'x' }));
  assertValid(schemaValidator(SPEC, 'ITStoreInactivityRequest')({ start_at: '2026-12-24T00:00:00', end_at: '2026-12-26T23:59:59' }));
  assertValid(requestValidator(SPEC, 'post', '/IT-store/{id}/{action}')({}));
});

const cfg = (store = {}, extra = {}) => ({
  fiscal_id: '01234567890', customer_invoice: true, supplier_invoice: true, e_receipts: true,
  stores: [{ store_id: 'st1', label: 'Sede', status: 'ONLINE', operational_status: 'OPEN', pem_serial: 'PEM-1', active: true, paid_until: '2027-11-30 23:59:59', cash_registers: [{ cr_id: 'cr1', label: 'Cassa 1', status: 'ONLINE' }], ...store }],
  ...extra,
});
const now = new Date('2026-12-04T10:00:00Z');
const codes = (alerts) => alerts.map((a) => a.chiave.split(':')[0]);

test('monitor store: tutto in ordine → nessun avviso', () => {
  const t = { _id: 't2', openapi: { storeId: 'st1', lastCloseAt: new Date('2026-12-03T22:50:00Z') } };
  assert.deepEqual(openapiStore.storeAlerts(t, cfg(), { now }), []);
});

test('monitor store: rinnovo vicino, store non pagato, PEM offline, wallet, chiusura mancata', () => {
  const t = { _id: 't2', openapi: { storeId: 'st1', lastCloseAt: new Date('2026-12-02T22:50:00Z') } };
  const vicino = openapiStore.storeAlerts(t, cfg({ paid_until: '2026-12-30 23:59:59' }), { now });
  assert.ok(codes(vicino).includes('openapi-rinnovo'));
  assert.equal(vicino.find((a) => a.chiave.startsWith('openapi-rinnovo')).livello, 'avviso');
  const urgente = openapiStore.storeAlerts(t, cfg({ paid_until: '2026-12-08 23:59:59' }), { now });
  assert.equal(urgente.find((a) => a.chiave.startsWith('openapi-rinnovo')).livello, 'critico');

  const unpaid = openapiStore.storeAlerts(t, cfg({ active: false, deactivated_reason: 'unpaid', deactivated_at: '2026-12-01 00:00:00' }), { now });
  assert.ok(codes(unpaid).includes('openapi-store-disattivo'));
  assert.ok(!codes(unpaid).includes('openapi-rinnovo'));

  const offline = openapiStore.storeAlerts(t, cfg({ status: 'OFFLINE' }), { now });
  assert.ok(codes(offline).includes('openapi-store-stato'));

  const wallet = openapiStore.storeAlerts(t, cfg({}, { supplier_invoice: false }), { now });
  assert.ok(codes(wallet).includes('openapi-passive-off'));
  assert.ok(!codes(openapiStore.storeAlerts(t, cfg({}, { supplier_invoice: false }), { now, attendePassive: false })).includes('openapi-passive-off'));

  // ultima chiusura 35 ore fa
  assert.ok(codes(wallet).includes('openapi-chiusura'));
  assert.ok(codes(openapiStore.storeAlerts(t, cfg({ cash_registers: [{ cr_id: 'c', label: 'X', status: 'ERROR' }] }), { now })).includes('openapi-cassa-errore'));
  assert.deepEqual(codes(openapiStore.storeAlerts(t, { stores: [] }, { now })), ['openapi-store-mancante']);
});

test('monitor store: lo stato della configurazione finisce sul cliente', () => {
  const t = { _id: 't2', openapi: { storeId: 'st1' } };
  openapiStore.applyConfiguration(t, cfg({ renewal_notice_sent_at: '2026-11-01 08:00:00' }, { supplier_invoice: false }));
  assert.equal(t.openapi.pemSerial, 'PEM-1');
  assert.equal(t.openapi.storeStatus, 'ONLINE');
  assert.equal(t.openapi.supplierInvoice, false);
  assert.equal(t.openapi.paidUntil.getFullYear(), 2027);
  assert.ok(t.openapi.renewalNoticeSentAt instanceof Date);
});

test('console: semafori Openapi e step di onboarding', () => {
  const o = { storeStatus: 'ONLINE', storeActive: true, paidUntil: new Date('2026-12-20'), supplierInvoice: false, lastCloseAt: new Date('2026-12-01') };
  const s = openapiSignals(o, now).map((x) => x.codice);
  assert.deepEqual(s.sort(), ['openapi_chiusura', 'openapi_passive', 'openapi_rinnovo']);
  assert.deepEqual(requiredSteps({ fornitore: 'openapi', corrispettiviMode: 'web' }), STEPS_OPENAPI);
  const steps = Object.fromEntries(STEPS_OPENAPI.map((k) => [k, { done: true }]));
  const st = computeStatus({ fornitore: 'openapi', corrispettiviMode: 'web', onboarding: { steps }, openapi: { storeStatus: 'ONLINE', storeActive: true, paidUntil: new Date('2027-10-01'), supplierInvoice: true, lastCloseAt: new Date('2026-12-04T00:00:00Z') } }, { appointeeStato: 'scaduta', now });
  // per i clienti Openapi l'incaricato AdE non conta
  assert.equal(st.livello, 'verde');
});

// ── Fatture ───────────────────────────────────────────────────────────

function sampleInvoice(customer = F.hotel, lines = linesForf, extra = {}) {
  return buildInvoice({
    tenant: F.tenantForfettario, customer, lines, numero: '15/FE', data: '2026-12-04', metodoPagamento: 'bonifico',
    settings: { bollo: { applica: true, importo: 2 }, causaleForfettario: 'Operazione in franchigia & "regime" <forfettario>' },
    ...extra,
  });
}

test('XML FatturaPA: radice, DatiTrasmissione e ordine XSD degli elementi', () => {
  const xml = toFatturaXml(sampleInvoice());
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<p:FatturaElettronica versione="FPR12"/);
  assert.match(xml, /<IdTrasmittente>\s*<IdPaese>IT<\/IdPaese>\s*<IdCodice>01234567890<\/IdCodice>/);
  assert.match(xml, /<ProgressivoInvio>15FE<\/ProgressivoInvio>\s*<FormatoTrasmissione>FPR12<\/FormatoTrasmissione>\s*<CodiceDestinatario>ABC1234<\/CodiceDestinatario>/);
  // il builder mette ImportoTotaleDocumento prima di DatiBollo: l'XSD vuole il contrario
  assert.ok(xml.indexOf('<DatiBollo>') < xml.indexOf('<ImportoTotaleDocumento>'));
  assert.ok(xml.indexOf('<ImportoTotaleDocumento>') < xml.indexOf('<Causale>'));
  // cessionario: IdFiscaleIVA prima di Anagrafica
  const cess = xml.slice(xml.indexOf('<CessionarioCommittente>'));
  assert.ok(cess.indexOf('<IdFiscaleIVA>') < cess.indexOf('<Anagrafica>'));
  assert.match(xml, /<AliquotaIVA>0.00<\/AliquotaIVA>\s*<Natura>N2.2<\/Natura>/);
  assert.match(xml, /<CAP>27012<\/CAP>/);
  assert.match(xml, /<IBAN>IT60X0542811101000000123456<\/IBAN>/);
  assert.match(xml, /Operazione in franchigia &amp; &quot;regime&quot; &lt;forfettario&gt;/);
  assert.equal(progressivo('2026/FE-000123'), '26FE000123');
});

test('XML FatturaPA: privato con PEC e semplificato al 10%', () => {
  const xml = toFatturaXml(sampleInvoice({ ...F.privato, pec: 'anna@pec.it' }, linesExtra));
  assert.match(xml, /<CodiceDestinatario>0000000<\/CodiceDestinatario>\s*<PECDestinatario>anna@pec.it<\/PECDestinatario>/);
  const cess = xml.slice(xml.indexOf('<CessionarioCommittente>'));
  assert.ok(cess.indexOf('<CodiceFiscale>') < cess.indexOf('<Anagrafica>'));
});

test('XML FatturaPA: documento ben formato (xmllint, se disponibile)', (t) => {
  let has = true;
  try { execFileSync('xmllint', ['--version'], { stdio: 'ignore' }); } catch { has = false; }
  if (!has) return t.skip('xmllint non installato');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fpa-')), 'f.xml');
  fs.writeFileSync(file, toFatturaXml(sampleInvoice()));
  execFileSync('xmllint', ['--noout', file]);
});

test('stati fattura Openapi: sdi_status prevale su state', () => {
  assert.equal(fromOpenapiInvoice({ state: 'NEW' }), 'in_invio');
  assert.equal(fromOpenapiInvoice({ state: 'SENT', details: { sdi_status: 'BOOKED' } }), 'in_invio');
  assert.equal(fromOpenapiInvoice({ state: 'DONE', details: { sdi_status: 'DELIVERED' } }), 'consegnato');
  assert.equal(fromOpenapiInvoice({ state: 'DONE', details: { sdi_status: 'NOT_DELIVERED' } }), 'non_consegnato');
  assert.equal(fromOpenapiInvoice({ state: 'ERROR', details: { sdi_status: 'ERROR' } }), 'scartato');
  assert.equal(fromOpenapiInvoice({ state: 'ERROR', details: { sdi_status: 'REJECTED' } }), 'rifiutato');
  assert.equal(fromOpenapiInvoice({ state: 'DONE' }), 'consegnato');
  assert.equal(fromOpenapiInvoice({}), null);
  assert.equal(OPENAPI_ERECEIPT.sent, 'inviato');
  assert.equal(OPENAPI_ERECEIPT.voided, 'annullato');
});

test('callback Openapi: busta data (anche come stringa) e riepilogo IVA delle passive', () => {
  const inv = { id: 'i1', state: 'DONE', details: { sdi_status: 'DELIVERED' } };
  assert.deepEqual(parseOpenapi('customer-invoice', { data: inv }), { kind: 'openapi-invoice', invoice: inv, id: 'i1' });
  assert.equal(parseOpenapi('supplier-invoice', { data: JSON.stringify(inv) }).id, 'i1');
  assert.equal(parseOpenapi('receipt', {}).kind, 'unknown');
  const r = openapiRiepilogo({
    invoice_lines: [
      { description: 'Gasolio', quantity: 40, unit_price: 1.5, total_net_amount: 60, tax_rate: 22 },
      { description: 'Lavaggio', quantity: 1, unit_price: 10, tax_rate: 22 },
      { description: 'Bollo', quantity: 1, unit_price: 2, tax_rate: 0, nature: 'N1' },
    ],
  });
  assert.deepEqual(r, [
    { aliquota: 22, natura: undefined, imponibile: 70, imposta: 15.4 },
    { aliquota: 0, natura: 'N1', imponibile: 2, imposta: 0 },
  ]);
});

// ── Modelli (senza database) ──────────────────────────────────────────

test('modelli: fornitore openapi, canale openapi, cassa senza PEM A-Cube', () => {
  const Tenant = require('../src/models/Tenant');
  const FiscalDocument = require('../src/models/FiscalDocument');
  const CashRegister = require('../src/models/CashRegister');
  const { applyOpenapiInvoice } = require('../src/services/emission');

  const t = new Tenant({ ...F.tenantSemplificato, _id: undefined, email: 'ncc@example.it', fornitore: 'openapi' });
  assert.equal(t.validateSync(), undefined);
  openapiStore.applyConfiguration(t, cfg());
  assert.equal(t.openapi.storeId, 'st1');
  assert.equal(t.openapi.pemSerial, 'PEM-1');
  assert.deepEqual(requiredSteps(t), STEPS_OPENAPI);
  assert.ok(new Tenant({ ...F.tenantSemplificato, _id: undefined, fornitore: 'aruba' }).validateSync().errors.fornitore);

  const doc = new FiscalDocument({ tenantId: t._id, tipo: 'fattura', canale: 'sdi', fornitore: 'openapi', data: new Date(), stato: 'in_invio' });
  applyOpenapiInvoice(doc, { id: 'inv-1', state: 'SENT', details: { sdi_status: 'SENT' } });
  assert.equal(doc.acube.uuid, 'inv-1');
  assert.equal(doc.stato, 'inviato');
  applyOpenapiInvoice(doc, { id: 'inv-1', state: 'ERROR', details: { sdi_status: 'ERROR', sdi_message: '00305 IdFiscaleIVA non valido' } });
  assert.equal(doc.stato, 'scartato');
  assert.equal(doc.errore.categoria, 'sdi_scarto');
  assert.match(doc.errore.messaggio, /00305/);
  assert.equal(doc.validateSync(), undefined);
  assert.equal(new FiscalDocument({ tenantId: t._id, tipo: 'scontrino', canale: 'openapi', data: new Date() }).validateSync(), undefined);

  assert.equal(new CashRegister({ tenantId: t._id, nome: 'Cassa Luca', fornitore: 'openapi', openapiCrId: 'cr1' }).validateSync(), undefined);
  assert.ok(new CashRegister({ tenantId: t._id, nome: 'Cassa MF1' }).validateSync().errors.pemSerial, 'per A-Cube il PEM resta obbligatorio');
});
