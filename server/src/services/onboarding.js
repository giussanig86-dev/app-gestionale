/**
 * Onboarding guidato di un nuovo NCC (§7). Ogni step è idempotente e registra esito e data.
 *
 * Binario A: anagrafica → brc → nominaIncaricato (manuale sul portale AdE) → assignIncaricato → numerazione → testInvio
 * Binario B: + merchant → ateco → pem → pemAttivato → pemConfigurato (+ casse degli autisti)
 * Openapi:   anagrafica → openapiConfig → numerazione → codiceDestinatario (manuale, PIC7CPS)
 *            → storeOnline (PEM pronto, 60-120 s) → testInvio (+ casse degli autisti)
 */
const Tenant = require('../models/Tenant');
const AppError = require('../utils/AppError');
const { env } = require('../config/env');
const { encrypt, decrypt } = require('../config/crypto');
const { buildInvoice } = require('../fiscal/invoiceBuilder');
const { isoDateRome } = require('../utils/dates');
const appointee = require('./appointee');
const { randomPassword } = require('./cashRegisters');

const acube = () => require('../acube');
const openapi = () => require('../openapi');

const WEBHOOK_EVENTS = [
  'customer-invoice', 'customer-notification', 'supplier-invoice',
  'invoice-status-quarantena', 'invoice-status-invoice-error',
  'legal-storage-receipt', 'legal-storage-missing-vat',
  'receipt', 'receipt-credentials', 'receipt-retry', 'receipt-error', 'appointee',
];

const STEPS_WEB = ['anagrafica', 'brc', 'nominaIncaricato', 'assignIncaricato', 'numerazione', 'testInvio'];
const STEPS_ART24 = ['anagrafica', 'brc', 'numerazione', 'testInvio', 'merchant', 'ateco', 'pem', 'pemAttivato', 'pemConfigurato'];
const STEPS_OPENAPI = ['anagrafica', 'openapiConfig', 'numerazione', 'codiceDestinatario', 'storeOnline', 'testInvio'];

/** Codice destinatario Openapi da registrare sul portale AdE per ricevere le fatture passive. */
const OPENAPI_CODICE_DESTINATARIO = 'PIC7CPS';

function requiredSteps(tenant) {
  if (tenant.fornitore === 'openapi') return STEPS_OPENAPI;
  return tenant.corrispettiviMode === 'art24' ? STEPS_ART24 : STEPS_WEB;
}

function webhookConfigs() {
  return WEBHOOK_EVENTS.map((event) => ({
    event,
    target_url: `${env.PUBLIC_BASE_URL}/api/webhooks/acube/${event}`,
    authentication_type: 'header',
    authentication_key: 'Bearer',
    authentication_token: env.ACUBE_WEBHOOK_TOKEN,
  }));
}

function mark(tenant, step, note) {
  tenant.onboarding.steps[step] = { done: true, at: new Date(), note };
  tenant.markModified('onboarding.steps');
}

function refreshState(tenant) {
  const steps = requiredSteps(tenant);
  const done = steps.filter((s) => tenant.onboarding.steps?.[s]?.done).length;
  tenant.onboarding.stato = done === steps.length ? 'completato' : done > 0 ? 'in_corso' : 'bozza';
  return { completati: done, totali: steps.length, mancanti: steps.filter((s) => !tenant.onboarding.steps?.[s]?.done) };
}

