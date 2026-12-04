import { Link } from 'react-router-dom';
import { api, dt } from '../../api';
import { Badge, PageTitle, Table, useApi } from '../../ui';

export default function Notifiche() {
  const { data, reload } = useApi('/studio/notifications');
  return (
    <>
      <PageTitle>Notifiche</PageTitle>
      <Table rows={data} columns={[
        { label: 'Quando', render: (n) => dt(n.createdAt) },
        { label: 'Livello', render: (n) => <Badge value={{ critico: 'rosso', avviso: 'giallo', info: 'verde' }[n.livello]} label={n.livello} /> },
        { label: 'Cliente', render: (n) => n.tenantId?.denominazione || [n.tenantId?.nome, n.tenantId?.cognome].filter(Boolean).join(' ') },
        { label: 'Messaggio', render: (n) => <div className={n.letta ? 'text-slate-500' : ''}><b>{n.titolo}</b><div className="text-xs">{n.messaggio}</div>{n.link && <Link className="text-xs underline" to={n.link}>apri</Link>}</div> },
        { label: '', render: (n) => !n.letta && <button type="button" className="btn-secondary" onClick={async () => { await api(`/studio/notifications/${n._id}/read`, { method: 'POST' }); reload(); }}>Letta</button> },
      ]} />
    </>
  );
}
