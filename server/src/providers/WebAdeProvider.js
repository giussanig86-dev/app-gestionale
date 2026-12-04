/**
 * Binario A: scontrino tramite procedura web AdE "Documento commerciale online",
 * compilata da A-Cube con le credenziali dell'incaricato unico dello studio.
 * L'emissione è asincrona: lo stato passa da new/submitted a ready o failed (webhook "receipt").
 */
const ReceiptProvider = require('./ReceiptProvider');
const { buildWebReceipt } = require('../fiscal/receiptBuilder');
const { WEB_RECEIPT } = require('../fiscal/status');

function normalize(r) {
  return {
    uuid: r.uuid,
    statoAcube: r.status,
    stato: WEB_RECEIPT[r.status] || 'in_invio',
    documentNumber: r.document_number || undefined,
    transactionId: r.transaction_id || undefined,
    documentDate: r.document_date || undefined,
    errore: r.status === 'failed' ? { codice: r.error_code, messaggio: r.error_message } : undefined,
    raw: r,
  };
}

class WebAdeProvider extends ReceiptProvider {
  constructor(api) { super(); this.api = api; }
  get canale() { return 'web_ade'; }

  buildPayload({ tenant, lines, metodoPagamento, email, codiceLotteria }) {
    return buildWebReceipt({ tenant, lines, metodoPagamento, email, codiceLotteria });
  }

  async issue(ctx) {
    const body = this.buildPayload(ctx);
    const r = await this.api.createReceipt(body, { tenantId: ctx.tenant._id, operation: 'receipt.issue' });
    return { ...normalize(r), payload: body };
  }

  async void({ tenant, document }) {
    await this.api.voidReceipt(document.acube.uuid, { tenantId: tenant._id, operation: 'receipt.void' });
    return { stato: 'annullato' };
  }

  async refund({ tenant, document, items }) {
    const r = await this.api.returnReceipt(document.acube.uuid, items, { tenantId: tenant._id, operation: 'receipt.return' });
    return normalize(r);
  }

  async refresh({ tenant, document }) {
    return normalize(await this.api.getReceipt(document.acube.uuid, { tenantId: tenant._id, operation: 'receipt.get' }));
  }
}

module.exports = WebAdeProvider;