const steps = {
  async anagrafica(tenant) {
    const missing = [];
    if (!tenant.partitaIva) missing.push('partita IVA');
    if (!tenant.denominazione && !(tenant.nome && tenant.cognome)) missing.push('denominazione o nome e cognome');
    if (tenant.formaGiuridica === 'ditta_individuale' && !/^[A-Z0-9]{16}$/.test(tenant.codiceFiscale || '')) missing.push('codice fiscale del titolare (16 caratteri)');
    if (!tenant.sede?.via || !tenant.sede?.cap || !tenant.sede?.comune) missing.push('sede completa');
    if (!tenant.email) missing.push('email');
    if (missing.length) throw new AppError(`Anagrafica incompleta: ${missing.join(', ')}`, 422);
    mark(tenant, 'anagrafica');
  },

  async brc(tenant) {
    const api = acube().general();
    const ctx = { tenantId: tenant._id, operation: 'brc.create' };
    try {
      await api.createBrc({
        fiscal_id: tenant.partitaIva,
        name: tenant.ragioneSociale,
        email: tenant.email,
        customer_invoice_enabled: true,
        supplier_invoice_enabled: true,
        receipts_enabled: true, // requisito per l'assign dell'incaricato
        apply_legal_storage: true,
        api_configurations: webhookConfigs(),
      }, ctx);
    } catch (e) {
      // BRC già esistente: si verifica che ci sia e si prosegue
      if (e.status !== 422 && e.status !== 409) throw e;
      await api.getBrc(tenant.partitaIva, { ...ctx, operation: 'brc.get' });
    }
    if (env.STUDIO_ALERT_EMAILS.length) {
      // A-Cube avvisa questi indirizzi dei problemi tecnici AdE sugli scontrini
      await api.setReceiptSettings(tenant.partitaIva, { receipts_alert_recipients: env.STUDIO_ALERT_EMAILS }, { ...ctx, operation: 'brc.receipt-settings' });
    }
    tenant.acube.brcFiscalId = tenant.partitaIva;
    mark(tenant, 'brc');
  },

  /** Conferma manuale: il cliente ha nominato l'incaricato sul portale Fatture e Corrispettivi. */
  async nominaIncaricato(tenant, { data, note } = {}) {
    tenant.onboarding.steps.nominaIncaricato = { done: true, at: data ? new Date(data) : new Date(), note };
    tenant.markModified('onboarding.steps');
  },

  async assignIncaricato(tenant) {
    if (!tenant.onboarding.steps?.nominaIncaricato?.done) throw new AppError('Prima conferma la nomina dell\'incaricato sul portale AdE', 409);
    try {
      await appointee.assignToTenant(tenant);
    } catch (e) {
      if (e.status === 422) throw new AppError('A-Cube non trova la nomina (incarico o delega) sul portale AdE: verificare che il cliente l\'abbia completata', 422);
      if (e.status === 429) throw new AppError('A-Cube ha già inviato la mail di conferma nelle ultime 24 ore: riprovare domani', 429);
      throw e;
    }
    tenant.acube.appointeeAssignedAt = new Date();
    mark(tenant, 'assignIncaricato');
  },

  /**
   * Numerazione fatture: il numeratore interno (Counter, atomico per tenant/serie/anno) è
   * la fonte di verità. Vedi README: domanda aperta su /numbering-sequences.
   */
  async numerazione(tenant, { serie } = {}) {
    if (serie) tenant.serieFatture = serie;
    if (!tenant.serieFatture) tenant.serieFatture = 'FE';
    tenant.acube.numberingSequenceName = `${tenant.partitaIva}-${tenant.serieFatture}`;
    mark(tenant, 'numerazione', `Serie ${tenant.serieFatture}`);
  },

  /** Test: validazione di una fattura di prova (non inviata) e verifica della BRC/configurazione. */
  async testInvio(tenant) {
    if (tenant.fornitore === 'openapi') return openapiTestInvio(tenant);
    const api = acube().general();
    await api.getBrc(tenant.partitaIva, { tenantId: tenant._id, operation: 'test.brc' });
    const lines = [{ descrizione: 'Fattura di prova (non inviata)', quantita: 1, lordo: 10, imponibile: 10, imposta: 0, aliquota: 0, natura: 'N2.2', riferimentoNormativo: 'Prova' }];
    const payload = buildInvoice({
      tenant,
      customer: { denominazione: 'Cliente di prova', codiceFiscale: 'RSSMRA80A01F205X', sede: tenant.sede, nazione: 'IT' },
      lines, numero: 'TEST-1', data: isoDateRome(), metodoPagamento: 'bonifico',
    });
    await api.validateInvoice(payload, { tenantId: tenant._id, operation: 'test.invoice.validate' });
    mark(tenant, 'testInvio', `Validazione OK in ${env.ACUBE_ENV}`);
  },

  // ── Openapi ──────────────────────────────────────────────────────────
  /** Configurazione IT con fatture attive/passive, E-Receipts, sede, uno store e i callback. */
  async openapiConfig(tenant) {
    requireOpenapi(tenant);
    const api = openapi().api();
    const ctx = { tenantId: tenant._id, operation: 'openapi.configuration.create' };
    const { buildConfiguration, applyConfiguration } = require('./openapiStore');
    const body = buildConfiguration(tenant);
    let cfg;
    try {
      cfg = await api.getConfiguration(tenant.partitaIva, { ...ctx, operation: 'openapi.configuration.get' });
    } catch (e) {
      if (e.status !== 404 && e.code !== 111) throw e;
    }
    if (!cfg) {
      cfg = await api.createConfiguration(body, ctx);
    } else {
      // già esistente (es. step ripetuto): si allineano servizi, sede, callback; lo store si aggiunge se manca
      const patch = {
        customer_invoice: true, supplier_invoice: true, e_receipts: true,
        merchant_address: body.merchant_address, api_configurations: body.api_configurations,
        ...(cfg.stores?.length ? {} : { stores: body.stores }),
      };
      cfg = await api.patchConfiguration(tenant.partitaIva, patch, { ...ctx, operation: 'openapi.configuration.patch' });
    }
    applyConfiguration(tenant, cfg || {});
    tenant.set('openapi.configuredAt', new Date());
    mark(tenant, 'openapiConfig', tenant.openapi?.storeId ? `Store ${tenant.openapi.storeId}` : undefined);
  },

  /**
   * Conferma manuale: sul portale Fatture e Corrispettivi il cliente (o lo studio con delega)
   * ha registrato il codice destinatario PIC7CPS per ricevere le fatture passive tramite Openapi.
   */
  async codiceDestinatario(tenant, { data, note } = {}) {
    requireOpenapi(tenant);
    tenant.onboarding.steps.codiceDestinatario = { done: true, at: data ? new Date(data) : new Date(), note: note || `Registrato ${OPENAPI_CODICE_DESTINATARIO}` };
    tenant.markModified('onboarding.steps');
  },

  /** Lo store diventa utilizzabile quando ha il pem_serial ed è ONLINE (60-120 secondi). */
  async storeOnline(tenant) {
    requireOpenapi(tenant);
    if (!tenant.onboarding.steps?.openapiConfig?.done) throw new AppError('Prima crea la configurazione Openapi', 409);
    const { syncTenant } = require('./openapiStore');
    await syncTenant(tenant, { alerts: false });
    const o = tenant.openapi || {};
    if (!o.pemSerial || o.storeStatus !== 'ONLINE') {
      throw new AppError(`Store Openapi non ancora pronto (stato ${o.storeStatus || 'sconosciuto'}${o.pemSerial ? '' : ', PEM non assegnato'}): riprovare tra 1-2 minuti`, 409);
    }
    if (!o.lastCloseAt) tenant.set('openapi.lastCloseAt', new Date()); // riferimento per il controllo delle 24 ore
    mark(tenant, 'storeOnline', `PEM ${o.pemSerial}`);
  },

  // ── Binario B (art. 24) ──────────────────────────────────────────────
  async merchant(tenant) {
    if (tenant.acube.merchantUuid) return mark(tenant, 'merchant');
    const password = randomPassword(24);
    const body = {
      vat_number: tenant.partitaIva,
      // lo schema MF2 accetta solo CF numerici (max 11): per le ditte individuali si omette. Vedi README.
      ...(/^\d{11}$/.test(tenant.codiceFiscale || '') ? { fiscal_code: tenant.codiceFiscale } : {}),
      ...(tenant.denominazione ? { business_name: tenant.denominazione } : { first_name: tenant.nome, last_name: tenant.cognome }),
      email: tenant.email,
      password,
      address: {
        street_address: tenant.sede.via,
        street_number: tenant.sede.civico || '',
        zip_code: tenant.sede.cap,
        city: tenant.sede.comune,
        province: tenant.sede.provincia,
      },
    };
    const m = await acube().mf2().createMerchant(body, { tenantId: tenant._id, operation: 'mf2.merchant.create' });
    tenant.acube.merchantUuid = m.uuid;
    tenant.acube.merchantEmail = tenant.email;
    tenant.acube.merchantPasswordEnc = encrypt(password);
    mark(tenant, 'merchant');
  },

  async ateco(tenant, { codici } = {}) {
    const list = (codici || tenant.codiciAteco || []).filter(Boolean);
    if (list.length < 2) {
      throw new AppError('MF2 richiede da 2 a 5 codici ATECO (minItems 2). Il cliente ne ha meno di 2: domanda aperta n. 4 con A-Cube.', 422);
    }
    await acube().mf2().setAtecoCodes(tenant.acube.merchantUuid, list.slice(0, 5), { tenantId: tenant._id, operation: 'mf2.ateco' });
    mark(tenant, 'ateco', list.join(', '));
  },

  async pem(tenant) {
    if (tenant.acube.pemSerial) return mark(tenant, 'pem');
    const r = await acube().mf2().createPem({
      merchant_uuid: tenant.acube.merchantUuid,
      on_premise: false,
      configuration: pemConfiguration(tenant),
    }, { tenantId: tenant._id, operation: 'mf2.pem.create' });
    tenant.acube.pemSerial = r.serial_number;
    tenant.acube.pemRegistrationKeyEnc = encrypt(r.registration_key);
    mark(tenant, 'pem', r.serial_number);
  },

  async pemAttivato(tenant) {
    const t = await Tenant.findById(tenant._id).select('+acube.merchantPasswordEnc +acube.pemRegistrationKeyEnc');
    const mf1 = acube().mf1({ email: t.acube.merchantEmail, password: decrypt(t.acube.merchantPasswordEnc) });
    await mf1.activatePem(t.acube.pemSerial, decrypt(t.acube.pemRegistrationKeyEnc), { tenantId: tenant._id, operation: 'mf1.pem.activate' });
    mark(tenant, 'pemAttivato');
  },

  async pemConfigurato(tenant, { logoPng } = {}) {
    await acube().mf2().setPemConfiguration(tenant.acube.pemSerial, pemConfiguration(tenant), { tenantId: tenant._id, operation: 'mf2.pem.configuration' });
    if (logoPng) await acube().mf2().uploadPemLogo(tenant.acube.pemSerial, logoPng, { tenantId: tenant._id, operation: 'mf2.pem.logo' });
    mark(tenant, 'pemConfigurato');
  },
};

