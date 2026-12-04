const TZ = 'Europe/Rome';

/** Data locale italiana YYYY-MM-DD di un istante. */
function isoDateRome(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
}

/** YYYY-MM-DDTHH:mm:ss nell'ora italiana. */
function isoDateTimeRome(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(d)).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

function addDays(d, n) {
  const x = new Date(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x;
}

/** Giorni interi (arrotondati per eccesso) da `from` a `to`. */
function daysUntil(to, from = new Date()) {
  return Math.ceil((new Date(to) - new Date(from)) / 86400000);
}

module.exports = { TZ, isoDateRome, isoDateTimeRome, addDays, daysUntil };
