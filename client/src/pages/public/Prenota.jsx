import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, eur } from '../../api';
import { Field, Message, clean, useAction, useApi, useForm } from '../../ui';
import { Pagina } from './Servizio';

/** Modulo pubblico di richiesta prenotazione (anche in iframe sul sito del cliente NCC). */
export default function Prenota() {
  const { slug } = useParams();
  const { data, error } = useApi(`/public/prenota/${slug}`);
  const f = useForm({ passeggeri: 1, trasportoTipo: '' });
  const { busy, msg, run } = useAction();
  const [fatto, setFatto] = useState(null);
  const v = f.values;
  if (error) return <Pagina><p className="text-red-700">{error.message}</p></Pagina>;
  if (!data) return <Pagina><p className="text-slate-500">Caricamento…</p></Pagina>;
  if (fatto) {
    return (
      <Pagina>
        <h1 className="text-xl font-semibold">Richiesta inviata</h1>
        <p className="mt-2 text-sm">Grazie! {data.ragioneSociale} la ricontatterà per confermare. Riferimento <b>{fatto.numero}</b>.</p>
        {fatto.prezzoIndicativo && <p className="mt-2 text-sm">Prezzo indicativo: <b>{eur(fatto.prezzoIndicativo)}</b> IVA inclusa (salvo conferma).</p>}
      </Pagina>
    );
  }
  const tratta = (x) => { f.setValues({ ...v, partenza: x.da, arrivo: x.a }); };
  return (
    <Pagina>
      <h1 className="text-xl font-semibold">Prenota con {data.ragioneSociale}</h1>
      {data.messaggio && <p className="mt-1 text-sm text-slate-600">{data.messaggio}</p>}
      {data.tratte?.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {data.tratte.map((x) => <button key={`${x.da}-${x.a}`} type="button" className="rounded-full border border-slate-300 px-3 py-1 text-xs hover:bg-slate-100" onClick={() => tratta(x)}>{x.da} → {x.a}{x.prezzo != null ? ` · ${eur(x.prezzo)}` : ''}</button>)}
        </div>
      )}
      <form className="mt-4 space-y-3" onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const r = await api(`/public/prenota/${slug}`, { method: 'POST', body: clean({ ...v, inizio: v.inizio ? new Date(v.inizio).toISOString() : undefined, passeggeri: Number(v.passeggeri || 1), trasportoTipo: v.trasportoNumero ? v.trasportoTipo || 'volo' : undefined, consenso: !!v.consenso }) });
          setFatto(r);
        });
      }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Data e ora di partenza" className="col-span-2"><input className="input" type="datetime-local" {...f.bind('inizio')} required /></Field>
          <Field label="Da" className="col-span-2"><input className="input" {...f.bind('partenza')} required placeholder="Indirizzo, aeroporto o stazione" /></Field>
          <Field label="A" className="col-span-2"><input className="input" {...f.bind('arrivo')} required /></Field>
          <Field label="Passeggeri"><input className="input" type="number" min="1" max="60" {...f.bind('passeggeri')} /></Field>
          <Field label="Volo o treno (se da attendere)">
            <div className="flex gap-1"><select className="input w-20" {...f.bind('trasportoTipo')}><option value="volo">Volo</option><option value="treno">Treno</option></select><input className="input uppercase" {...f.bind('trasportoNumero')} placeholder="AZ1234" /></div>
          </Field>
          <Field label="Nome e cognome" className="col-span-2"><input className="input" {...f.bind('nome')} required autoComplete="name" /></Field>
          <Field label="Email"><input className="input" type="email" {...f.bind('email')} autoComplete="email" /></Field>
          <Field label="Telefono"><input className="input" type="tel" {...f.bind('telefono')} autoComplete="tel" /></Field>
          <Field label="Note" className="col-span-2"><textarea className="input" rows={2} {...f.bind('note')} maxLength={500} /></Field>
        </div>
        {/* campo trappola per i bot: invisibile alle persone */}
        <input type="text" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" {...f.bind('website')} />
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input type="checkbox" className="mt-0.5" checked={!!v.consenso} onChange={(e) => f.set('consenso', e.target.checked)} required />
          <span>Acconsento al trattamento di nome e recapiti da parte di {data.ragioneSociale} solo per gestire questa richiesta (cancellati dopo 90 giorni se non confermata).</span>
        </label>
        <Message msg={msg} />
        {!v.email && !v.telefono && <p className="text-xs text-slate-500">Indica almeno email o telefono.</p>}
        <button className="btn-primary w-full py-3" disabled={busy || (!v.email && !v.telefono)} type="submit">Invia richiesta</button>
        {data.telefono && <p className="text-center text-sm text-slate-500">Oppure chiama il {data.telefono}</p>}
      </form>
    </Pagina>
  );
}
