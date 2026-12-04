/**
 * Scontrini: tre formati.
 *  - A-Cube binario A, API generale POST /receipts (procedura web AdE);
 *  - A-Cube binario B, MF1 POST /v1/mf1/receipts (art. 24);
 *  - Openapi, POST /IT-e-receipts (PEM gestito da Openapi).
 * Gli importi sugli scontrini sono LORDI (IVA inclusa).
 */
const { fmt2, toCents, fromCents } = require('../utils/money');

/** Codice IVA per lo scontrino: aliquota o natura "breve" (N2.2 → N2). */
function vatCode(line, { mf1 = false } = {}) {
  if (line.aliquota > 0) return mf1 ? Number(line.aliquota).toFixed(2) : String(Number(line.aliquota));
  if (!line.natura) throw new Error('Riga a IVA 0 senza natura');
  return line.natura.slice(0, 2);
}

function grossTotal(lines) {
  return fromCents(lines.reduce((s, l) => s + toCents(l.lordo), 0));
}

function buildWebReceipt({ tenant, lines, metodoPagamento, email, codiceLotteria }) {
  const total = fmt2(grossTotal(lines));
  const pay = {};
  if (metodoPagamento === 'contanti') pay.cash_payment_amount = total;
  else if (metodoPagamento === 'da_incassare') pay.services_uncollected_amount = total;
  else pay.electronic_payment_amount = total;
  return {
    fiscal_id: tenant.partitaIva,
    items: lines.map((l) => ({
      quantity: fmt2(l.quantita || 1),
      description: l.descrizione.slice(0, 1000),
      unit_price: fmt2(l.lordo / (l.quantita || 1)),
      vat_rate_code: vatCode(l),
    })),
    ...pay,
    ...(email ? { email } : {}),
    ...(codiceLotteria ? { lottery_code: codiceLotteria } : {}),
  };
}

function buildArt24Receipt({ lines, metodoPagamento, codiceFiscaleCliente, codiceLotteria, testoAggiuntivo }) {
  const total = fmt2(grossTotal(lines));
  const type = metodoPagamento === 'contanti' ? 'cash' : metodoPagamento === 'da_incassare' ? 'uncollected_services' : 'electronic';
  return {
    items: lines.map((l) => ({
      type: 'service',
      quantity: fmt2(l.quantita || 1),
      description: l.descrizione.slice(0, 1000),
      unit_price: fmt2(l.lordo / (l.quantita || 1)),
      vat_rate_code: vatCode(l, { mf1: true }),
    })),
    payment_details: [{ type, amount: total }],
    ...(codiceFiscaleCliente ? { customer_tax_code: codiceFiscaleCliente } : codiceLotteria ? { customer_lottery_code: codiceLotteria } : {}),
    ...(testoAggiuntivo ? { additional_text: testoAggiuntivo } : {}),
  };
}

/**
 * Arrotondamento dei pagamenti in contanti ai 5 centesimi (DL 50/2017).
 * Openapi: rounding_up si sottrae dal contante incassato, rounding_down si aggiunge,
 * così che contanti - rounding_up + rounding_down = totale delle righe.
 */
function cashRounding(totalCents) {
  const rounded = Math.round(totalCents / 5) * 5;
  const diff = rounded - totalCents;
  return {
    cash: rounded,
    roundingUp: diff > 0 ? diff : 0,
    roundingDown: diff < 0 ? -diff : 0,
  };
}

/**
 * POST /IT-e-receipts (schema POSTEReceipt). Importi lordi come stringhe "0.00".
 * Le righe hanno id 1..n: il reso (PATCH) le richiama per id, come le righe del documento.
 */
function buildOpenapiEReceipt({ tenant, lines, metodoPagamento, codiceFiscaleCliente, codiceLotteria, testoAggiuntivo, storeId, crId, cashierId, arrotondaContanti = true }) {
  const totalCents = lines.reduce((s, l) => s + toCents(l.lordo), 0);
  const total = fmt2(fromCents(totalCents));
  const pay = {};
  if (metodoPagamento === 'contanti') {
    const r = arrotondaContanti ? cashRounding(totalCents) : { cash: totalCents, roundingUp: 0, roundingDown: 0 };
    pay.cash_payment_amount = fmt2(fromCents(r.cash));
    if (r.roundingUp) pay.rounding_up = fmt2(fromCents(r.roundingUp));
    if (r.roundingDown) pay.rounding_down = fmt2(fromCents(r.roundingDown));
  } else if (metodoPagamento === 'da_incassare') {
    pay.services_uncollected_amount = total;
  } else {
    pay.electronic_payment_amount = total;
  }
  return {
    fiscal_id: tenant.partitaIva,
    type: 'sale',
    ...(storeId ? { store_id: String(storeId) } : {}),
    ...(crId ? { cr_id: String(crId) } : {}),
    ...(cashierId ? { cashier_id: String(cashierId) } : {}),
    items: lines.map((l, i) => ({
      id: i + 1,
      type: 'service',
      quantity: fmt2(l.quantita || 1),
      description: l.descrizione.slice(0, 1000),
      unit_price: fmt2(l.lordo / (l.quantita || 1)),
      vat_rate_code: vatCode(l, { mf1: true }),
    })),
    ...pay,
    // codice fiscale del cliente e codice lotteria sono alternativi
    ...(codiceFiscaleCliente ? { customer_tax_code: codiceFiscaleCliente } : codiceLotteria ? { lottery_code: codiceLotteria } : {}),
    ...(testoAggiuntivo ? { additional_text: testoAggiuntivo } : {}),
  };
}

/** Somma dei pagamenti di un POSTEReceipt in centesimi (controllo di quadratura). */
function openapiPaymentsCents(body) {
  const c = (k) => toCents(body[k] || 0);
  return c('cash_payment_amount') + c('electronic_payment_amount') + c('ticket_restaurant_payment_amount')
    + c('services_uncollected_amount') + c('goods_uncollected_amount') + c('discount')
    - c('rounding_up') + c('rounding_down');
}

module.exports = { vatCode, grossTotal, buildWebReceipt, buildArt24Receipt, buildOpenapiEReceipt, openapiPaymentsCents, cashRounding };
