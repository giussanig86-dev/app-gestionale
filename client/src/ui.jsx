import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

export function useApi(path, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => {
    if (!path) return Promise.resolve();
    setLoading(true);
    return api(path).then((d) => { setData(d); setError(null); }).catch(setError).finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

/** Esegue un'azione mostrando errore/esito. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function run(fn, ok) {
    setBusy(true); setMsg(null);
    try { const r = await fn(); if (ok) setMsg({ type: 'ok', text: ok }); return r; }
    catch (e) { setMsg({ type: 'err', text: e.message, details: e.details }); return undefined; }
    finally { setBusy(false); }
  }
  return { busy, msg, run, setMsg };
}

export function Message({ msg }) {
  if (!msg) return null;
  const cls = msg.type === 'ok' ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800';
  return (
    <div className={`my-2 rounded-md border px-3 py-2 text-sm ${cls}`}>
      {msg.text}
      {Array.isArray(msg.details) && <ul className="mt-1 list-disc pl-5">{msg.details.map((d) => <li key={String(d)}>{String(d)}</li>)}</ul>}
    </div>
  );
}

export function PageTitle({ children, actions }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-xl font-semibold">{children}</h1>
      <div className="flex gap-2">{actions}</div>
    </div>
  );
}

const BADGE = {
  verde: 'bg-green-100 text-green-800', giallo: 'bg-amber-100 text-amber-800', rosso: 'bg-red-100 text-red-800',
  ONLINE: 'bg-green-100 text-green-800', OPEN: 'bg-green-100 text-green-800', OFFLINE: 'bg-red-100 text-red-800', ERROR: 'bg-red-100 text-red-800',
  DISCARDED: 'bg-red-100 text-red-800', PENDING: 'bg-amber-100 text-amber-800', openapi: 'bg-indigo-100 text-indigo-800',
  inviato: 'bg-green-100 text-green-800', consegnato: 'bg-green-100 text-green-800', accettato: 'bg-green-100 text-green-800',
  in_invio: 'bg-blue-100 text-blue-800', da_inviare: 'bg-slate-100 text-slate-700', non_consegnato: 'bg-amber-100 text-amber-800',
  errore: 'bg-red-100 text-red-800', scartato: 'bg-red-100 text-red-800', rifiutato: 'bg-red-100 text-red-800',
  annullato: 'bg-slate-200 text-slate-600', reso: 'bg-slate-200 text-slate-600', archiviato: 'bg-slate-200 text-slate-600',
  ok: 'bg-green-100 text-green-800', in_scadenza: 'bg-amber-100 text-amber-800', scaduta: 'bg-red-100 text-red-800', errore_auth: 'bg-red-100 text-red-800',
  aperta: 'bg-blue-100 text-blue-800', chiusa: 'bg-green-100 text-green-800', annullata: 'bg-slate-200 text-slate-600',
  bloccato: 'bg-red-100 text-red-800', in_attesa: 'bg-amber-100 text-amber-800',
  prenotata: 'bg-amber-100 text-amber-800', assegnata: 'bg-indigo-100 text-indigo-800',
  proposto: 'bg-amber-100 text-amber-800', completato: 'bg-green-100 text-green-800', revocato: 'bg-slate-200 text-slate-600',
  richiesta: 'bg-amber-100 text-amber-800', bozza: 'bg-slate-100 text-slate-700', scaduto: 'bg-slate-200 text-slate-600', convertito: 'bg-green-100 text-green-800',
  critico: 'bg-red-100 text-red-800', avviso: 'bg-amber-100 text-amber-800', info: 'bg-blue-100 text-blue-800',
  'in volo': 'bg-blue-100 text-blue-800', 'in viaggio': 'bg-blue-100 text-blue-800', atterrato: 'bg-green-100 text-green-800', arrivato: 'bg-green-100 text-green-800',
  cancellato: 'bg-red-100 text-red-800', soppresso: 'bg-red-100 text-red-800', dirottato: 'bg-red-100 text-red-800', programmato: 'bg-slate-100 text-slate-700',
};

export function Badge({ value, label }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[value] || 'bg-slate-100 text-slate-700'}`}>{label || String(value ?? '').replaceAll('_', ' ')}</span>;
}

export function Semaforo({ livello }) {
  const c = { verde: 'bg-green-500', giallo: 'bg-amber-400', rosso: 'bg-red-500' }[livello] || 'bg-slate-300';
  return <span title={livello} className={`inline-block h-3 w-3 rounded-full ${c}`} />;
}

export function Field({ label, children, className = '' }) {
  return <label className={`block ${className}`}><span className="label">{label}</span>{children}</label>;
}

export function Table({ columns, rows, empty = 'Nessun elemento', rowKey = (r) => r._id }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="min-w-full divide-y divide-slate-200">
        <thead className="bg-slate-50"><tr>{columns.map((c) => <th key={c.key || c.label} className="th">{c.label}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">
          {(rows || []).length === 0 && <tr><td className="td text-slate-500" colSpan={columns.length}>{empty}</td></tr>}
          {(rows || []).map((r) => (
            <tr key={rowKey(r)} className="hover:bg-slate-50">
              {columns.map((c) => <td key={c.key || c.label} className="td">{c.render ? c.render(r) : r[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Stato del volo/treno di una corsa (badge compatto). */
export function TrasportoBadge({ t }) {
  if (!t?.numero) return null;
  const ora = t.stimato ? new Date(t.stimato).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '';
  const testo = `${t.tipo === 'treno' ? '🚆' : t.tipo === 'nave' ? '⛴' : '✈'} ${t.numero}${t.stato ? ` · ${t.stato}` : ''}${t.ritardoMin ? ` +${t.ritardoMin}′` : ''}${ora ? ` · ${ora}` : ''}`;
  return <span title={[t.dettaglio, t.errore].filter(Boolean).join(' — ')} className={`inline-block rounded-full px-2 py-0.5 text-xs ${t.errore ? 'bg-slate-100 text-slate-500' : BADGE[t.stato] || 'bg-sky-50 text-sky-800'}`}>{testo}</span>;
}

/** Form controllato minimale: f.bind('campo') o f.bind('sede.via'). */
export function useForm(initial) {
  const [values, setValues] = useState(initial);
  const get = (path) => path.split('.').reduce((o, k) => o?.[k], values);
  const set = (path, v) => setValues((prev) => {
    const next = structuredClone(prev);
    const keys = path.split('.');
    let o = next;
    keys.slice(0, -1).forEach((k) => { o[k] = o[k] ?? {}; o = o[k]; });
    o[keys.at(-1)] = v;
    return next;
  });
  const bind = (path, { number } = {}) => ({
    value: get(path) ?? '',
    onChange: (e) => set(path, number ? (e.target.value === '' ? undefined : Number(e.target.value)) : e.target.value),
  });
  return { values, setValues, set, get, bind };
}

/** Rimuove stringhe vuote (zod non le accetta come "assente"). */
export function clean(obj) {
  if (Array.isArray(obj)) return obj.map(clean);
  if (obj && typeof obj === 'object') {
    return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== '' && v !== undefined).map(([k, v]) => [k, clean(v)]));
  }
  return obj;
}
