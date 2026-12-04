import { useState } from 'react';
import { api, download, dt, today } from '../../api';
import { Field, Message, PageTitle, Table, useAction, useApi } from '../../ui';

export default function Export() {
  const { data, reload } = useApi('/t/exports');
  const [p, setP] = useState({ da: `${today().slice(0, 8)}01`, a: today() });
  const { busy, msg, run } = useAction();
  return (
    <>
      <PageTitle>Export verso DATEV Koinos</PageTitle>
      <p className="mb-3 text-sm text-slate-600">Formato provvisorio CSV (fatture attive, passive, corrispettivi giornalieri, spese) in attesa del tracciato «GDS DATEV Import». L'export del giorno precedente parte in automatico ogni notte.</p>
      <div className="card mb-4 flex flex-wrap items-end gap-3">
        <Field label="Da"><input className="input" type="date" value={p.da} onChange={(e) => setP({ ...p, da: e.target.value })} /></Field>
        <Field label="A"><input className="input" type="date" value={p.a} onChange={(e) => setP({ ...p, a: e.target.value })} /></Field>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => run(async () => { await api('/t/exports', { method: 'POST', body: p }); await reload(); }, 'Export generato')}>Genera export</button>
      </div>
      <Message msg={msg} />
      <Table rows={data} columns={[
        { label: 'Creato', render: (r) => dt(r.createdAt) },
        { label: 'Periodo', render: (r) => `${r.periodo.da} → ${r.periodo.a}` },
        { label: 'Origine', key: 'avviatoDa' },
        { label: 'File', render: (r) => <div className="flex flex-wrap gap-1">{r.files.map((f) => <button key={f.nome} type="button" className="btn-secondary" onClick={() => run(() => download(`/t/exports/${r._id}/files/${f.nome}`, f.nome))}>{f.nome.replace(/^\d+_/, '')} ({f.righe})</button>)}</div> },
      ]} />
    </>
  );
}
