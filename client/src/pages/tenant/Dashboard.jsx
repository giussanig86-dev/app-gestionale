import { Link } from 'react-router-dom';
import { activeTenant, api, day, dt, eur, hm } from '../../api';
import { useAuth } from '../../auth';
import { Badge, PageTitle, TrasportoBadge, useApi } from '../../ui';

export default function Dashboard() {
  const { user } = useAuth();
  const { data, error } = useApi('/t/summary', [activeTenant()]);
  if (error) return <div className="text-sm text-red-600">{error.message}</div>;
  if (!data) return null;
  const nome = user.ruolo === 'studio' ? 'Cliente selezionato' : user.tenantId?.denominazione || `${user.tenantId?.nome || ''} ${user.tenantId?.cognome || ''}`;
  const cards = [
    ['Incassato oggi', eur(data.oggi.totale), `${data.oggi.documenti} documenti`],
    ['Incassato nel mese', eur(data.mese.totale), `${data.mese.fatture} fatture · ${data.mese.scontrini} scontrini`],
    ['Corse aperte', data.corseAperte, data.daAssegnare ? `${data.daAssegnare} prenotazioni da assegnare` : ''],
    ['Documenti con problemi', data.documentiInErrore, 'errori di invio o scarti'],
  ];
  return (
    <>
      <PageTitle>{nome}</PageTitle>
      <div className="grid gap-4 md:grid-cols-4">
        {cards.map(([t, v, s]) => <div key={t} className="card"><div className="text-xs text-slate-500">{t}</div><div className="text-2xl font-semibold">{v}</div><div className="text-xs text-slate-500">{s}</div></div>)}
      </div>
      <Operativita />
    </>
  );
}

/** Servizi di oggi e domani, scadenze entro 30 giorni, richieste online e notifiche. */
function Operativita() {
  const { data } = useApi('/t/agenda', [activeTenant()]);
  const notif = useApi('/t/notifications?nonLette=true', [activeTenant()]);
  if (!data) return null;
  const leggi = async (n) => { await api(`/t/notifications/${n._id}/read`, { method: 'POST' }); notif.reload(); };
  return (
    <div className="mt-6 grid gap-4 lg:grid-cols-2">
      <section className="card">
        <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Servizi oggi e domani</h2><Link className="text-sm underline" to="/app/planning">Planning</Link></div>
        {data.servizi.length === 0 && <p className="text-sm text-slate-500">Nessun servizio in programma.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {data.servizi.map((r) => (
            <li key={r._id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span><b>{new Date(r.inizio).toLocaleDateString('it-IT', { weekday: 'short' })} {hm(r.inizio)}</b> {r.partenza} → {r.arrivo}</span>
              <span className="flex items-center gap-1"><TrasportoBadge t={r.trasporto} /><Badge value={r.stato} label={r.driverId ? `${r.driverId.nome || ''} ${r.driverId.cognome || ''}`.trim() : r.stato} /></span>
            </li>
          ))}
        </ul>
        {data.richiesteOnline > 0 && <p className="mt-2 text-sm"><Link className="underline" to="/app/preventivi">{data.richiesteOnline} richieste di prenotazione online da gestire</Link></p>}
      </section>
      <section className="card">
        <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Scadenze entro 30 giorni</h2><Link className="text-sm underline" to="/app/scadenze">Scadenzario</Link></div>
        {data.scadenze.length === 0 && <p className="text-sm text-slate-500">Niente in scadenza.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {data.scadenze.map((d) => (
            <li key={d._id} className="flex justify-between py-1.5">
              <span>{d.tipo.replaceAll('_', ' ')} · {d.vehicleId?.targa || (d.userId ? `${d.userId.nome || ''} ${d.userId.cognome || ''}` : 'azienda')}</span>
              <Badge value={new Date(d.scadenza) < new Date() ? 'scaduta' : 'in_scadenza'} label={day(d.scadenza)} />
            </li>
          ))}
        </ul>
      </section>
      {(notif.data || []).length > 0 && (
        <section className="card lg:col-span-2">
          <h2 className="mb-2 font-semibold">Avvisi</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {notif.data.map((n) => (
              <li key={n._id} className="flex items-start justify-between gap-2 py-1.5">
                <span><Badge value={n.livello} /> <b>{n.titolo}</b>{n.messaggio ? ` — ${n.messaggio}` : ''} <span className="text-xs text-slate-400">{dt(n.createdAt)}</span></span>
                <span className="flex gap-2">{n.link && <Link className="text-xs underline" to={n.link}>apri</Link>}<button type="button" className="text-xs underline" onClick={() => leggi(n)}>letto</button></span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
