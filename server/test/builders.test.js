/** I payload generati devono essere validi per gli schemi OpenAPI A-Cube. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { requestValidator } = require('./helpers/openapi');
const { buildLines } = require('../src/fiscal/lines');
const { buildInvoice } = require('../src/fiscal/invoiceBuilder');
const { buildWebReceipt, buildArt24Receipt, vatCode } = require('../src/fiscal/receiptBuilder');
const F = require('./fixtures');

const validateInvoice = requestValidator('gov-it-api.json', 'post', '/invoices', 'application/json');
const validateWebReceipt = requestValidator('gov-it-api.json', 'post', '/receipts');
const validateMf1Receipt = requestValidator('gov-it-ereceipts-mf1-api.json', 'post', '/v1/mf1/receipts');
const validateBrc = requestValidator('gov-it-api.json', 'post', '/business-registry-configurations', 'application/json');
const validateMerchant = requestValidator('gov-it-ereceipts-mf2-api.json', 'post', '/v1/mf2/merchants', 'application/json');
const validatePem = requestValidator('gov-it-ereceipts-mf2-api.json', 'post', '/v1/mf2/pems', 'application/json');

function assertValid(v, payload) {
  const r = v(payload);
  assert.ok(r.ok, `Payload non valido:\n${r.errors.join('\n')}\n${JSON.stringify(payload, null, 2)}`);
}

test('fattura forfettario a hotel: valida per POST /invoices, RF19, N2.2, bollo', () => {
  const lines = buildLines({ ride: F.rideExtra, tenant: F.tenantForfettario, rules: F.rules });
  const inv = buildInvoice({
    tenant: F.tenantForfettario, customer: F.hotel, lines, numero: '15/FE', data: '2026-12-04', metodoPagamento: 'bonifico',
    settings: { bollo: { applica: true, importo: 2 }, causaleForfettario: 'Operazione in franchigia '.repeat(12) },
  });
  assertValid(validateInvoice, inv);
  const body = inv.fattura_elettronica_body[0];
  assert.equal(inv.fattura_elettronica_header.cedente_prestatore.dati_anagrafici.regime_fiscale, 'RF19');
  assert.equal(body.dati_beni_servizi.dati_riepilogo[0].natura, 'N2.2');
  assert.equal(body.dati_generali.dati_generali_documento.dati_bollo.importo_bollo, '2.00');
  assert.ok(body.dati_generali.dati_generali_documento.causale.every((c) => c.length <= 200));
  assert.equal(body.dati_pagamento[0].dettaglio_pagamento[0].modalita_pagamento, 'MP05');
  assert.equal(body.dati_pagamento[0].dettaglio_pagamento[0].iban, F.tenantForfettario.iban);
});

test('fattura semplificato extraurbano 10%: totali coerenti e valida', () => {
  const lines = buildLines({ ride: F.rideExtra, tenant: F.tenantSemplificato, rules: F.rules });
  const inv = buildInvoice({ tenant: F.tenantSemplificato, customer: F.hotel, lines, numero: '1/FE', data: '2026-12-04', metodoPagamento: 'carta' });
  assertValid(validateInvoice, inv);
  const body = inv.fattura_elettronica_body[0];
  const r = body.dati_beni_servizi.dati_riepilogo[0];
  assert.equal(r.aliquota_iva, '10.00');
  assert.equal(r.esigibilita_iva, 'I');
  const sumLines = body.dati_beni_servizi.dettaglio_linee.reduce((s, l) => s + Number(l.prezzo_totale), 0);
  assert.equal(sumLines.toFixed(2), r.imponibile_importo);
  assert.equal((Number(r.imponibile_importo) * 0.1).toFixed(2), r.imposta);
  assert.equal(inv.fattura_elettronica_header.cedente_prestatore.dati_anagrafici.anagrafica.denominazione, 'NCC Rossi Srl');
});

test('fattura a privato: codice destinatario 0000000 e solo codice fiscale', () => {
  const lines = buildLines({ ride: F.rideUrbana, tenant: F.tenantForfettario, rules: F.rules });
  const inv = buildInvoice({ tenant: F.tenantForfettario, customer: F.privato, lines, numero: '2/FE', data: '2026-12-04', metodoPagamento: 'contanti' });
  assertValid(validateInvoice, inv);
  assert.equal(inv.fattura_elettronica_header.dati_trasmissione.codice_destinatario, '0000000');
  assert.equal(inv.fattura_elettronica_header.cessionario_committente.dati_anagrafici.id_fiscale_iva, undefined);
});

test('fattura a cliente estero: XXXXXXX', () => {
  const lines = buildLines({ ride: F.rideUrbana, tenant: F.tenantForfettario, rules: F.rules });
  const estero = { tipo: 'b2b', denominazione: 'Travel GmbH', partitaIva: 'DE123456789', nazione: 'DE', sede: { via: 'Hauptstrasse', cap: '10115', comune: 'Berlin', nazione: 'DE' } };
  const inv = buildInvoice({ tenant: F.tenantForfettario, customer: estero, lines, numero: '3/FE', data: '2026-12-04', metodoPagamento: 'carta' });
  assertValid(validateInvoice, inv);
  assert.equal(inv.fattura_elettronica_header.dati_trasmissione.codice_destinatario, 'XXXXXXX');
});

test('scontrino binario A: valido per POST /receipts', () => {
  const lines = buildLines({ ride: F.rideExtra, tenant: F.tenantSemplificato, rules: F.rules });
  const r = buildWebReceipt({ tenant: F.tenantSemplificato, lines, metodoPagamento: 'carta', email: 'cliente@example.it' });
  assertValid(validateWebReceipt, r);
  assert.equal(r.items[0].vat_rate_code, '10');
  assert.equal(r.electronic_payment_amount, '125.40');
});

test('scontrino binario A forfettario: natura breve N2', () => {
  const lines = buildLines({ ride: F.rideUrbana, tenant: F.tenantForfettario, rules: F.rules });
  const r = buildWebReceipt({ tenant: F.tenantForfettario, lines, metodoPagamento: 'contanti' });
  assertValid(validateWebReceipt, r);
  assert.equal(r.items[0].vat_rate_code, 'N2');
  assert.equal(r.cash_payment_amount, '18.50');
});

test('scontrino binario B: valido per POST /v1/mf1/receipts', () => {
  const lines = buildLines({ ride: F.rideExtra, tenant: F.tenantSemplificato, rules: F.rules });
  const r = buildArt24Receipt({ lines, metodoPagamento: 'contanti' });
  assertValid(validateMf1Receipt, r);
  assert.equal(r.items[0].vat_rate_code, '10.00');
  assert.deepEqual(r.payment_details, [{ type: 'cash', amount: '125.40' }]);
  const urb = buildArt24Receipt({ lines: buildLines({ ride: F.rideUrbana, tenant: F.tenantSemplificato, rules: F.rules }), metodoPagamento: 'da_incassare' });
  assertValid(validateMf1Receipt, urb);
  assert.equal(urb.items[0].vat_rate_code, '10.00');
  const taxi = buildArt24Receipt({ lines: buildLines({ ride: F.rideUrbana, tenant: F.tenantTaxi, rules: F.rules }), metodoPagamento: 'da_incassare' });
  assertValid(validateMf1Receipt, taxi);
  assert.equal(taxi.items[0].vat_rate_code, 'N4');
});

test('codici IVA scontrino', () => {
  assert.equal(vatCode({ aliquota: 22 }), '22');
  assert.equal(vatCode({ aliquota: 22 }, { mf1: true }), '22.00');
  assert.equal(vatCode({ aliquota: 0, natura: 'N2.2' }), 'N2');
  assert.throws(() => vatCode({ aliquota: 0 }));
});

test('BRC con webhook: valida per POST /business-registry-configurations', () => {
  process.env.ACUBE_WEBHOOK_TOKEN = 'tok';
  const { webhookConfigs } = require('../src/services/onboarding');
  const body = {
    fiscal_id: '01234567890', name: 'Mario Rossi', email: 'mario@example.it',
    customer_invoice_enabled: true, supplier_invoice_enabled: true, receipts_enabled: true, apply_legal_storage: true,
    api_configurations: webhookConfigs(),
  };
  assertValid(validateBrc, body);
  assert.ok(body.api_configurations.some((c) => c.event === 'receipt-credentials'));
});

test('MF2: merchant e PEM validi; password generata conforme alla regex', () => {
  const { randomPassword } = require('../src/services/cashRegisters');
  const { MERCHANT_PASSWORD_RE } = require('../src/acube/mf2');
  for (let i = 0; i < 50; i += 1) assert.match(randomPassword(24), MERCHANT_PASSWORD_RE);
  const merchant = {
    vat_number: '01234567890', first_name: 'Mario', last_name: 'Rossi', email: 'm@example.it', password: randomPassword(24),
    address: { street_address: 'Via Roma', street_number: '1', zip_code: '27012', city: 'Certosa di Pavia', province: 'PV' },
  };
  assertValid(validateMerchant, merchant);
  assertValid(validatePem, {
    merchant_uuid: '3fa85f64-5717-4562-b3fc-2c963f66afa6', on_premise: false,
    configuration: { receipt_format: 'narrow', display_cashier_name: true, display_cash_register_name: false, receipt_header: 'X', footer_text: 'Y', meal_vouchers_invoiced_to_issuer: false },
  });
});
