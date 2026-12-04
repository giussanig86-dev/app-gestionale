import { useState } from 'react';
import { api, dt, eur, toLocalInput } from '../../api';
import { Badge, Field, Message, PageTitle, Table, clean, useAction, useApi, useForm } from '../../ui';

const TABS = [['preventivi', 'Preventivi e richieste'], ['tariffe', 'Tariffario'], ['online', 'Prenotazioni online']];

export default function Preventivi() {
  const [tab, setTab] = useState('preventivi');
  return (
    <>
      <PageTitle>Preventivi e tariffe</PageTitle>
      <div className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
        {TABS.map(([k, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === k ? 'border-slate-900 font-medium' : 'border-transparent text-slate-500'}`}>{l}</button>)}
      </div>
      {tab === 'preventivi' && <ElencoPreventivi />}
      {tab === 'tariffe' && <Tariffe />}
      {tab === 'online' && <Online />}
    </>
  );
}

const chi = (q) => q.customerId?.denominazione || [q.customerId?.nome, q.customerId?.cognome].filter(Boolean).join(' ') || q.contatto?.nome || '—';

function ElencoPreventivi() {
  const [filtro, setFiltro] = useState('richiesta,bozza,inviato');
  const { data, reload } = useApi(`/t/quotes${filtro ? `?stato=${filtro}` : ''}`);
  const [edit, setEdit] = useState(null);
  const [inviato, setInviato] = useState(null);
  const { busy, msg, run } = useAction();

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select className="input w-56" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="richiesta,bozza,inviato">Da lavorare</option>
          <option value="richiesta">Richieste online</option>
          <option value="accettato,convertito">Accettati</option>
          <option value="">Tutti</option>
        </select>
        <button type="button" className="btn-primary" onClick={() => setEdit({})}>+ Nuovo preventivo</button>
      </div>
      {edit && <Editor quote={edit} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await reload(); }} />}
      <Table rows={data} empty="Nessun preventivo" columns={[
        { label: 'N.', render: (q) => <span>{q.numero}{q.origine === 'online' && <span className="ml-1 text-xs text-slate-500">online</span>}</span> },
        { label: 'Stato', render: (q) => <Badge value={q.stato} /> },
        { label: 'Cliente', render: (q) => <span>{chi(q)}<div className="text-xs text-slate-500">{[q.contatto?.telefono, q.contatto?.email].filter(Boolean).join(' · ')}</div></span> },
        { label: 'Servizio', render: (q) => <span>{dt(q.servizio?.inizio)}<div className="text-xs text-slate-500">{q.servizio?.partenza} → {q.servizio?.arrivo}{q.servizio?.passeggeri ? ` · ${q.servizio.passeggeri} pax` : ''}{q.servizio?.trasportoNumero ? ` · ${q.servizio.trasportoNumero}` : ''}</div></span> },
        { label: 'Totale', render: (q) => (q.totale ? eur(q.totale) : <span className="text-amber-700">da quotare</span>) },
        { label: '', render: (q) => (
          <span className="flex flex-wrap gap-1">
            {['richiesta', 'bozza', 'inviato'].includes(q.stato) && <button type="button" className="btn-secondary" onClick={() => setEdit(q)}>Modifica</button>}
            {['bozza', 'inviato', 'richiesta'].includes(q.stato) && q.totale > 0 && <button type="button" className="btn-secondary" disabled={busy} onClick={async () => { const r = await run(() => api(`/t/quotes/${q._id}/send`, { method: 'POST' })); if (r) { setInviato({ ...r, telefono: q.contatto?.telefono }); reload(); } }}>{q.stato === 'inviato' ? 'Reinvia' : 'Invia'}</button>}
            {['richiesta', 'bozza', 'inviato'].includes(q.stato) && <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api(`/t/quotes/${q._id}/convert`, { method: 'POST' }); await reload(); }, 'Corsa prenotata: assegnala dal planning')}>Conferma → corsa</button>}
            {['richiesta', 'bozza', 'inviato'].includes(q.stato) && <button type="button" className="text-xs text-red-700 underline" onClick={() => run(async () => { await api(`/t/quotes/${q._id}/reject`, { method: 'POST' }); await reload(); })}>rifiuta</button>}
          </span>
        ) },
      ]} />
      <Message msg={msg} />
      {inviato && (
        <div className="card mt-3 text-sm">
          <p>{inviato.emailInviata ? 'Preventivo inviato per email. ' : 'Email non inviata (manca l\'indirizzo o l\'SMTP): mandalo tu. '}Il cliente lo accetta dal link e diventa una corsa prenotata.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input className="input flex-1" readOnly value={inviato.url} onFocus={(e) => e.target.select()} />
            <button type="button" className="btn-secondary" onClick={() => navigator.clipboard?.writeText(inviato.testo)}>Copia testo</button>
            <a className="btn-secondary" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${String(inviato.telefono || '').replace(/\D/g, '').replace(/^(?!39)(\d{9,10})$/, '39$1')}?text=${encodeURIComponent(inviato.testo)}`}>WhatsApp</a>
          </div>
        </div>
      )}
    </>
  );
}

