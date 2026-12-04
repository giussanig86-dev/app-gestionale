import { useState } from 'react';
import { api, dt, eur } from '../../api';
import { Badge, Message, PageTitle, Table, useAction, useApi } from '../../ui';
import RideForm from './RideForm';

export default function Corse() {
  const { data, reload } = useApi('/t/rides?limit=300');
  const [form, setForm] = useState(false);
  const { busy, msg, run } = useAction();
  return (
    <>
      <PageTitle actions={<button type="button" className="btn-primary" onClick={() => setForm(!form)}>{form ? 'Chiudi' : 'Nuova corsa'}</button>}>Corse</PageTitle>
      {form && <div className="mb-4"><RideForm showDriver onDone={reload} /></div>}
      <Message msg={msg} />
      <Table rows={data} columns={[
        { label: 'Data', render: (r) => dt(r.inizio) },
        { label: 'Percorso', render: (r) => <>{r.partenza} → {r.arrivo}<div className="text-xs text-slate-500">{r.tipoServizio}{r.km ? ` · ${r.km} km` : ''}</div></> },
        { label: 'Committente', render: (r) => r.customerId?.denominazione || [r.customerId?.nome, r.customerId?.cognome].filter(Boolean).join(' ') || 'Privato' },
        { label: 'Autista', render: (r) => r.driverId && `${r.driverId.nome || ''} ${r.driverId.cognome || ''}` },
        { label: 'Totale', render: (r) => eur(r.totale) },
        { label: 'Stato', render: (r) => <Badge value={r.stato} /> },
        { label: 'Documento', render: (r) => r.documento?.tipo && <>{r.documento.tipo} <Badge value={r.documento.stato} /></> },
        { label: '', render: (r) => r.stato === 'aperta' && (
          <div className="flex gap-1">
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api(`/t/rides/${r._id}/close`, { method: 'POST', body: {} }); await reload(); }, 'Corsa chiusa')}>Chiudi ed emetti</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api(`/t/rides/${r._id}/cancel`, { method: 'POST' }); await reload(); })}>Annulla</button>
          </div>
        ) },
      ]} />
    </>
  );
}
