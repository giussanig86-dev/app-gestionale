/**
 * Subappalto: la corsa viene affidata a un fornitore. Se il fornitore è un collega cliente dello
 * studio che accetta affidamenti, la corsa gli arriva come "prenotata" nel suo gestionale
 * (committente = chi affida, prezzo = compenso) e lo stato torna indietro in automatico.
 * Altrimenti il fornitore riceve un link (sharing.share con destinatario "fornitore").
 */
const Ride = require('../models/Ride');
const Supplier = require('../models/Supplier');
const Tenant = require('../models/Tenant');
const Customer = require('../models/Customer');
const AppError = require('../utils/AppError');
const { notify } = require('./notifications');

/** Il committente "collega" nel gestionale del fornitore (creato la prima volta). */
async function customerForColleague(supplierTenantId, fromTenant) {
  const existing = await Customer.findOne({ tenantId: supplierTenantId, partitaIva: fromTenant.partitaIva });
  if (existing) return existing;
  return Customer.create({
    tenantId: supplierTenantId,
    tipo: 'b2b',
    categoria: 'altro',
    denominazione: (fromTenant.denominazione || [fromTenant.nome, fromTenant.cognome].filter(Boolean).join(' ')).slice(0, 80),
    partitaIva: fromTenant.partitaIva,
    codiceFiscale: fromTenant.codiceFiscale,
    nazione: 'IT',
    codiceDestinatario: '0000000',
    pec: fromTenant.pec,
    sede: fromTenant.sede,
    email: fromTenant.email,
    documento: 'fattura',
  });
}

async function affida(tenantId, rideId, { supplierId, compenso, nota }) {
  const ride = await Ride.findOne({ _id: rideId, tenantId });
  if (!ride) throw new AppError('Corsa non trovata', 404);
  if (!['prenotata', 'assegnata'].includes(ride.stato)) throw new AppError('Si affidano solo corse prenotate o assegnate', 409);
  if (ride.affidamento?.stato && ['proposto', 'accettato'].includes(ride.affidamento.stato)) throw new AppError('Corsa già affidata', 409);
  const sup = await Supplier.findOne({ _id: supplierId, tenantId, attivo: true });
  if (!sup) throw new AppError('Fornitore non trovato', 404);

  ride.affidamento = { supplierId: sup._id, compenso: Number(compenso || 0), stato: 'proposto', at: new Date(), nota };
  ride.driverId = undefined;
  ride.vehicleId = undefined;
  ride.accettataAt = undefined;
  ride.stato = 'assegnata';

  let rete = false;
  if (sup.tenantCollegatoId && String(sup.tenantCollegatoId) !== String(tenantId)) {
    const collega = await Tenant.findOne({ _id: sup.tenantCollegatoId, attivo: true, 'rete.accettaAffidamenti': true });
    if (collega) {
      const from = await Tenant.findById(tenantId);
      const customer = await customerForColleague(collega._id, from);
      const esterna = await Ride.create({
        tenantId: collega._id,
        customerId: customer._id,
        stato: 'prenotata',
        inizio: ride.inizio,
        durataStimataMin: ride.durataStimataMin,
        partenza: ride.partenza,
        arrivo: ride.arrivo,
        km: ride.km,
        tipoServizio: ride.tipoServizio,
        passeggeri: ride.passeggeri,
        tariffa: Number(compenso || 0),
        metodoPagamento: 'da_incassare',
        documentoRichiesto: 'fattura',
        riferimentoPasseggero: ride.riferimentoPasseggero,
        note: [nota, ride.note].filter(Boolean).join(' · ').slice(0, 500) || undefined,
        ...(ride.trasporto?.numero ? { trasporto: { tipo: ride.trasporto.tipo, numero: ride.trasporto.numero } } : {}),
        origine: { tipo: 'rete', tenantId, rideId: ride._id },
      });
      ride.affidamento.tenantEsternoId = collega._id;
      ride.affidamento.rideEsternaId = esterna._id;
      rete = true;
      await notify({
        destinatario: 'tenant', tenantId: collega._id, livello: 'avviso',
        titolo: `Servizio affidato da ${customer.denominazione}`,
        messaggio: `${new Date(ride.inizio).toLocaleString('it-IT', { timeZone: 'Europe/Rome' })} · ${ride.partenza || ''} → ${ride.arrivo || ''} · ${Number(compenso || 0).toFixed(2)} €. Accettalo o rifiutalo dal planning.`,
        link: '/app/planning', emailTo: collega.email,
      });
    }
  }
  await ride.save();
  return { ride, rete };
}

