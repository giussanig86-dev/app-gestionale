import { useState } from 'react';
import { api } from '../../api';
import { Field, Message, clean, useAction, useApi, useForm } from '../../ui';

const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

/** Registrazione corsa: "Chiudi ed emetti" crea la corsa e invia subito fattura o scontrino. */
export default function RideForm({ onDone, compact = false, showDriver = false, prenotazione = false }) {
  const { data: customers, reload: reloadCustomers } = useApi('/t/customers?attivo=true');
  const { data: vehicles } = useApi('/t/vehicles?attivo=true');
  const { data: users } = useApi(showDriver ? '/t/users' : null);
  const f = useForm({ inizio: nowLocal(), tipoServizio: 'urbano', metodoPagamento: 'contanti', documentoRichiesto: 'auto', extra: [], prezziIvaInclusa: true });
  const { busy, msg, run, setMsg } = useAction();
  const [nuovoCliente, setNuovoCliente] = useState(false);
  const v = f.values;

  async function save(chiudi, prenota = false) {
    const { trasportoTipo, trasportoNumero, ...rest } = v;
    const body = clean({
      ...rest,
      ...(prenota ? { stato: 'prenotata' } : {}),
      passeggeri: v.passeggeri ? Number(v.passeggeri) : undefined,
      durataStimataMin: v.durataStimataMin ? Number(v.durataStimataMin) : undefined,
      trasporto: trasportoNumero ? { tipo: trasportoTipo || 'volo', numero: trasportoNumero } : undefined,
      inizio: new Date(v.inizio).toISOString(),
      tariffa: Number(v.tariffa || 0),
      pedaggi: Number(v.pedaggi || 0),
      km: v.km ? Number(v.km) : undefined,
      extra: (v.extra || []).filter((e) => e.importo).map((e) => ({ descrizione: e.descrizione || 'Supplemento', importo: Number(e.importo) })),
    });
    const r = await run(() => api(`/t/rides${chiudi ? '?chiudi=true' : ''}`, { method: 'POST', body }));
    if (!r) return;
    const d = r.document;
    setMsg({ type: d?.stato === 'errore' ? 'err' : 'ok', text: d ? `${d.tipo === 'fattura' ? 'Fattura' : 'Scontrino'} ${d.numero || ''}: ${d.stato.replaceAll('_', ' ')}${d.errore ? ` — ${d.errore.messaggio}` : ''}` : prenota ? 'Prenotazione salvata: assegnala dal planning' : 'Corsa salvata' });
    f.setValues({ ...f.values, tariffa: '', pedaggi: '', km: '', extra: [], partenza: '', arrivo: '', passeggeri: '', trasportoNumero: '', inizio: nowLocal(), customerId: v.customerId });
    onDone?.(r);
  }

  const grid = compact ? 'grid grid-cols-2 gap-3' : 'grid gap-3 md:grid-cols-4';
  return (
    <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); save(true); }}>
      <div className={grid}>
        <Field label="Inizio"><input className="input" type="datetime-local" {...f.bind('inizio')} required /></Field>
        <Field label="Servizio"><select className="input" {...f.bind('tipoServizio')}><option value="urbano">Urbano</option><option value="extraurbano">Extraurbano</option></select></Field>
        <Field label="Partenza"><input className="input" {...f.bind('partenza')} /></Field>
        <Field label="Arrivo"><input className="input" {...f.bind('arrivo')} /></Field>
        <Field label="Km"><input className="input" inputMode="decimal" type="number" step="0.1" {...f.bind('km')} /></Field>
        <Field label="Tariffa € (IVA incl.)"><input className="input text-lg font-semibold" inputMode="decimal" type="number" step="0.01" min="0" {...f.bind('tariffa')} required /></Field>
        <Field label="Pedaggi €"><input className="input" inputMode="decimal" type="number" step="0.01" min="0" {...f.bind('pedaggi')} /></Field>
        <Field label="Pagamento"><select className="input" {...f.bind('metodoPagamento')}>
          <option value="contanti">Contanti</option><option value="carta">Carta/POS</option><option value="app">App/piattaforma</option><option value="bonifico">Bonifico</option><option value="da_incassare">Da incassare</option>
        </select></Field>
        <Field label="Committente" className={compact ? 'col-span-2' : 'md:col-span-2'}>
          <div className="flex gap-2">
            <select className="input" {...f.bind('customerId')}>
              <option value="">Privato (scontrino)</option>
              {(customers || []).map((c) => <option key={c._id} value={c._id}>{c.nomeVisualizzato}{c.tipo === 'b2b' ? ' · fattura' : ''}</option>)}
            </select>
            <button type="button" className="btn-secondary" onClick={() => setNuovoCliente(!nuovoCliente)}>+</button>
          </div>
        </Field>
        <Field label="Veicolo"><select className="input" {...f.bind('vehicleId')}><option value="">—</option>{(vehicles || []).map((x) => <option key={x._id} value={x._id}>{x.targa}</option>)}</select></Field>
        <Field label="Documento"><select className="input" {...f.bind('documentoRichiesto')}>
          <option value="auto">Automatico</option><option value="scontrino">Scontrino</option><option value="fattura">Fattura</option><option value="nessuno">Nessuno</option>
        </select></Field>
        <Field label="Passeggeri"><input className="input" type="number" min="1" max="60" {...f.bind('passeggeri')} /></Field>
        <Field label="Volo / treno da attendere">
          <div className="flex gap-2">
            <select className="input w-24" {...f.bind('trasportoTipo')}><option value="volo">Volo</option><option value="treno">Treno</option><option value="nave">Nave</option></select>
            <input className="input uppercase" placeholder="es. AZ1234" {...f.bind('trasportoNumero')} />
          </div>
        </Field>
        {prenotazione && <Field label="Durata stimata (min)"><input className="input" type="number" min="5" step="5" placeholder="60" {...f.bind('durataStimataMin')} /></Field>}
        {showDriver && <Field label="Autista"><select className="input" {...f.bind('driverId')}><option value="">—</option>{(users || []).filter((u) => u.ruolo !== 'studio').map((u) => <option key={u._id} value={u._id}>{u.nome} {u.cognome}</option>)}</select></Field>}
      </div>
      {nuovoCliente && <QuickCustomer onCreated={async (c) => { await reloadCustomers(); f.set('customerId', c._id); setNuovoCliente(false); }} />}
      <div>
        <span className="label">Extra</span>
        {(v.extra || []).map((e, i) => (
          // eslint-disable-next-line react/no-array-index-key
          <div key={i} className="mb-2 flex gap-2">
            <input className="input" placeholder="Descrizione" {...f.bind(`extra.${i}.descrizione`)} />
            <input className="input w-32" type="number" step="0.01" placeholder="€" {...f.bind(`extra.${i}.importo`)} />
          </div>
        ))}
        <button type="button" className="text-sm underline" onClick={() => f.set('extra', [...(v.extra || []), { descrizione: '', importo: '' }])}>+ aggiungi extra</button>
      </div>
      <Message msg={msg} />
      <div className="flex flex-wrap gap-2">
        {prenotazione ? (
          <button className="btn-primary px-5 py-3 text-base" disabled={busy} type="button" onClick={() => save(false, true)}>Salva prenotazione</button>
        ) : (
          <>
            <button className="btn-primary px-5 py-3 text-base" disabled={busy} type="submit">Chiudi corsa ed emetti</button>
            <button className="btn-secondary" disabled={busy} type="button" onClick={() => save(false)}>Salva come aperta</button>
            {showDriver && <button className="btn-secondary" disabled={busy} type="button" onClick={() => save(false, true)}>Salva come prenotazione</button>}
          </>
        )}
      </div>
    </form>
  );
}

