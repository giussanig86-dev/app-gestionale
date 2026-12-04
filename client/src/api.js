/** Client API: token JWT e, per lo studio, il cliente attivo (header X-Tenant-Id). */
const state = { token: localStorage.getItem('token'), tenantId: localStorage.getItem('tenantId') };

export function setToken(t) { state.token = t; t ? localStorage.setItem('token', t) : localStorage.removeItem('token'); }
export function setActiveTenant(id) { state.tenantId = id; id ? localStorage.setItem('tenantId', id) : localStorage.removeItem('tenantId'); }
export function activeTenant() { return state.tenantId; }

export async function api(path, { method = 'GET', body, raw } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(state.tenantId && path.startsWith('/t/') ? { 'X-Tenant-Id': state.tenantId } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !path.startsWith('/auth/login')) {
    setToken(null);
    // le pagine pubbliche (link a servizi, preventivi, prenotazione) restano dove sono
    if (!/^\/(s|q|prenota)\//.test(window.location.pathname)) window.location.href = '/login';
  }
  if (raw) return res;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error || `Errore ${res.status}`);
    err.details = data?.details;
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Download di un file protetto (CSV, PDF). */
export async function download(path, filename) {
  const res = await api(path, { raw: true });
  if (!res.ok) throw new Error(`Download fallito (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

export const eur = (n) => (n ?? 0).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
export const dt = (d) => (d ? new Date(d).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '');
export const day = (d) => (d ? new Date(d).toLocaleDateString('it-IT') : '');
export const hm = (d) => (d ? new Date(d).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '');
/** Data (YYYY-MM-DD) spostata di n giorni. */
export const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const toLocalInput = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
