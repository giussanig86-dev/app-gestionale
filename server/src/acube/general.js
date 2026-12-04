/** API generale A-Cube (gov-it-api.json): BRC, incaricati, fatture SdI, scontrini web AdE. */
const E = require('./endpoints').general;
const { members } = require('./http');

function createGeneralApi(http) {
  return {
    // ── Business Registry Configuration ──
    createBrc: (body, ctx) => http.post(E.brc, body, { context: ctx }),
    getBrc: (fiscalId, ctx) => http.get(E.brcOne(fiscalId), { context: ctx }),
    updateBrc: (fiscalId, body, ctx) => http.put(E.brcOne(fiscalId), body, { context: ctx }),
    setReceiptSettings: (fiscalId, body, ctx) => http.put(E.brcReceiptSettings(fiscalId), body, { context: ctx }),
    createApiConfiguration: (body, ctx) => http.post(E.apiConfigurations, body, { context: ctx }),
    listApiConfigurations: (ctx) => http.get(E.apiConfigurations, { context: ctx }).then(members),

    // ── Incaricato AdE (binario A) ──
    createAppointee: (body, ctx) => http.post(E.appointees, body, { context: ctx }),
    getAppointee: (id, ctx) => http.get(E.appointee(id), { context: ctx }),
    /** password e PIN non vengono mai scritti nel log invii (logBody: false). */
    setAppointeeCredentials: (cf, { password, pin, username }, ctx) =>
      http.put(E.appointeeCredentials(cf), {
        password, pin, ...(username ? { username_or_fiscal_id: username } : {}),
      }, { context: ctx, logBody: false }),
    assignAppointee: (cf, { fiscalId, proxyingFiscalId }, ctx) =>
      http.post(E.appointeeAssign(cf), {
        fiscal_id: fiscalId,
        ...(proxyingFiscalId ? { proxying_fiscal_id: proxyingFiscalId } : {}),
      }, { context: ctx }),

    // ── Fatture SdI ──
    validateInvoice: (fattura, ctx) => http.post(E.invoiceValidate, fattura, { context: ctx }),
    /** Crea e invia subito allo SdI. Risposta 202 {uuid}. */
    sendInvoice: (fattura, ctx) => http.post(E.invoices, fattura, { context: ctx }),
    createInvoiceDraft: (fattura, ctx) => http.post(E.invoiceDraft, fattura, { context: ctx }),
    sendInvoiceDraft: (uuid, ctx) => http.post(E.invoiceDraftSend(uuid), undefined, { context: ctx }),
    sendSimplifiedInvoice: (fattura, ctx) => http.post(E.invoiceSimplified, fattura, { context: ctx }),
    getInvoice: (uuid, ctx) => http.get(E.invoice(uuid), { context: ctx }),
    getInvoicePdf: (uuid, ctx) => http.request('GET', E.invoice(uuid), { headers: { Accept: 'application/pdf' }, raw: true, context: ctx }),
    listInvoices: (query, ctx) => http.get(E.invoices, { query, context: ctx }).then(members),
    getInvoiceNotifications: (uuid, ctx) => http.get(E.invoiceNotifications(uuid), { context: ctx }).then(members),
    preserveInvoice: (uuid, ctx) => http.post(E.invoicePreserve(uuid), undefined, { context: ctx }),
    resendInvoice: (uuid, ctx) => http.put(E.invoiceResend(uuid), undefined, { context: ctx }),
    archiveRejectedInvoice: (uuid, ctx) => http.put(E.invoiceArchiveRejected(uuid), undefined, { context: ctx }),
    rejectedCount: (fiscalId, ctx) => http.get(E.rejectedCount(fiscalId), { context: ctx }),
    listPreservedDocuments: (query, ctx) => http.get(E.preservedDocuments, { query, context: ctx }).then(members),

    // ── Numerazione ──
    createNumberingSequence: (body, ctx) => http.post(E.numberingSequences, body, { context: ctx }),
    getCurrentNumberingSequence: (name, ctx) => http.get(E.numberingCurrent(name), { context: ctx }),

    // ── Scontrini via procedura web AdE (binario A) ──
    createReceipt: (body, ctx) => http.post(E.receipts, body, { context: ctx }),
    getReceipt: (uuid, ctx) => http.get(E.receipt(uuid), { context: ctx }),
    getReceiptDetails: (uuid, ctx) => http.get(E.receiptDetails(uuid), { context: ctx }),
    /** Annullo: solo scontrini in stato submitted o ready. */
    voidReceipt: (uuid, ctx) => http.del(E.receipt(uuid), { context: ctx }),
    returnReceipt: (uuid, items, ctx) => http.post(E.receiptReturn(uuid), { items }, { context: ctx }),
    listReceipts: (query, ctx) => http.get(E.receipts, { query, context: ctx }).then(members),
    listDailyReceiptReports: (query, ctx) => http.get(E.dailyReceiptReports, { query, context: ctx }).then(members),
  };
}

module.exports = { createGeneralApi };
