import { useState } from 'react';
import { api, download, dt, eur } from '../../api';
import { useAuth } from '../../auth';
import { Badge, Message, PageTitle, Table, useAction, useApi } from '../../ui';

export default function Documenti() {
  const { user } = useAuth();
  const [tipo, setTipo] = useState('');
  const { data, reload } = useApi(`/t/documents?limit=300${tipo ? `&tipo=${tipo}` : ''}`);
  const { busy, msg, run } = useAction();
  const act = (d, action, ok, body) => run(async () => { await api(`/t/documents/${d._id}/${action}`, { method: 'POST', body }); await reload(); }, ok);
  const gestore = user.ruolo !== 'autista';
  return (
    <>
      <PageTitle actions={<select className="input" value={tipo} onChange={(e) => setTipo(e.target.value)}><option value="">Tutti</option><option value="fattura">Fatture</option><option value="scontrino">Scontrini</option></select>}>Documenti fiscali</PageTitle>
      <Message msg={msg} />
      <Table rows={data} columns={[
        { label: 'Data', render: (d) => dt(d.data) },
        { label: 'Tipo', render: (d) => <>{d.tipo}<div className="text-xs text-slate-500">{{ sdi: 'SdI', web_ade: 'web AdE', art24: 'art. 24' }[d.canale]}</div></> },
        { label: 'Numero', key: 'numero' },
        { label: 'Committente', render: (d) => d.customerId?.denominazione || [d.customerId?.nome, d.customerId?.cognome].filter(Boolean).join(' ') },
        { label: 'Totale', render: (d) => eur(d.totale) },
        { label: 'Stato', render: (d) => <><Badge value={d.stato} />{d.errore?.messaggio && <div className="max-w-xs text-xs text-red-700">{d.errore.messaggio}</div>}</> },
        { label: '', render: (d) => (
          <div className="flex flex-wrap gap-1">
            {d.acube?.uuid && <button type="button" className="btn-secondary" disabled={busy} onClick={() => act(d, 'refresh', 'Stato aggiornato')}>Aggiorna</button>}
            {gestore && d.stato === 'errore' && <button type="button" className="btn-secondary" disabled={busy} onClick={() => act(d, 'send', 'Re-inviato')}>Re-invia</button>}
            {d.tipo === 'scontrino' && ['inviato', 'in_invio'].includes(d.stato) && <button type="button" className="btn-secondary" disabled={busy} onClick={() => window.confirm('Annullare lo scontrino?') && act(d, 'void', 'Scontrino annullato')}>Annulla</button>}
            {gestore && d.tipo === 'scontrino' && d.stato === 'inviato' && <button type="button" className="btn-secondary" disabled={busy} onClick={() => window.confirm('Reso totale dello scontrino?') && act(d, 'refund', 'Reso emesso', { items: d.righe.map((_, i) => ({ index: i + 1, quantita: d.righe[i].quantita || 1 })) })}>Reso</button>}
            {gestore && d.stato === 'scartato' && <>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => act(d, 'resend', 'Fattura re-inviata')}>Resend</button>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => act(d, 'archive', 'Archiviata')}>Archivia</button>
            </>}
            {gestore && d.tipo === 'fattura' && d.acube?.uuid && ['consegnato', 'non_consegnato', 'accettato'].includes(d.stato) && d.conservazione?.stato === 'non_richiesta' && <button type="button" className="btn-secondary" disabled={busy} onClick={() => act(d, 'preserve', 'Inviata in conservazione')}>Conserva</button>}
            {d.tipo === 'fattura' && d.acube?.uuid && <button type="button" className="btn-secondary" onClick={() => run(() => download(`/t/documents/${d._id}/pdf`, `fattura-${(d.numero || '').replace('/', '-')}.pdf`))}>PDF</button>}
            {d.acube?.pdfUrl && <a className="btn-secondary" href={d.acube.pdfUrl} target="_blank" rel="noreferrer">PDF</a>}
          </div>
        ) },
      ]} />
    </>
  );
}