async function revoca(tenantId, rideId) {
  const ride = await Ride.findOne({ _id: rideId, tenantId });
  if (!ride?.affidamento?.supplierId) throw new AppError('Corsa non affidata', 404);
  if (ride.affidamento.rideEsternaId) {
    const est = await Ride.findById(ride.affidamento.rideEsternaId);
    if (est && ['chiusa'].includes(est.stato)) throw new AppError('Il fornitore ha già chiuso il servizio', 409);
    if (est && est.stato !== 'annullata') {
      est.stato = 'annullata';
      await est.save();
      await notify({ destinatario: 'tenant', tenantId: est.tenantId, livello: 'avviso', titolo: 'Servizio affidato revocato', messaggio: `${est.partenza || ''} → ${est.arrivo || ''} del ${new Date(est.inizio).toLocaleString('it-IT', { timeZone: 'Europe/Rome' })}`, link: '/app/planning' });
    }
  }
  ride.affidamento.stato = 'revocato';
  ride.stato = ride.driverId ? 'assegnata' : 'prenotata';
  await ride.save();
  return ride;
}

/** Il collega rifiuta un servizio ricevuto dalla rete. */
async function rifiutaDaRete(tenantId, rideId, { nota } = {}) {
  const ride = await Ride.findOne({ _id: rideId, tenantId, 'origine.tipo': 'rete' });
  if (!ride) throw new AppError('Servizio non trovato', 404);
  if (!['prenotata', 'assegnata'].includes(ride.stato)) throw new AppError('Servizio già avviato', 409);
  ride.stato = 'annullata';
  ride.note = [ride.note, nota && `Rifiutato: ${nota}`].filter(Boolean).join(' · ').slice(0, 500);
  await ride.save();
  await syncFromExternal(ride, { rifiutato: true, nota });
  return ride;
}

/**
 * Riporta sulla corsa di chi ha affidato lo stato del servizio del collega.
 * Si chiama dopo ogni cambio di stato (assegnazione, accettazione, avvio, chiusura, annullo).
 */
async function syncFromExternal(ride, { rifiutato = false, nota } = {}) {
  if (ride.origine?.tipo !== 'rete' || !ride.origine.rideId) return null;
  const orig = await Ride.findOne({ _id: ride.origine.rideId, tenantId: ride.origine.tenantId });
  if (!orig?.affidamento || orig.affidamento.stato === 'revocato') return null;
  const prima = orig.affidamento.stato;
  if (rifiutato || ride.stato === 'annullata') orig.affidamento.stato = 'rifiutato';
  else if (ride.stato === 'chiusa') orig.affidamento.stato = 'completato';
  else if (ride.driverId || ride.accettataAt || ride.stato === 'aperta') orig.affidamento.stato = 'accettato';
  if (prima === orig.affidamento.stato) return orig;
  orig.affidamento.at = new Date();
  if (orig.affidamento.stato === 'rifiutato') {
    orig.stato = 'prenotata';
    if (nota) orig.affidamento.nota = String(nota).slice(0, 300);
  }
  await orig.save();
  await notify({
    destinatario: 'tenant', tenantId: orig.tenantId, livello: orig.affidamento.stato === 'rifiutato' ? 'avviso' : 'info',
    titolo: `Servizio affidato: ${orig.affidamento.stato}`,
    messaggio: `${orig.partenza || ''} → ${orig.arrivo || ''} del ${new Date(orig.inizio).toLocaleString('it-IT', { timeZone: 'Europe/Rome' })}${nota ? ` · ${nota}` : ''}`,
    link: '/app/planning',
  });
  return orig;
}

/** Collega un fornitore a un cliente dello studio con la stessa partita IVA (se accetta la rete). */
async function linkColleague(tenantId, supplier) {
  if (!supplier.partitaIva) return supplier;
  const t = await Tenant.findOne({ partitaIva: supplier.partitaIva, attivo: true }).select('_id rete');
  supplier.tenantCollegatoId = t && String(t._id) !== String(tenantId) ? t._id : undefined;
  return supplier;
}

module.exports = { affida, revoca, rifiutaDaRete, syncFromExternal, linkColleague, customerForColleague };
