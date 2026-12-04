import { useParams } from 'react-router-dom';
import { api, day, dt, eur } from '../../api';
import { Message, useAction, useApi } from '../../ui';
import { Pagina } from './Servizio';

/** Preventivo visto dal cliente: accetta (diventa una prenotazione) o rifiuta. */
export default function Preventivo() {
  const { token } = useParams();
  const { data, error, reload } = useApi(`/public/preventivi/${token}`);
  const { busy, msg, run } = useAction();
  if (error) return <Pagina><p className="text-red-700">{error.message}</p></Pagina>;
  if (!data) return <Pagina><p className="text-slate-500">Caricamento…</p></Pagina>;
  const s = data.servizio || {};
  const rispondi = (esito) => run(async () => { await api(`/public/preventivi/${token}/risposta`, { method: 'POST', body: { esito } }); await reload(); }, esito === 'accetta' ? 'Grazie! La prenotazione è confermata: verrà contattato per i dettagli.' : 'Risposta registrata.');
  return (
    <Pagina>
      <div className="text-sm text-slate-500">{data.vettore.ragioneSociale}{data.vettore.partitaIva ? ` · P.IVA ${data.vettore.partitaIva}` : ''}</div>
      <h1 className="mt-1 text-xl font-semibold">Preventivo {data.numero}</h1>
      <div className="mt-4 rounded-lg border border-slate-200 p-4 text-sm">
        <p className="font-medium">{dt(s.inizio)}</p>
        <p>{s.partenza} → {s.arrivo}</p>
        <p className="text-slate-600">{[s.passeggeri && `${s.passeggeri} passeggeri`, s.trasportoNumero && `${s.trasportoTipo || 'volo'} ${s.trasportoNumero}`].filter(Boolean).join(' · ')}</p>
        <table className="mt-3 w-full">
          <tbody>
            {(data.righe || []).map((r) => <tr key={r.descrizione}><td className="py-1">{r.descrizione}</td><td className="py-1 text-right">{eur(r.importo)}</td></tr>)}
            <tr className="border-t border-slate-200 font-semibold"><td className="pt-2">Totale IVA inclusa</td><td className="pt-2 text-right">{eur(data.totale)}</td></tr>
          </tbody>
        </table>
        {data.validoFino && <p className="mt-2 text-xs text-slate-500">Valido fino al {day(data.validoFino)}</p>}
      </div>
      {data.stato === 'inviato' ? (
        <div className="mt-4 flex gap-2">
          <button type="button" className="btn-primary flex-1 py-3" disabled={busy} onClick={() => rispondi('accetta')}>Accetto e prenoto</button>
          <button type="button" className="btn-secondary py-3" disabled={busy} onClick={() => rispondi('rifiuta')}>Rifiuto</button>
        </div>
      ) : (
        <p className="mt-4 rounded-md bg-slate-100 p-3 text-sm">Preventivo {data.stato}.</p>
      )}
      <Message msg={msg} />
      {(data.vettore.telefono || data.vettore.email) && <p className="mt-6 text-sm text-slate-500">Per informazioni: {[data.vettore.telefono, data.vettore.email].filter(Boolean).join(' · ')}</p>}
    </Pagina>
  );
}
