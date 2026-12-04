/**
 * Exporter PROVVISORIO verso DATEV Koinos.
 *
 * Il tracciato definitivo è quello dell'app "GDS DATEV Import" che lo studio usa già:
 * va chiesto a Giorgio (formato esatto + file di esempio, §6) e implementato come nuovo
 * exporter in questa cartella con la stessa firma `build(data) → files[]`.
 * Fino ad allora produciamo 4 CSV leggibili e completi, utili anche per i controlli.
 */
const { num, date, toCsv } = require('./csv');

function build({ tenant, fattureAttive, fatturePassive, corrispettivi, spese }) {
  const piva = tenant.partitaIva;
  return [
    {
      nome: `${piva}_fatture_attive.csv`,
      contenuto: toCsv(
        ['PIVA_CEDENTE', 'NUMERO', 'DATA', 'TIPO', 'CLIENTE', 'PIVA_CLIENTE', 'CF_CLIENTE', 'ALIQUOTA', 'NATURA', 'IMPONIBILE', 'IMPOSTA', 'BOLLO', 'TOTALE_DOC', 'STATO_SDI', 'UUID_ACUBE'],
        fattureAttive.flatMap((f) => f.riepilogo.map((r, i) => [
          piva, f.numero, date(f.data), f.tipo, f.cliente?.nome, f.cliente?.partitaIva, f.cliente?.codiceFiscale,
          num(r.aliquota), r.natura || '', num(r.imponibile), num(r.imposta), i === 0 ? num(f.bollo || 0) : '', i === 0 ? num(f.totale) : '', f.stato, f.uuid,
        ])),
      ),
      righe: fattureAttive.length,
    },
    {
      nome: `${piva}_fatture_passive.csv`,
      contenuto: toCsv(
        ['PIVA_CESSIONARIO', 'FORNITORE', 'PIVA_FORNITORE', 'NUMERO', 'DATA', 'TIPO_DOC', 'ALIQUOTA', 'NATURA', 'IMPONIBILE', 'IMPOSTA', 'TOTALE_DOC', 'CATEGORIA'],
        fatturePassive.flatMap((f) => (f.riepilogo?.length ? f.riepilogo : [{}]).map((r, i) => [
          piva, f.fornitore?.denominazione, f.fornitore?.partitaIva, f.numero, date(f.data), f.tipoDocumento,
          num(r.aliquota), r.natura || '', num(r.imponibile), num(r.imposta), i === 0 ? num(f.totale) : '', f.categoriaSpesa || '',
        ])),
      ),
      righe: fatturePassive.length,
    },
    {
      nome: `${piva}_corrispettivi_giornalieri.csv`,
      contenuto: toCsv(
        ['PIVA', 'DATA', 'ALIQUOTA', 'NATURA', 'LORDO', 'IMPONIBILE', 'IMPOSTA', 'N_DOCUMENTI', 'CANALE'],
        corrispettivi.map((c) => [piva, date(c.data), num(c.aliquota), c.natura || '', num(c.lordo), num(c.imponibile), num(c.imposta), c.documenti, c.canale]),
      ),
      righe: corrispettivi.length,
    },
    {
      nome: `${piva}_spese.csv`,
      contenuto: toCsv(
        ['PIVA', 'DATA', 'CATEGORIA', 'DESCRIZIONE', 'FORNITORE', 'DOCUMENTO', 'IMPORTO', 'IVA', 'TARGA'],
        spese.map((s) => [piva, date(s.data), s.categoria, s.descrizione, s.fornitore, s.documento, num(s.importo), num(s.iva), s.targa || '']),
      ),
      righe: spese.length,
    },
  ];
}

module.exports = { id: 'generic-csv', descrizione: 'CSV provvisorio (in attesa del tracciato GDS DATEV Import)', build };
