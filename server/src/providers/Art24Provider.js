/**
 * Binario B: soluzione software art. 24 D.Lgs. 1/2024 (MF1, mTLS con il certificato della cassa).
 * Emissione sincrona: la risposta contiene già il numero di documento AdE.
 *
 * `cashRegisterResolver(ctx)` restituisce { api, cashRegister } dove api è
 * acube.mf1Fiscal(...) configurato con il certificato della cassa dell'autista.
 */
const ReceiptProvider = require('./ReceiptProvider');
const { buildArt24Receipt } = require('../fiscal/receiptBuilder');
const { MF1_RECEIPT } = require('../fiscal/status');

function normalize(r) {
  return {
    uuid: r.uuid,
    statoAcube: r.status,
    stato: MF1_RECEIPT[r.status] || 'inviato',
    documentNumber: r.document_number,
    documentDate: r.document_datetime,
    pdfUrl: r.pdf_url || undefined,
    raw: r,
  };
}

class Art24Provider extends ReceiptProvider {
  constructor(cashRegisterResolver) { super(); this.resolve = cashRegisterResolver; }
  get canale() { return 'art24'; }

  buildPayload(ctx) {
    return buildArt24Receipt(ctx);
  }

  async issue(ctx) {
    const { api, cashRegister } = await this.resolve(ctx);
    const body = this.buildPayload(ctx);
    const r = await api.issueReceipt(body, { tenantId: ctx.tenant._id, operation: 'mf1.receipt.issue' });
    return { ...normalize(r), payload: body, cashRegisterId: cashRegister._id, pemSerial: cashRegister.pemSerial };
  }

  async void(ctx) {
    const { api, cashRegister } = await this.resolve(ctx);
    const doc = ctx.document;
    const ctxLog = { tenantId: ctx.tenant._id, operation: 'mf1.receipt.void' };
    // Documento emesso da un altro PEM (es. cassa sostituita): variante via-different-device
    if (doc.acube.pemSerial && doc.acube.pemSerial !== cashRegister.pemSerial) {
      const body = {
        device_id: doc.acube.pemSerial,
        document_number: doc.acube.documentNumber,
        document_datetime: String(doc.acube.documentDate).slice(0, 19),
        items: this.buildPayload({ lines: doc.righe, metodoPagamento: doc.metodoPagamento }).items,
      };
      return normalize(await api.voidViaDifferentDevice(body, ctxLog));
    }
    return normalize(await api.voidReceipt({ document_number: doc.acube.documentNumber }, ctxLog));
  }

  async refund(ctx) {
    const { api } = await this.resolve(ctx);
    const body = {
      document_number: ctx.document.acube.documentNumber,
      items: ctx.items.map((i) => ({ id: Number(i.id), quantity: Number(i.quantity).toFixed(2) })),
    };
    return normalize(await api.returnReceipt(body, { tenantId: ctx.tenant._id, operation: 'mf1.receipt.return' }));
  }

  async refresh(ctx) {
    const { api } = await this.resolve(ctx);
    return normalize(await api.getReceipt(ctx.document.acube.uuid, { tenantId: ctx.tenant._id, operation: 'mf1.receipt.get' }));
  }
}

module.exports = Art24Provider;
