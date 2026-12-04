/** Utility CSV all'italiana: separatore ";", virgola decimale, date gg/mm/aaaa. */
const num = (n) => (n === undefined || n === null || n === '' ? '' : Number(n).toFixed(2).replace('.', ','));
const date = (d) => {
  if (!d) return '';
  const s = typeof d === 'string' ? d.slice(0, 10) : new Date(d).toISOString().slice(0, 10);
  const [y, m, g] = s.split('-');
  return `${g}/${m}/${y}`;
};
const cell = (v) => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (header, rows) => [header, ...rows].map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';

module.exports = { num, date, cell, toCsv };