function QuickCustomer({ onCreated }) {
  const f = useForm({ tipo: 'b2b', sede: { nazione: 'IT' } });
  const { busy, msg, run } = useAction();
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
      <div className="grid gap-2 md:grid-cols-4">
        <Field label="Tipo"><select className="input" {...f.bind('tipo')}><option value="b2b">Azienda (fattura)</option><option value="privato">Privato</option></select></Field>
        <Field label="Denominazione / Nome"><input className="input" {...f.bind('denominazione')} /></Field>
        <Field label="P.IVA"><input className="input" {...f.bind('partitaIva')} /></Field>
        <Field label="Codice fiscale"><input className="input uppercase" {...f.bind('codiceFiscale')} /></Field>
        <Field label="Codice destinatario"><input className="input uppercase" {...f.bind('codiceDestinatario')} /></Field>
        <Field label="Via"><input className="input" {...f.bind('sede.via')} /></Field>
        <Field label="CAP"><input className="input" {...f.bind('sede.cap')} /></Field>
        <Field label="Comune"><input className="input" {...f.bind('sede.comune')} /></Field>
      </div>
      <Message msg={msg} />
      <button type="button" className="btn-secondary mt-2" disabled={busy} onClick={async () => { const c = await run(() => api('/t/customers', { method: 'POST', body: clean(f.values) })); if (c) onCreated(c); }}>Salva committente</button>
    </div>
  );
}
