import { useState } from 'react';
import { api, dt, eur } from '../../api';
import { Badge, Message, PageTitle, Table, useAction, useApi } from '../../ui';

const CAT = { ade_auth: 'Credenziali AdE', validazione: 'Dati non validi', rete: 'Rete / A-Cube', sdi_scarto: 'Scarto SdI', servizio_ade: 'Portale AdE', sconosciuto: 'Altro' };

export default function CodaErrori() {
  const [stato, setStato] = useState('in_attesa,bloccato');
  const { data, reload } = useApi(`/studio/retry-jobs?stato=${stato}`);
  const { busy, msg, run } = useAction();
  return (
    <>
      <PageTitle actions={<select className="input" value={stato} onChange={(e) => setStato(e.target.value)}>
        <option value="in_attesa,bloccato">Da gestire</option><option value="completato">Completati</option><option value="abbandonato">Abbandonati</option>
      </select>}>Coda errori</PageTitle>
      <Message msg={msg} />
      <Table rows={data} empty="Nessun invio in coda 🎉" columns={[
        { label: 'Cliente', render: (j) => j.tenantId?.denominazione || `${j.tenantId?.nome || ''} ${j.tenantId?.cognome || ''}` },
        { label: 'Documento', render: (j) => j.documentId && <>{j.documentId.tipo} {j.documentId.numero || ''} · {eur(j.documentId.totale)}<div className="text-xs text-slate-500">{dt(j.documentId.data)}</div></> },
        { label: 'Causa', render: (j) => <Badge value={j.categoria === 'ade_auth' ? 'rosso' : 'giallo'} label={CAT[j.categoria]} /> },
        { label: 'Errore', render: (j) => <span className="text-xs">{j.ultimoErrore}</span> },
        { label: 'Stato', render: (j) => <><Badge value={j.stato} /><div className="text-xs text-slate-500">tent. {j.tentativi} · {j.stato === 'in_attesa' ? `prossimo ${dt(j.prossimoTentativo)}` : ''}</div></> },
        { label: '', render: (j) => ['in_attesa', 'bloccato'].includes(j.stato) && (
          <div className="flex gap-1">
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api(`/studio/retry-jobs/${j._id}/retry`, { method: 'POST' }); await reload(); }, 'Re-invio eseguito')}>Re-invia</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api(`/studio/retry-jobs/${j._id}/abandon`, { method: 'POST' }); await reload(); })}>Abbandona</button>
          </div>
        ) },
      ]} />
    </>
  );
}
