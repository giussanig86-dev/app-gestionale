/** Scadenzario: soglie di avviso e rinnovo ricorrente. Funzioni pure. */
const { isoDateRome } = require('../utils/dates');

/** Giorni di calendario (ora italiana) da oggi alla scadenza; negativo se scaduta. */
function giorniA(scadenza, now = new Date()) {
  const a = new Date(`${isoDateRome(now)}T00:00:00Z`);
  const b = new Date(`${isoDateRome(scadenza)}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

/**
 * Soglia di avviso raggiunta (la più stretta). Un avviso per soglia: la chiave di deduplica
 * include la soglia. Scaduta → soglia "scaduta" ripetuta ogni 7 giorni.
 */
function sogliaRaggiunta(deadline, now = new Date()) {
  if (deadline.completata) return null;
  const g = giorniA(deadline.scadenza, now);
  if (g < 0) return { giorni: g, soglia: `scaduta-${Math.floor(-g / 7)}`, livello: 'critico' };
  const soglie = [...(deadline.avvisi?.length ? deadline.avvisi : [30, 15, 7, 1, 0])].sort((x, y) => x - y);
  const s = soglie.find((x) => g <= x);
  if (s === undefined) return null;
  return { giorni: g, soglia: String(s), livello: g <= 7 ? 'critico' : 'avviso' };
}

/** Prossima scadenza dopo il rinnovo (stesso giorno del mese, + ricorrenzaMesi). */
function prossimaScadenza(scadenza, mesi) {
  if (!mesi) return null;
  const d = new Date(scadenza);
  const day = d.getUTCDate();
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + mesi, 1, d.getUTCHours(), d.getUTCMinutes()));
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, last));
  return x;
}

const ETICHETTE = {
  revisione: 'Revisione', assicurazione: 'Assicurazione RCA', bollo: 'Bollo auto', tagliando: 'Tagliando', licenza: 'Licenza/autorizzazione',
  ztl: 'Permesso ZTL', patente: 'Patente', cqc: 'CQC', kb: 'Certificato KB (CAP)', visita_medica: 'Visita medica', altro: 'Scadenza',
};

module.exports = { giorniA, sogliaRaggiunta, prossimaScadenza, ETICHETTE };
