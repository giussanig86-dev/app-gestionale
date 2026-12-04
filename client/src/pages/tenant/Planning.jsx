import { useState } from 'react';
import { addDays, api, eur, hm, toLocalInput, today } from '../../api';
import { Badge, Field, Message, PageTitle, TrasportoBadge, clean, useAction, useApi, useForm } from '../../ui';
import RideForm from './RideForm';

const giorno = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const nome = (u) => (u ? `${u.nome || ''} ${u.cognome || ''}`.trim() : '');
const committente = (c) => (c ? c.denominazione || `${c.nome || ''} ${c.cognome || ''}`.trim() : 'Privato');

/** Planning: servizi del giorno, assegnazione ad autista e mezzo, turni, invio e subappalto. */
export default function Planning() {
  const [data, setData] = useState(today());
  const [vista, setVista] = useState('giorno');
  const [nuova, setNuova] = useState(false);
  const a = vista === 'settimana' ? addDays(data, 6) : data;
  const cal = useApi(`/t/calendar?da=${data}&a=${a}`);
  const { data: users } = useApi('/t/users');
  const { data: vehicles } = useApi('/t/vehicles?attivo=true');
  const { data: suppliers } = useApi('/t/suppliers?attivo=true');
  const autisti = (users || []).filter((u) => u.attivo !== false && ['autista', 'titolare'].includes(u.ruolo));
  const rides = cal.data?.rides || [];
  const giorni = [...new Set(rides.map((r) => new Date(r.inizio).toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' })))];

  return (
    <>
      <PageTitle actions={<button type="button" className="btn-primary" onClick={() => setNuova(!nuova)}>{nuova ? 'Chiudi' : '+ Nuova prenotazione'}</button>}>Planning</PageTitle>
      {nuova && <div className="mb-4"><RideForm showDriver prenotazione onDone={() => cal.reload()} /></div>}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-secondary" onClick={() => setData(addDays(data, vista === 'settimana' ? -7 : -1))}>←</button>
        <input type="date" className="input w-44" value={data} onChange={(e) => setData(e.target.value || today())} />
        <button type="button" className="btn-secondary" onClick={() => setData(addDays(data, vista === 'settimana' ? 7 : 1))}>→</button>
        <button type="button" className="btn-secondary" onClick={() => setData(today())}>Oggi</button>
        <select className="input w-36" value={vista} onChange={(e) => setVista(e.target.value)}><option value="giorno">Giorno</option><option value="settimana">7 giorni</option></select>
        <span className="text-sm text-slate-500">
          {rides.filter((r) => r.stato === 'prenotata').length} da assegnare · {rides.filter((r) => ['assegnata', 'aperta'].includes(r.stato)).length} assegnate · {rides.filter((r) => r.stato === 'chiusa').length} chiuse
        </span>
      </div>

      {cal.loading && <p className="text-sm text-slate-500">Caricamento…</p>}
      {!cal.loading && rides.length === 0 && <p className="card text-sm text-slate-500">Nessun servizio {vista === 'giorno' ? `per ${giorno(data)}` : 'nei 7 giorni'}.</p>}
      {giorni.map((g) => (
        <section key={g} className="mb-5">
          <h2 className="mb-2 text-sm font-semibold capitalize text-slate-600">{giorno(g)}</h2>
          <div className="space-y-2">
            {rides.filter((r) => new Date(r.inizio).toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' }) === g).map((r) => (
              <RideRow key={r._id} ride={r} autisti={autisti} vehicles={vehicles || []} suppliers={suppliers || []} reload={cal.reload} />
            ))}
          </div>
        </section>
      ))}

      <Turni data={data} a={a} shifts={cal.data?.shifts || []} autisti={autisti} vehicles={vehicles || []} reload={cal.reload} />
    </>
  );
}

function RideRow({ ride, autisti, vehicles, suppliers, reload }) {
  const [driverId, setDriverId] = useState(ride.driverId?._id || '');
  const [vehicleId, setVehicleId] = useState(ride.vehicleId?._id || '');
  const [pannello, setPannello] = useState(null);
  const { busy, msg, run, setMsg } = useAction();
  const attiva = ['prenotata', 'assegnata', 'aperta'].includes(ride.stato);
  const affidata = ['proposto', 'accettato'].includes(ride.affidamento?.stato);
  const daRete = ride.origine?.tipo === 'rete';
  const ultimaCondivisione = (ride.condivisioni || []).at(-1);

  async function assegna(forza = false) {
    setMsg(null);
    try {
      await api(`/t/rides/${ride._id}/assign`, { method: 'POST', body: { driverId: driverId || null, vehicleId: vehicleId || null, forza } });
      await reload();
    } catch (e) {
      if (e.status === 409 && Array.isArray(e.details) && !forza) {
        // eslint-disable-next-line no-alert
        if (window.confirm(`Attenzione:\n- ${e.details.join('\n- ')}\n\nAssegnare comunque?`)) return assegna(true);
        return undefined;
      }
      setMsg({ type: 'err', text: e.message, details: e.details });
    }
    return undefined;
  }

  return (
    <div className={`card ${ride.stato === 'prenotata' ? 'border-l-4 border-l-amber-400' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-semibold">{hm(ride.inizio)}</span>
            <Badge value={ride.stato} />
            {ride.accettataAt && attiva && <Badge value="ok" label="presa visione" />}
            {daRete && <Badge value="openapi" label="dalla rete" />}
            {ride.origine?.tipo === 'online' && <Badge value="info" label="online" />}
            {ride.affidamento?.stato && <Badge value={ride.affidamento.stato} label={`affidata ${ride.affidamento.stato}`} />}
            <TrasportoBadge t={ride.trasporto} />
          </div>
          <div className="mt-1 text-sm">{ride.partenza || '?'} → {ride.arrivo || '?'}</div>
          <div className="text-xs text-slate-500">
            {committente(ride.customerId)}{ride.passeggeri ? ` · ${ride.passeggeri} pax` : ''}{ride.tariffa ? ` · ${eur(ride.tariffa)}` : ''}
            {ride.affidamento?.supplierId && ` · ${ride.affidamento.supplierId.denominazione || 'fornitore'} (${eur(ride.affidamento.compenso)})`}
            {ultimaCondivisione && ` · inviata via ${ultimaCondivisione.canale}${ultimaCondivisione.apertoAt ? ', letta' : ''}${ultimaCondivisione.confermatoAt ? ', confermata' : ''}${ultimaCondivisione.rifiutatoAt ? ', RIFIUTATA' : ''}`}
            {ride.note && ` · ${ride.note}`}
          </div>
        </div>
        {attiva && !affidata && (
          <div className="flex flex-wrap items-end gap-2">
            <select className="input w-40" value={driverId} onChange={(e) => setDriverId(e.target.value)} aria-label="Autista">
              <option value="">Autista…</option>
              {autisti.map((u) => <option key={u._id} value={u._id}>{nome(u)}</option>)}
            </select>
            <select className="input w-32" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} aria-label="Mezzo">
              <option value="">Mezzo (dal turno)</option>
              {vehicles.map((v) => <option key={v._id} value={v._id}>{v.targa}{v.posti ? ` · ${v.posti}p` : ''}</option>)}
            </select>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => run(() => assegna())}>Assegna</button>
          </div>
        )}
      </div>

      {attiva && (
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          {ride.driverId && !affidata && <button type="button" className="btn-secondary" onClick={() => setPannello(pannello === 'invia' ? null : 'invia')}>Invia all'autista</button>}
          {!daRete && !affidata && ride.stato !== 'aperta' && <button type="button" className="btn-secondary" onClick={() => setPannello(pannello === 'affida' ? null : 'affida')}>Affida a fornitore</button>}
          {affidata && !ride.affidamento.rideEsternaId && <button type="button" className="btn-secondary" onClick={() => setPannello(pannello === 'invia-f' ? null : 'invia-f')}>Invia al fornitore</button>}
          {affidata && <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api(`/t/rides/${ride._id}/revoca`, { method: 'POST' }); await reload(); })}>Revoca affidamento</button>}
          {ride.trasporto?.numero && <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api(`/t/rides/${ride._id}/tracking/refresh`, { method: 'POST' }); await reload(); })}>Aggiorna {ride.trasporto.tipo}</button>}
          {ride.stato !== 'aperta' && !affidata && <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api(`/t/rides/${ride._id}/start`, { method: 'POST' }); await reload(); })}>Avvia</button>}
          {daRete && ride.stato !== 'aperta' && (
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => {
              // eslint-disable-next-line no-alert
              const nota = window.prompt('Motivo del rifiuto (facoltativo)');
              if (nota !== null) run(async () => { await api(`/t/rides/${ride._id}/rifiuta`, { method: 'POST', body: { nota } }); await reload(); });
            }}>Rifiuta servizio</button>
          )}
          {!daRete && (
            <button type="button" className="text-red-700 underline" disabled={busy} onClick={() => {
              // eslint-disable-next-line no-alert
              if (window.confirm('Annullare il servizio?')) run(async () => { await api(`/t/rides/${ride._id}/cancel`, { method: 'POST' }); await reload(); });
            }}>Annulla</button>
          )}
        </div>
      )}
      <Message msg={msg} />
      {pannello === 'invia' && <Invia ride={ride} destinatario="autista" onDone={reload} />}
      {pannello === 'invia-f' && <Invia ride={ride} destinatario="fornitore" onDone={reload} />}
      {pannello === 'affida' && <Affida ride={ride} suppliers={suppliers} onDone={async () => { setPannello(null); await reload(); }} />}
    </div>
  );
}

/** Invio del servizio con link di conferma: WhatsApp e Telegram aprono l'app con il testo pronto. */
function Invia({ ride, destinatario, onDone }) {
  const [telefono, setTelefono] = useState('');
  const [out, setOut] = useState(null);
  const { busy, msg, run } = useAction();
  async function invia(canale) {
    const r = await run(() => api(`/t/rides/${ride._id}/share`, { method: 'POST', body: clean({ destinatario, canale, telefono }) }));
    if (!r) return;
    setOut(r);
    if (canale === 'whatsapp') window.open(r.link.whatsapp, '_blank', 'noopener');
    if (canale === 'telegram') window.open(r.link.telegram, '_blank', 'noopener');
    onDone?.();
  }
  return (
    <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Cellulare (per WhatsApp)"><input className="input w-44" inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="333 1234567" /></Field>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => invia('whatsapp')}>WhatsApp</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => invia('telegram')}>Telegram</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => invia('email')}>Email</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => invia('link')}>Solo link</button>
      </div>
      <Message msg={msg} />
      {out && (
        <div className="mt-2">
          {out.emailInviata && <p className="text-green-700">Email inviata.</p>}
          <p className="text-slate-600">Link (vale fino a 48 ore dopo il servizio; vedi qui quando viene aperto e confermato):</p>
          <div className="flex gap-2"><input className="input" readOnly value={out.url} onFocus={(e) => e.target.select()} /><button type="button" className="btn-secondary" onClick={() => navigator.clipboard?.writeText(out.testo)}>Copia testo</button></div>
        </div>
      )}
    </div>
  );
}

function Affida({ ride, suppliers, onDone }) {
  const f = useForm({ supplierId: '', compenso: ride.tariffa ? Math.round(ride.tariffa * 0.8) : '' });
  const { busy, msg, run } = useAction();
  const sel = suppliers.find((s) => s._id === f.values.supplierId);
  return (
    <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
      {suppliers.length === 0 && <p className="mb-2 text-slate-600">Nessun fornitore: aggiungili in «Fornitori».</p>}
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Fornitore"><select className="input w-56" {...f.bind('supplierId')}><option value="">—</option>{suppliers.map((s) => <option key={s._id} value={s._id}>{s.denominazione}{s.rete === 'attiva' ? ' · rete' : ''}</option>)}</select></Field>
        <Field label="Compenso € (IVA incl.)"><input className="input w-32" type="number" step="0.01" min="0" {...f.bind('compenso')} /></Field>
        <Field label="Nota"><input className="input w-64" {...f.bind('nota')} /></Field>
        <button type="button" className="btn-primary" disabled={busy || !f.values.supplierId} onClick={async () => {
          const r = await run(() => api(`/t/rides/${ride._id}/affida`, { method: 'POST', body: clean({ ...f.values, compenso: Number(f.values.compenso || 0) }) }));
          if (r) onDone?.(r);
        }}>Affida</button>
      </div>
      {sel && <p className="mt-1 text-xs text-slate-500">{sel.rete === 'attiva' ? 'Collega in rete: il servizio gli arriva direttamente nel gestionale e lo stato si aggiorna da solo.' : 'Dopo l\'affidamento invia il servizio al fornitore con il link di conferma.'}</p>}
      <Message msg={msg} />
    </div>
  );
}

function Turni({ data, a, shifts, autisti, vehicles, reload }) {
  const f = useForm({ inizio: toLocalInput(`${data}T06:00:00`), fine: toLocalInput(`${data}T14:00:00`) });
  const { busy, msg, run } = useAction();
  return (
    <section className="mt-6">
      <h2 className="mb-2 font-semibold">Turni {data === a ? '' : `dal ${new Date(data).toLocaleDateString('it-IT')} al ${new Date(a).toLocaleDateString('it-IT')}`}</h2>
      <div className="card">
        {shifts.length === 0 && <p className="text-sm text-slate-500">Nessun turno. Con i turni il mezzo si assegna da solo e il planning avvisa dei servizi fuori turno.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {shifts.map((s) => (
            <li key={s._id} className="flex items-center justify-between py-1.5">
              <span>{nome(s.driverId)} · {new Date(s.inizio).toLocaleString('it-IT', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} – {hm(s.fine)}{s.vehicleId ? ` · ${s.vehicleId.targa}` : ''}{s.note ? ` · ${s.note}` : ''}</span>
              <button type="button" className="text-xs text-red-700 underline" onClick={() => run(async () => { await api(`/t/shifts/${s._id}`, { method: 'DELETE' }); await reload(); })}>elimina</button>
            </li>
          ))}
        </ul>
        <form className="mt-3 grid gap-2 md:grid-cols-6" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/t/shifts', { method: 'POST', body: clean({ ...f.values, inizio: new Date(f.values.inizio).toISOString(), fine: new Date(f.values.fine).toISOString() }) }); await reload(); }, 'Turno aggiunto'); }}>
          <Field label="Autista"><select className="input" {...f.bind('driverId')} required><option value="">—</option>{autisti.map((u) => <option key={u._id} value={u._id}>{nome(u)}</option>)}</select></Field>
          <Field label="Mezzo"><select className="input" {...f.bind('vehicleId')}><option value="">—</option>{vehicles.map((v) => <option key={v._id} value={v._id}>{v.targa}</option>)}</select></Field>
          <Field label="Dalle"><input className="input" type="datetime-local" {...f.bind('inizio')} required /></Field>
          <Field label="Alle"><input className="input" type="datetime-local" {...f.bind('fine')} required /></Field>
          <Field label="Note"><input className="input" {...f.bind('note')} /></Field>
          <div className="flex items-end"><button className="btn-secondary w-full" disabled={busy} type="submit">Aggiungi turno</button></div>
        </form>
        <Message msg={msg} />
      </div>
    </section>
  );
}
