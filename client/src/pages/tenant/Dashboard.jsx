import { activeTenant, eur } from '../../api';
import { useAuth } from '../../auth';
import { PageTitle, useApi } from '../../ui';

export default function Dashboard() {
  const { user } = useAuth();
  const { data, error } = useApi('/t/summary', [activeTenant()]);
  if (error) return <div className="text-sm text-red-600">{error.message}</div>;
  if (!data) return null;
  const nome = user.ruolo === 'studio' ? 'Cliente selezionato' : user.tenantId?.denominazione || `${user.tenantId?.nome || ''} ${user.tenantId?.cognome || ''}`;
  const cards = [
    ['Incassato oggi', eur(data.oggi.totale), `${data.oggi.documenti} documenti`],
    ['Incassato nel mese', eur(data.mese.totale), `${data.mese.fatture} fatture · ${data.mese.scontrini} scontrini`],
    ['Corse aperte', data.corseAperte, ''],
    ['Documenti con problemi', data.documentiInErrore, 'errori di invio o scarti'],
  ];
  return (
    <>
      <PageTitle>{nome}</PageTitle>
      <div className="grid gap-4 md:grid-cols-4">
        {cards.map(([t, v, s]) => <div key={t} className="card"><div className="text-xs text-slate-500">{t}</div><div className="text-2xl font-semibold">{v}</div><div className="text-xs text-slate-500">{s}</div></div>)}
      </div>
    </>
  );
}
