/**
 * Scontrini: due formati, uno per binario.
 *  - Binario A, API generale POST /receipts (procedura web AdE);
 *  - Binario B, MF1 POST /v1/mf1/receipts (art. 24).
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

module.exports = { vatCode, grossTotal, buildWebReceipt, buildArt24Receipt };
