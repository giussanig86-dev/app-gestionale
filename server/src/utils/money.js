/** Aritmetica in centesimi per evitare errori di virgola mobile. */
const toCents = (n) => Math.round(Number(n || 0) * 100);
const fromCents = (c) => Math.round(c) / 100;
const round2 = (n) => fromCents(toCents(n));
const fmt2 = (n) => round2(n).toFixed(2);
module.exports = { toCents, fromCents, round2, fmt2 };
