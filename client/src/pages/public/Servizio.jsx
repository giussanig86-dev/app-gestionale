import { useParams } from 'react-router-dom';
import { useState } from 'react';
import { api, dt, eur } from '../../api';
import { Message, TrasportoBadge, useAction, useApi } from '../../ui';

/**
 * Servizio inviato all'autista o al fornitore (link da WhatsApp/Telegram/email): presa visione,
 * conferma o rifiuto, e foglio di servizio stampabile.
 */
export default function Servizio() {
  const { token } = useParams();
  const { data, error, reload } = useApi(`/public/servizi/${token}`);
  const [nota, setNota] = useState('');
  const { busy, msg, run } = useAction();
  if (error) return <Pagina><p className="text-red-700">{error.message}</p></Pagina>;
  if (!data) return <Pagina><p className="text-slate-500">Caricamento…</p></Pagina>;
  const s = data.servizio;
  const attivo = !['chiusa', 'annullata'].includes(s.stato);
  const risposta = (esito) => run(async () => { await api(`/public/servizi/${token}/risposta`, { method: 'POST', body: { esito, nota } }); await reload(); }, esito === 'conferma' ? 'Servizio confermato, grazie' : 'Rifiuto inviato');

  return (
    <Pagina>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Foglio di servizio</h1>
          <p className="text-sm text-slate-600">{data.destinatario === 'fornitore' ? 'Servizio affidato in subappalto' : 'Servizio assegnato'}</p>
        </div>
        <button type="button" className="btn-secondary print:hidden" onClick={() => window.print()}>Stampa</button>
      </div>

      <section className="mt-4 rounded-lg border border-slate-200 p-4">
        <div className="text-xs uppercase text-slate-500">Vettore</div>
        <div className="font-medium">{data.vettore.ragioneSociale}</div>
        <div className="text-sm text-slate-600">{[data.vettore.partitaIva && `P.IVA ${data.vettore.partitaIva}`, data.vettore.sede, data.vettore.telefono].filter(Boolean).join(' · ')}</div>
      </section>

      <section className="mt-3 rounded-lg border border-slate-200 p-4">
        {s.stato === 'annullata' && <p className="mb-2 font-semibold text-red-700">SERVIZIO ANNULLATO</p>}
        <dl className="grid grid-cols-[8rem_1fr] gap-y-1.5 text-sm">
          <dt className="text-slate-500">Data e ora</dt><dd className="text-base font-semibold">{dt(s.inizio)}</dd>
          <dt className="text-slate-500">Partenza</dt><dd>{s.partenza || '—'}</dd>
          <dt className="text-slate-500">Arrivo</dt><dd>{s.arrivo || '—'}</dd>
          {s.passeggeri && <><dt className="text-slate-500">Passeggeri</dt><dd>{s.passeggeri}</dd></>}
          {s.riferimentoPasseggero && <><dt className="text-slate-500">Riferimento</dt><dd>{s.riferimentoPasseggero}</dd></>}
          {s.committente && <><dt className="text-slate-500">Committente</dt><dd>{s.committente}</dd></>}
          {s.trasporto && <><dt className="text-slate-500">{s.trasporto.tipo === 'treno' ? 'Treno' : s.trasporto.tipo === 'nave' ? 'Nave' : 'Volo'}</dt><dd><TrasportoBadge t={s.trasporto} />{s.trasporto.dettaglio && <div className="text-xs text-slate-500">{s.trasporto.dettaglio}</div>}</dd></>}
          {s.km && <><dt className="text-slate-500">Km stimati</dt><dd>{s.km}</dd></>}
          {s.autista && <><dt className="text-slate-500">Autista</dt><dd>{s.autista}</dd></>}
          {s.veicolo && <><dt className="text-slate-500">Mezzo</dt><dd>{s.veicolo.targa}{s.veicolo.modello ? ` · ${s.veicolo.modello}` : ''}{s.veicolo.licenza?.numero ? ` · licenza ${s.veicolo.licenza.tipo?.toUpperCase() || ''} ${s.veicolo.licenza.numero} ${s.veicolo.licenza.comune || ''}` : ''}</dd></>}
          {s.compenso != null && <><dt className="text-slate-500">Compenso</dt><dd className="font-semibold">{eur(s.compenso)} IVA incl.</dd></>}
          {s.note && <><dt className="text-slate-500">Note</dt><dd>{s.note}</dd></>}
        </dl>
      </section>

      {attivo && (
        <section className="mt-4 print:hidden">
          {data.confermatoAt && <p className="mb-2 text-sm text-green-700">Confermato il {dt(data.confermatoAt)}.</p>}
          {data.rifiutatoAt && <p className="mb-2 text-sm text-red-700">Rifiutato il {dt(data.rifiutatoAt)}.</p>}
          <input className="input mb-2" placeholder="Nota (facoltativa)" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} />
          <div className="flex gap-2">
            <button type="button" className="btn-primary flex-1 py-3" disabled={busy} onClick={() => risposta('conferma')}>Confermo il servizio</button>
            <button type="button" className="btn-secondary py-3" disabled={busy} onClick={() => risposta('rifiuta')}>Non posso</button>
          </div>
          <Message msg={msg} />
        </section>
      )}
      <p className="mt-6 text-xs text-slate-400">Documento di servizio per il noleggio con conducente. Da esibire su richiesta insieme agli altri documenti di bordo previsti.</p>
    </Pagina>
  );
}

export function Pagina({ children }) {
  return <div className="mx-auto max-w-xl p-4 md:py-8">{children}</div>;
}
