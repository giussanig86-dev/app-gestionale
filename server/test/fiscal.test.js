const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveRule } = require('../src/fiscal/taxRules');
const { buildLines, totals, bolloDovuto } = require('../src/fiscal/lines');
const { chooseDocument, invoiceRecipientProblems } = require('../src/fiscal/documentChoice');
const F = require('./fixtures');

test('regole IVA: forfettario → N2.2 su ogni voce', () => {
  const r = resolveRule({ regimeFiscale: 'forfettario', tipoAttivita: 'ncc', tipoServizio: 'extraurbano', voce: 'corsa' }, F.rules);
  assert.equal(r.aliquota, 0);
  assert.equal(r.natura, 'N2.2');
});

test('regole IVA: NCC 10% sia urbano sia extraurbano (validata)', () => {
  for (const tipoServizio of ['urbano', 'extraurbano']) {
    for (const voce of ['corsa', 'extra']) {
      const r = resolveRule({ regimeFiscale: 'semplificato', tipoAttivita: 'ncc', tipoServizio, voce }, F.rules);
      assert.deepEqual([r.aliquota, r.natura, r.validata], [10, null, true]);
    }
  }
});

test('regole IVA: taxi urbano esente N4, extraurbano 10%', () => {
  const u = resolveRule({ regimeFiscale: 'semplificato', tipoAttivita: 'taxi', tipoServizio: 'urbano', voce: 'corsa' }, F.rules);
  const e = resolveRule({ regimeFiscale: 'semplificato', tipoAttivita: 'taxi', tipoServizio: 'extraurbano', voce: 'extra' }, F.rules);
  assert.deepEqual([u.aliquota, u.natura], [0, 'N4']);
  assert.deepEqual([e.aliquota, e.natura], [10, null]);
});

test('regole IVA: il bollo resta N1 anche per gli NCC', () => {
  const b = resolveRule({ regimeFiscale: 'semplificato', tipoAttivita: 'ncc', tipoServizio: 'urbano', voce: 'bollo' }, F.rules);
  assert.deepEqual([b.aliquota, b.natura], [0, 'N1']);
});

test('regole IVA: la regola del tenant prevale su quella generale', () => {
  const custom = [...F.rules, { tenantId: 't9', regimeFiscale: '*', tipoAttivita: '*', tipoServizio: '*', voce: 'pedaggio', aliquota: 0, natura: 'N1', attiva: true }];
  const r = resolveRule({ tenantId: 't9', regimeFiscale: 'semplificato', tipoAttivita: 'ncc', tipoServizio: 'extraurbano', voce: 'pedaggio' }, custom);
  assert.equal(r.natura, 'N1');
  const other = resolveRule({ tenantId: 'altro', regimeFiscale: 'semplificato', tipoAttivita: 'ncc', tipoServizio: 'extraurbano', voce: 'pedaggio' }, custom);
  assert.equal(other.aliquota, 10);
});

test('regole IVA: errore esplicito se manca una regola', () => {
  assert.throws(() => resolveRule({ regimeFiscale: 'semplificato', tipoAttivita: 'ncc', tipoServizio: 'urbano', voce: 'corsa' }, []), /Nessuna regola IVA/);
});

test('righe: scorporo IVA da prezzi lordi (10%)', () => {
  const lines = buildLines({ ride: F.rideExtra, tenant: F.tenantSemplificato, rules: F.rules });
  assert.equal(lines.length, 3);
  const corsa = lines[0];
  assert.equal(corsa.lordo, 110);
  assert.equal(corsa.imponibile, 100);
  assert.equal(corsa.imposta, 10);
  const t = totals(lines);
  assert.equal(t.riepilogo.length, 1);
  assert.equal(t.totaleImponibile, 114);
  assert.equal(t.totaleImposta, 11.4);
  assert.ok(Math.abs(t.differenzaLordo) <= 0.02);
});

test('righe: prezzi netti (B2B) con IVA aggiunta', () => {
  const lines = buildLines({ ride: { ...F.rideExtra, prezziIvaInclusa: false, extra: [], pedaggi: 0 }, tenant: F.tenantSemplificato, rules: F.rules });
  assert.equal(lines[0].imponibile, 110);
  assert.equal(lines[0].lordo, 121);
});

test('bollo: dovuto oltre 77,47 € di importi senza IVA', () => {
  const big = buildLines({ ride: F.rideExtra, tenant: F.tenantForfettario, rules: F.rules });
  const small = buildLines({ ride: F.rideUrbana, tenant: F.tenantForfettario, rules: F.rules });
  assert.equal(bolloDovuto(big), true);
  assert.equal(bolloDovuto(small), false);
  const iva = buildLines({ ride: F.rideExtra, tenant: F.tenantSemplificato, rules: F.rules });
  assert.equal(bolloDovuto(iva), false);
});

test('scelta documento: B2B → fattura, privato → default tenant, override della corsa', () => {
  assert.equal(chooseDocument({ ride: {}, customer: F.hotel, tenant: F.tenantForfettario }), 'fattura');
  assert.equal(chooseDocument({ ride: {}, customer: F.privato, tenant: { documentoPrivati: 'scontrino' } }), 'scontrino');
  assert.equal(chooseDocument({ ride: {}, customer: null, tenant: {} }), 'scontrino');
  assert.equal(chooseDocument({ ride: { documentoRichiesto: 'fattura' }, customer: F.privato, tenant: {} }), 'fattura');
  assert.equal(chooseDocument({ ride: {}, customer: { ...F.privato, documento: 'fattura' }, tenant: {} }), 'fattura');
});

test('controllo committente per la fattura', () => {
  assert.deepEqual(invoiceRecipientProblems(F.hotel), []);
  assert.ok(invoiceRecipientProblems({ tipo: 'b2b', denominazione: 'X' }).length >= 2);
});
