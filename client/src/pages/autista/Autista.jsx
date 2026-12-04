/** App mobile dell'autista: registra e chiude le corse, vede gli incassi del giorno. */
import { useState } from 'react';
import { api, eur } from '../../api';
import { useAuth } from '../../auth';
import { Badge, useAction, useApi, Message } from '../../ui';
import RideForm from '../tenant/RideForm';

export default function Autista() {
  const { user, logout } = useAuth();
  const { data: summary, reload: reloadS } = useApi('/t/summary');
  const { data: rides, reload } = useApi('/t/rides?limit=30');
  const [tab, setTab] = useState('nuova');
  const { busy, msg, run } = useAction();
  const refresh = () => { reload(); reloadS(); };
  const aperte = (rides || []).filter((r) => r.stato === 'aperta');
  if (user.ruolo === 'studio') return <div className="p-4 text-sm">L'app autista si usa con un account autista.</div>;
  return (
    <div className="mx-auto min-h-screen max-w-md bg-slate-50 pb-20">
      <header className="sticky top-0 z-10 bg-slate-900 px-4 py-3 text-white">
        <div className="flex items-center justify-between">
          <div><div className="text-sm font-semibold">{user.nome} {user.cognome}</div><div className="text-xs text-slate-300">Oggi: {eur(summary?.oggi.totale)} · {summary?.oggi.documenti ?? 0} doc.</div></div>
          <button type="button" className="text-xs underline" onClick={logout}>esci</button>
        </div>
      </header>
      <main className="space-y-3 p-3">
        <Message msg={msg} />
        {tab === 'nuova' && <RideForm compact onDone={refresh} />}
        {tab === 'aperte' && (aperte.length ? aperte.map((r) => (
          <div key={r._id} className="card">
            <div className="text-sm font-medium">{r.partenza} → {r.arrivo}</div>
            <div className="text-xs text-slate-500">{new Date(r.inizio).toLocaleTimeString('it-IT', { timeStyle: 'short' })} · {eur(r.totale)}</div>
            <button type="button" className="btn-primary mt-2 w-full py-3" disabled={busy} onClick={() => run(async () => { const out = await api(`/t/rides/${r._id}/close`, { method: 'POST', body: {} }); refresh(); return out; }, 'Corsa chiusa, documento emesso')}>Chiudi ed emetti</button>
          </div>
        )) : <div className="card text-sm text-slate-500">Nessuna corsa aperta</div>)}
        {tab === 'storico' && (rides || []).filter((r) => r.stato !== 'aperta').map((r) => (
          <div key={r._id} className="card flex items-center justify-between">
            <div><div className="text-sm">{r.partenza} → {r.arrivo}</div><div className="text-xs text-slate-500">{new Date(r.inizio).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}</div></div>
            <div className="text-right"><div className="font-semibold">{eur(r.totale)}</div>{r.documento?.tipo && <Badge value={r.documento.stato} label={`${r.documento.tipo} · ${(r.documento.stato || '').replaceAll('_', ' ')}`} />}</div>
          </div>
        ))}
      </main>
      <nav className="fixed bottom-0 left-0 right-0 mx-auto grid max-w-md grid-cols-3 border-t border-slate-200 bg-white">
        {[['nuova', 'Nuova corsa'], ['aperte', `Aperte (${aperte.length})`], ['storico', 'Storico']].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`py-4 text-sm ${tab === k ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>{l}</button>
        ))}
      </nav>
    </div>
  );
}