function requireOpenapi(tenant) {
  if (tenant.fornitore !== 'openapi') throw new AppError('Step riservato ai clienti con fornitore Openapi', 409);
}

async function openapiTestInvio(tenant) {
  const api = openapi().api();
  const { toFatturaXml } = require('../fiscal/fatturaXml');
  const cfg = await api.getConfiguration(tenant.partitaIva, { tenantId: tenant._id, operation: 'test.openapi.configuration' });
  const mancanti = ['customer_invoice', 'e_receipts'].filter((k) => cfg?.[k] === false);
  if (mancanti.length) throw new AppError(`Servizi Openapi non attivi: ${mancanti.join(', ')}`, 409);
  const lines = [{ descrizione: 'Fattura di prova (non inviata)', quantita: 1, lordo: 10, imponibile: 10, imposta: 0, aliquota: 0, natura: 'N2.2', riferimentoNormativo: 'Prova' }];
  const json = buildInvoice({
    tenant,
    customer: { denominazione: 'Cliente di prova', codiceFiscale: 'RSSMRA80A01F205X', sede: tenant.sede, nazione: 'IT' },
    lines, numero: 'TEST-1', data: isoDateRome(), metodoPagamento: 'bonifico',
  });
  const r = await api.validateInvoice(toFatturaXml(json), { tenantId: tenant._id, operation: 'test.openapi.invoice.validate' });
  if (r && r.success === false) throw new AppError(`Fattura di prova non valida: ${r.message || 'errore di validazione'}`, 422);
  mark(tenant, 'testInvio', `Validazione XML OK su Openapi ${env.OPENAPI_ENV}`);
}

function pemConfiguration(tenant) {
  return {
    receipt_format: 'narrow',
    display_cashier_name: true,
    display_cash_register_name: false,
    receipt_header: `${tenant.ragioneSociale}\nP.IVA ${tenant.partitaIva}`,
    footer_text: tenant.tipoAttivita === 'taxi' ? 'Grazie per aver viaggiato con noi' : 'Servizio di noleggio con conducente',
    meal_vouchers_invoiced_to_issuer: false,
  };
}

async function runStep(tenantId, step, params = {}) {
  if (!steps[step]) throw new AppError(`Step sconosciuto: ${step}`, 400);
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) throw new AppError('Cliente non trovato', 404);
  tenant.onboarding = tenant.onboarding || { steps: {} };
  tenant.onboarding.steps = tenant.onboarding.steps || {};
  await steps[step](tenant, params);
  const progress = refreshState(tenant);
  await tenant.save();
  return { tenant, progress };
}

module.exports = {
  runStep, requiredSteps, refreshState, webhookConfigs, WEBHOOK_EVENTS, STEPS_WEB, STEPS_ART24, STEPS_OPENAPI, OPENAPI_CODICE_DESTINATARIO,
};