function Editor({ quote, onClose, onSaved }) {
  const { data: customers } = useApi('/t/customers?attivo=true');
  const { data: tariffs } = useApi('/t/tariffs');
  const f = useForm({
    customerId: quote.customerId?._id || quote.customerId || '',
    contatto: quote.contatto || {},
    servizio: { tipoServizio: 'extraurbano', trasportoTipo: 'volo', ...(quote.servizio || {}), inizio: quote.servizio?.inizio ? toLocalInput(quote.servizio.inizio) : '' },
    tariffId: quote.tariffId || '',
    righe: quote.righe || [],
    note: quote.note || '',
  });
  const [calcolo, setCalcolo] = useState(null);
  const { busy, msg, run } = useAction();
  const v = f.values;
  const totale = (v.righe || []).reduce((s, r) => s + Number(r.importo || 0), 0);
  const servizio = () => clean({
    ...v.servizio,
    inizio: v.servizio.inizio ? new Date(v.servizio.inizio).toISOString() : undefined,
    km: v.servizio.km ? Number(v.servizio.km) : undefined,
    passeggeri: v.servizio.passeggeri ? Number(v.servizio.passeggeri) : undefined,
    trasportoTipo: v.servizio.trasportoNumero ? v.servizio.trasportoTipo : undefined,
  });

  async function calcola() {
    const r = await run(() => api('/t/quotes/calc', { method: 'POST', body: clean({ servizio: servizio(), tariffId: v.tariffId }) }));
    if (!r) return;
    setCalcolo(r);
    if (r.righe?.length) f.set('righe', r.righe);
  }
  async function salva() {
    const body = clean({ customerId: v.customerId, contatto: v.contatto, servizio: servizio(), tariffId: v.tariffId, righe: (v.righe || []).filter((r) => r.descrizione).map((r) => ({ descrizione: r.descrizione, importo: Number(r.importo || 0) })), note: v.note });
    const r = await run(() => api(quote._id ? `/t/quotes/${quote._id}` : '/t/quotes', { method: quote._id ? 'PATCH' : 'POST', body }));
    if (r) onSaved(r);
  }

  return (
    <div className="card mb-4 space-y-3">
      <div className="flex items-center justify-between"><h2 className="font-semibold">{quote.numero ? `Preventivo ${quote.numero}` : 'Nuovo preventivo'}</h2><button type="button" className="text-sm underline" onClick={onClose}>chiudi</button></div>
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="Committente"><select className="input" {...f.bind('customerId')}><option value="">Privato / contatto</option>{(customers || []).map((c) => <option key={c._id} value={c._id}>{c.nomeVisualizzato || c.denominazione}</option>)}</select></Field>
        {!v.customerId && <>
          <Field label="Nome"><input className="input" {...f.bind('contatto.nome')} /></Field>
          <Field label="Email"><input className="input" type="email" {...f.bind('contatto.email')} /></Field>
          <Field label="Telefono"><input className="input" {...f.bind('contatto.telefono')} /></Field>
        </>}
        <Field label="Data e ora"><input className="input" type="datetime-local" {...f.bind('servizio.inizio')} /></Field>
        <Field label="Partenza"><input className="input" {...f.bind('servizio.partenza')} /></Field>
        <Field label="Arrivo"><input className="input" {...f.bind('servizio.arrivo')} /></Field>
        <Field label="Km"><input className="input" type="number" step="0.1" {...f.bind('servizio.km')} /></Field>
        <Field label="Passeggeri"><input className="input" type="number" min="1" {...f.bind('servizio.passeggeri')} /></Field>
        <Field label="Servizio"><select className="input" {...f.bind('servizio.tipoServizio')}><option value="extraurbano">Extraurbano</option><option value="urbano">Urbano</option></select></Field>
        <Field label="Volo / treno"><div className="flex gap-2"><select className="input w-24" {...f.bind('servizio.trasportoTipo')}><option value="volo">Volo</option><option value="treno">Treno</option><option value="nave">Nave</option></select><input className="input uppercase" {...f.bind('servizio.trasportoNumero')} /></div></Field>
        <Field label="Tariffa"><select className="input" {...f.bind('tariffId')}><option value="">Predefinita</option>{(tariffs || []).filter((t) => t.attiva).map((t) => <option key={t._id} value={t._id}>{t.nome}</option>)}</select></Field>
      </div>
      <div>
        <div className="mb-1 flex items-center gap-3"><span className="label mb-0">Voci (IVA inclusa)</span><button type="button" className="btn-secondary" disabled={busy} onClick={calcola}>Calcola dal tariffario</button></div>
        {calcolo?.nessunaTariffa && <p className="text-sm text-amber-700">Nessuna tariffa attiva: creala nel tab «Tariffario» o inserisci le voci a mano.</p>}
        {calcolo?.mancaKm && <p className="text-sm text-amber-700">Tratta non a prezzo fisso: indica i km.</p>}
        {(v.righe || []).map((r, i) => (
          // eslint-disable-next-line react/no-array-index-key
          <div key={i} className="mb-2 flex gap-2">
            <input className="input" {...f.bind(`righe.${i}.descrizione`)} />
            <input className="input w-32" type="number" step="0.01" {...f.bind(`righe.${i}.importo`)} />
            <button type="button" className="text-sm text-red-700" onClick={() => f.set('righe', v.righe.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <button type="button" className="text-sm underline" onClick={() => f.set('righe', [...(v.righe || []), { descrizione: 'Servizio NCC', importo: '' }])}>+ voce</button>
        <div className="mt-2 text-lg font-semibold">Totale {eur(totale)}</div>
      </div>
      <Field label="Note per il cliente"><input className="input" {...f.bind('note')} /></Field>
      <Message msg={msg} />
      <button type="button" className="btn-primary" disabled={busy} onClick={salva}>Salva</button>
    </div>
  );
}

function Tariffe() {
  const { data, reload } = useApi('/t/tariffs');
  const [edit, setEdit] = useState(null);
  return (
    <>
      <div className="mb-3"><button type="button" className="btn-primary" onClick={() => setEdit({})}>+ Nuova tariffa</button></div>
      {edit && <TariffaForm t={edit} onDone={async () => { setEdit(null); await reload(); }} onClose={() => setEdit(null)} />}
      <Table rows={data} empty="Nessuna tariffa: creane una per calcolare i preventivi" columns={[
        { label: 'Nome', render: (t) => <span>{t.nome} {t.predefinita && <Badge value="ok" label="predefinita" />} {!t.attiva && <Badge value="annullato" label="disattiva" />}</span> },
        { label: 'A km', render: (t) => `${eur(t.quotaFissa)} + ${eur(t.perKm)}/km (min ${eur(t.minimo)})` },
        { label: 'Maggiorazioni', render: (t) => `notte ${t.maggiorazioneNotturnaPct}% · festivi ${t.maggiorazioneFestivaPct}%` },
        { label: 'Tratte fisse', render: (t) => t.tratte?.length || 0 },
        { label: '', render: (t) => <button type="button" className="btn-secondary" onClick={() => setEdit(t)}>Modifica</button> },
      ]} />
    </>
  );
}

function TariffaForm({ t, onDone, onClose }) {
  const f = useForm({ nome: '', tipoServizio: '*', quotaFissa: 0, perKm: 0, minimo: 0, passeggeriInclusi: 4, supplementoPasseggero: 0, maggiorazioneNotturnaPct: 0, maggiorazioneFestivaPct: 0, arrotondamento: 0, tratte: [], predefinita: false, attiva: true, ...t });
  const { busy, msg, run } = useAction();
  const v = f.values;
  const num = (k) => f.bind(k, { number: true });
  async function salva() {
    const keys = ['nome', 'tipoServizio', 'quotaFissa', 'perKm', 'minimo', 'passeggeriInclusi', 'supplementoPasseggero', 'maggiorazioneNotturnaPct', 'maggiorazioneFestivaPct', 'predefinita', 'attiva'];
    const body = Object.fromEntries(keys.map((k) => [k, v[k]]));
    body.arrotondamento = Number(v.arrotondamento);
    body.tratte = (v.tratte || []).filter((x) => x.da && x.a).map((x) => ({ da: x.da, a: x.a, prezzo: Number(x.prezzo || 0), bidirezionale: x.bidirezionale !== false }));
    const r = await run(() => api(t._id ? `/t/tariffs/${t._id}` : '/t/tariffs', { method: t._id ? 'PATCH' : 'POST', body: clean(body) }));
    if (r) onDone();
  }
  return (
    <div className="card mb-4 space-y-3">
      <div className="flex items-center justify-between"><h2 className="font-semibold">{t._id ? t.nome : 'Nuova tariffa'}</h2><button type="button" className="text-sm underline" onClick={onClose}>chiudi</button></div>
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="Nome"><input className="input" {...f.bind('nome')} /></Field>
        <Field label="Vale per"><select className="input" {...f.bind('tipoServizio')}><option value="*">Tutti i servizi</option><option value="urbano">Urbano</option><option value="extraurbano">Extraurbano</option></select></Field>
        <Field label="Quota fissa €"><input className="input" type="number" step="0.01" {...num('quotaFissa')} /></Field>
        <Field label="€ al km"><input className="input" type="number" step="0.01" {...num('perKm')} /></Field>
        <Field label="Minimo €"><input className="input" type="number" step="0.01" {...num('minimo')} /></Field>
        <Field label="Passeggeri inclusi"><input className="input" type="number" min="1" {...num('passeggeriInclusi')} /></Field>
        <Field label="Supplemento per passeggero €"><input className="input" type="number" step="0.01" {...num('supplementoPasseggero')} /></Field>
        <Field label="Arrotonda per eccesso a"><select className="input" {...f.bind('arrotondamento')}><option value="0">nessuno</option><option value="0.5">0,50 €</option><option value="1">1 €</option><option value="5">5 €</option></select></Field>
        <Field label="Notturno 22-6 (%)"><input className="input" type="number" {...num('maggiorazioneNotturnaPct')} /></Field>
        <Field label="Domeniche e festivi (%)"><input className="input" type="number" {...num('maggiorazioneFestivaPct')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!v.predefinita} onChange={(e) => f.set('predefinita', e.target.checked)} /> predefinita</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.attiva !== false} onChange={(e) => f.set('attiva', e.target.checked)} /> attiva</label>
      </div>
      <div>
        <span className="label">Tratte a prezzo fisso (es. Aeroporto Malpensa ↔ Milano centro)</span>
        {(v.tratte || []).map((x, i) => (
          // eslint-disable-next-line react/no-array-index-key
          <div key={i} className="mb-2 flex flex-wrap gap-2">
            <input className="input flex-1" placeholder="Da" {...f.bind(`tratte.${i}.da`)} />
            <input className="input flex-1" placeholder="A" {...f.bind(`tratte.${i}.a`)} />
            <input className="input w-28" type="number" step="0.01" placeholder="€" {...f.bind(`tratte.${i}.prezzo`)} />
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={x.bidirezionale !== false} onChange={(e) => f.set(`tratte.${i}.bidirezionale`, e.target.checked)} /> A/R</label>
            <button type="button" className="text-sm text-red-700" onClick={() => f.set('tratte', v.tratte.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <button type="button" className="text-sm underline" onClick={() => f.set('tratte', [...(v.tratte || []), { da: '', a: '', prezzo: '', bidirezionale: true }])}>+ tratta</button>
      </div>
      <Message msg={msg} />
      <button type="button" className="btn-primary" disabled={busy} onClick={salva}>Salva tariffa</button>
    </div>
  );
}

function Online() {
  const { data, reload } = useApi('/t/settings/operativita');
  const { data: tariffs } = useApi('/t/tariffs');
  if (!data) return <p className="text-sm text-slate-500">Caricamento…</p>;
  return <OnlineForm po={data.prenotazioniOnline || {}} tariffs={tariffs || []} reload={reload} />;
}

function OnlineForm({ po, tariffs, reload }) {
  const f = useForm({ attiva: false, mostraPrezzi: true, ...po, tariffId: po.tariffId || '' });
  const { busy, msg, run } = useAction();
  const v = f.values;
  const url = v.slug ? `${window.location.origin}/prenota/${v.slug}` : '';
  return (
    <div className="space-y-4">
      <div className="card grid gap-3 md:grid-cols-3">
        <label className="flex items-center gap-2 text-sm md:col-span-3"><input type="checkbox" checked={!!v.attiva} onChange={(e) => f.set('attiva', e.target.checked)} /> Pagina di prenotazione attiva</label>
        <Field label="Indirizzo della pagina"><div className="flex items-center gap-1 text-sm text-slate-500">/prenota/<input className="input" placeholder="ncc-rossi" {...f.bind('slug')} /></div></Field>
        <Field label="Tariffa per le tratte"><select className="input" {...f.bind('tariffId')}><option value="">—</option>{tariffs.map((t) => <option key={t._id} value={t._id}>{t.nome}</option>)}</select></Field>
        <Field label="Telefono mostrato"><input className="input" {...f.bind('telefono')} /></Field>
        <Field label="Messaggio di benvenuto" className="md:col-span-2"><input className="input" {...f.bind('messaggio')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.mostraPrezzi !== false} onChange={(e) => f.set('mostraPrezzi', e.target.checked)} /> mostra i prezzi delle tratte fisse</label>
        <div className="md:col-span-3">
          <Message msg={msg} />
          <button type="button" className="btn-primary" disabled={busy} onClick={() => run(async () => { await api('/t/settings/operativita', { method: 'PATCH', body: { prenotazioniOnline: clean({ ...v, slug: v.slug?.toLowerCase(), tariffId: v.tariffId || null }) } }); await reload(); }, 'Impostazioni salvate')}>Salva</button>
        </div>
      </div>
      {po.attiva && po.slug && (
        <div className="card space-y-2 text-sm">
          <p>Link da dare ai clienti o da mettere sul sito: <a className="underline" href={url} target="_blank" rel="noreferrer">{url}</a></p>
          <p>Per incorporarla nel sito (iframe):</p>
          <textarea className="input font-mono text-xs" rows={2} readOnly value={`<iframe src="${url}?embed=1" style="width:100%;min-height:760px;border:0" title="Prenota"></iframe>`} onFocus={(e) => e.target.select()} />
          <p className="text-slate-500">Le richieste arrivano qui come «richiesta» (notifica ed email): le quoti e invii il preventivo, oppure le confermi direttamente in corsa. I recapiti delle richieste non confermate si cancellano dopo 90 giorni.</p>
        </div>
      )}
    </div>
  );
}
