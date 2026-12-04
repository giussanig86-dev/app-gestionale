/**
 * Risoluzione della regola IVA più specifica.
 * Priorità: regola del tenant > regola generale; poi una voce specifica (bollo, pedaggio…) batte
 * qualsiasi combinazione degli altri campi; infine il numero di campi specifici (non '*').
 */
const FIELDS = ['regimeFiscale', 'tipoAttivita', 'tipoServizio', 'voce'];
const WEIGHT = { regimeFiscale: 1, tipoAttivita: 1, tipoServizio: 1, voce: 4 };

function matches(rule, ctx) {
  return FIELDS.every((f) => !rule[f] || rule[f] === '*' || rule[f] === ctx[f]);
}

function specificity(rule, tenantId) {
  let s = FIELDS.reduce((acc, f) => acc + (rule[f] && rule[f] !== '*' ? WEIGHT[f] : 0), 0);
  if (rule.tenantId && tenantId && String(rule.tenantId) === String(tenantId)) s += 100;
  return s;
}

/**
 * @param {object} ctx { tenantId, regimeFiscale, tipoAttivita, tipoServizio, voce }
 * @param {Array} rules regole attive (generali e del tenant)
 */
function resolveRule(ctx, rules) {
  const candidates = rules.filter((r) => r.attiva !== false
    && (!r.tenantId || String(r.tenantId) === String(ctx.tenantId))
    && matches(r, ctx));
  if (!candidates.length) {
    const err = new Error(`Nessuna regola IVA per ${FIELDS.map((f) => `${f}=${ctx[f]}`).join(', ')}`);
    err.code = 'REGOLA_IVA_MANCANTE';
    throw err;
  }
  candidates.sort((a, b) => specificity(b, ctx.tenantId) - specificity(a, ctx.tenantId));
  const r = candidates[0];
  return {
    aliquota: Number(r.aliquota),
    natura: r.natura || null,
    riferimentoNormativo: r.riferimentoNormativo || null,
    validata: !!r.validata,
    ruleId: r._id ? String(r._id) : undefined,
  };
}

module.exports = { resolveRule };
