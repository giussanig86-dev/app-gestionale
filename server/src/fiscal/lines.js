/**
 * Dalla corsa alle righe fiscali (imponibile/imposta) e al riepilogo per aliquota.
 */
const { toCents, fromCents } = require('../utils/money');
const { resolveRule } = require('./taxRules');

/** Voci lorde della corsa: tariffa, extra, pedaggi. */
function rideItems(ride) {
  const items = [];
  const percorso = [ride.partenza, ride.arrivo].filter(Boolean).join(' → ');
  const servizio = ride.tipoServizio === 'extraurbano' ? 'extraurbano' : 'urbano';
  if (ride.tariffa > 0) {
    items.push({
      voce: 'corsa',
      descrizione: `Servizio di trasporto persone ${servizio}${percorso ? ` ${percorso}` : ''}${ride.km ? ` (${ride.km} km)` : ''}`.slice(0, 1000),
      importo: ride.tariffa,
    });
  }
  for (const e of ride.extra || []) {
    if (e.importo > 0) items.push({ voce: 'extra', descrizione: e.descrizione || 'Supplemento', importo: e.importo });
  }
  if (ride.pedaggi > 0) items.push({ voce: 'pedaggio', descrizione: 'Pedaggi autostradali', importo: ride.pedaggi });
  return items;
}

/**
 * @returns {Array<{voce, descrizione, quantita, lordo, imponibile, imposta, aliquota, natura, riferimentoNormativo}>}
 */
function buildLines({ ride, tenant, rules }) {
  const ivaInclusa = ride.prezziIvaInclusa !== false;
  return rideItems(ride).map((it) => {
    const rule = resolveRule({
      tenantId: tenant._id,
      regimeFiscale: tenant.regimeFiscale,
      tipoAttivita: tenant.tipoAttivita,
      tipoServizio: ride.tipoServizio,
      voce: it.voce,
    }, rules);
    const amountC = toCents(it.importo);
    let netC;
    let grossC;
    if (ivaInclusa) {
      grossC = amountC;
      netC = Math.round(grossC / (1 + rule.aliquota / 100));
    } else {
      netC = amountC;
      grossC = netC + Math.round((netC * rule.aliquota) / 100);
    }
    return {
      voce: it.voce,
      descrizione: it.descrizione,
      quantita: 1,
      lordo: fromCents(grossC),
      imponibile: fromCents(netC),
      imposta: fromCents(grossC - netC),
      aliquota: rule.aliquota,
      natura: rule.natura,
      riferimentoNormativo: rule.riferimentoNormativo,
    };
  });
}

/** Riepilogo per (aliquota, natura): imposta ricalcolata sul totale imponibile del gruppo. */
function summarize(lines) {
  const groups = new Map();
  for (const l of lines) {
    const k = `${l.aliquota}|${l.natura || ''}`;
    const g = groups.get(k) || { aliquota: l.aliquota, natura: l.natura, riferimentoNormativo: l.riferimentoNormativo, imponibileC: 0, lordoC: 0 };
    g.imponibileC += toCents(l.imponibile);
    g.lordoC += toCents(l.lordo);
    groups.set(k, g);
  }
  return [...groups.values()].map((g) => {
    const impostaC = Math.round((g.imponibileC * g.aliquota) / 100);
    return {
      aliquota: g.aliquota,
      natura: g.natura,
      riferimentoNormativo: g.riferimentoNormativo,
      imponibile: fromCents(g.imponibileC),
      imposta: fromCents(impostaC),
      lordo: fromCents(g.lordoC),
    };
  });
}

function totals(lines) {
  const riepilogo = summarize(lines);
  const imponibileC = riepilogo.reduce((s, r) => s + toCents(r.imponibile), 0);
  const impostaC = riepilogo.reduce((s, r) => s + toCents(r.imposta), 0);
  const lordoC = lines.reduce((s, l) => s + toCents(l.lordo), 0);
  return {
    riepilogo,
    totaleImponibile: fromCents(imponibileC),
    totaleImposta: fromCents(impostaC),
    totale: fromCents(imponibileC + impostaC),
    // differenza di arrotondamento rispetto al lordo incassato (al massimo pochi centesimi)
    differenzaLordo: fromCents(lordoC - (imponibileC + impostaC)),
  };
}

/** Bollo virtuale: importi senza IVA (natura valorizzata, esclusa la riga bollo) oltre soglia. */
function bolloDovuto(lines, { soglia = 77.47 } = {}) {
  const esenteC = lines.filter((l) => l.natura && l.voce !== 'bollo').reduce((s, l) => s + toCents(l.imponibile), 0);
  return esenteC > toCents(soglia);
}

module.exports = { rideItems, buildLines, summarize, totals, bolloDovuto };
