const Setting = require('../models/Setting');
const defaults = require('../fiscal/defaultSettings');

async function getSetting(key) {
  const s = await Setting.findOne({ key }).lean();
  if (s) return s.value;
  if (key in defaults) return defaults[key].value;
  throw new Error(`Impostazione sconosciuta: ${key}`);
}

async function getSettings(keys) {
  const rows = await Setting.find({ key: { $in: keys } }).lean();
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(keys.map((k) => [k, k in map ? map[k] : defaults[k]?.value]));
}

async function listSettings() {
  const rows = await Setting.find().lean();
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return Object.entries(defaults).map(([key, d]) => ({ key, value: key in map ? map[key] : d.value, default: d.value, descrizione: d.descrizione }));
}

async function setSetting(key, value) {
  if (!(key in defaults)) throw new Error(`Impostazione sconosciuta: ${key}`);
  return Setting.findOneAndUpdate({ key }, { value, descrizione: defaults[key].descrizione }, { upsert: true, new: true });
}

module.exports = { getSetting, getSettings, listSettings, setSetting };
