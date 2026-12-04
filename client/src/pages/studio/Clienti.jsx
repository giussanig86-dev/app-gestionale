import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { Badge, Field, Message, PageTitle, Semaforo, Table, clean, useAction, useApi, useForm } from '../../ui';

const EMPTY = {
  formaGiuridica: 'ditta_individuale', regimeFiscale: 'forfettario', tipoAttivita: 'ncc', fornitore: 'openapi', corrispettiviMode: 'web',
  documentoPrivati: 'scontrino', sede: { nazione: 'IT' }, codiciAteco: '',
};

export function TenantForm({ initial = EMPTY, onSubmit, submitLabel = 'Salva' }) {
  const f = useForm({ ...initial, codiciAteco: Array.isArray(initial.codiciAteco) ? initial.codiciAteco.join(', ') : initial.codiciAteco });
  const { busy, msg, run } = useAction();
  const v = f.values;
  async function submit(e) {
    e.preventDefault();
    const body = clean({ ...v, codiciAteco: String(v.codiciAteco || '').split(',').map((s) => s.trim()).filter(Boolean) });
    for (const k of ['_id', 'id', 'onboarding', 'acube', 'openapi', 'createdAt', 'updatedAt', '__v', 'attivo', 'ragioneSociale']) delete body[k];
    await run(() => onSubmit(body), 'Salvato');
  }
  return (
    <form onSubmit={submit} className="card grid gap-3 md:grid-cols-4">
      <Field label="Forma"><select className="input" {...f.bind('formaGiuridica')}><option value="ditta_individuale">Ditta individuale</option><option value="societa">Società</option></select></Field>
      {v.formaGiuridica === 'societa'
        ? <Field label="Denominazione" className="md:col-span-3"><input className="input" {...f.bind('denominazione')} required /></Field>
        : <>
          <Field label="Nome"><input className="input" {...f.bind('nome')} required /></Field>
          <Field label="Cognome"><input className="input" {...f.bind('cognome')} required /></Field>
          <Field label="Codice cliente"><input className="input" {...f.bind('codiceCliente')} /></Field>
        </>}
      <Field label="Partita IVA"><input className="input" {...f.bind('partitaIva')} required pattern="\d{11}" /></Field>
      <Field label="Codice fiscale"><input className="input uppercase" {...f.bind('codiceFiscale')} /></Field>
      <Field label="Regime"><select className="input" {...f.bind('regimeFiscale')}><option value="forfettario">Forfettario</option><option value="semplificato">Semplificato</option></select></Field>
      <Field label="Attività"><select className="input" {...f.bind('tipoAttivita')}><option value="ncc">NCC</option><option value="taxi">Taxi</option></select></Field>
      <Field label="Via" className="md:col-span-2"><input className="input" {...f.bind('sede.via')} required /></Field>
      <Field label="Civico"><input className="input" {...f.bind('sede.civico')} /></Field>
      <Field label="CAP"><input className="input" {...f.bind('sede.cap')} required pattern="\d{5}" /></Field>
      <Field label="Comune"><input className="input" {...f.bind('sede.comune')} required /></Field>
      <Field label="Provincia"><input className="input uppercase" maxLength={2} {...f.bind('sede.provincia')} /></Field>
      <Field label="Email"><input className="input" type="email" {...f.bind('email')} required /></Field>
      <Field label="PEC"><input className="input" type="email" {...f.bind('pec')} /></Field>
      <Field label="Telefono"><input className="input" {...f.bind('telefono')} /></Field>
      <Field label="IBAN"><input className="input" {...f.bind('iban')} /></Field>
      <Field label="Codici ATECO (separati da virgola)" className="md:col-span-2"><input className="input" {...f.bind('codiciAteco')} placeholder="49.32.20" /></Field>
      <Field label="Fornitore fiscale"><select className="input" {...f.bind('fornitore')}><option value="openapi">Openapi</option><option value="acube">A-Cube</option></select></Field>
      {v.fornitore === 'acube' && <Field label="Corrispettivi A-Cube"><select className="input" {...f.bind('corrispettiviMode')}><option value="web">Binario A · web AdE</option><option value="art24">Binario B · art. 24</option></select></Field>}
      <Field label="Documento verso privati"><select className="input" {...f.bind('documentoPrivati')}><option value="scontrino">Scontrino</option><option value="fattura">Fattura</option></select></Field>
      <Field label="Serie fatture"><input className="input" {...f.bind('serieFatture')} placeholder="FE" /></Field>
      <div className="md:col-span-4"><Message msg={msg} /><button className="btn-primary" disabled={busy} type="submit">{submitLabel}</button></div>
    </form>
  );
}

export default function Clienti() {
  const { data, reload } = useApi('/studio/tenants');
  const [nuovo, setNuovo] = useState(false);
  const [q, setQ] = useState('');
  const rows = (data || []).filter((t) => !q || `${t.ragioneSociale} ${t.partitaIva} ${t.codiceCliente || ''}`.toLowerCase().includes(q.toLowerCase()));
  const count = (l) => (data || []).filter((t) => t.livello === l).length;
  return (
    <>
      <PageTitle actions={<button type="button" className="btn-primary" onClick={() => setNuovo(!nuovo)}>{nuovo ? 'Chiudi' : 'Nuovo cliente'}</button>}>Clienti</PageTitle>
      {nuovo && <div className="mb-4"><TenantForm submitLabel="Crea cliente" onSubmit={async (b) => { await api('/studio/tenants', { method: 'POST', body: b }); setNuovo(false); reload(); }} /></div>}
      <div className="mb-3 flex flex-wrap items-center gap-4 text-sm">
        <input className="input max-w-xs" placeholder="Cerca per nome, P.IVA, codice" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="flex items-center gap-1"><Semaforo livello="rosso" /> {count('rosso')}</span>
        <span className="flex items-center gap-1"><Semaforo livello="giallo" /> {count('giallo')}</span>
        <span className="flex items-center gap-1"><Semaforo livello="verde" /> {count('verde')}</span>
      </div>
      <Table
        rows={rows}
        columns={[
          { label: '', render: (t) => <Semaforo livello={t.livello} /> },
          { label: 'Cliente', render: (t) => <Link className="font-medium underline" to={`/studio/clienti/${t._id}`}>{t.ragioneSociale}</Link> },
          { label: 'P.IVA', key: 'partitaIva' },
          { label: 'Tipo', render: (t) => `${t.tipoAttivita.toUpperCase()} · ${t.regimeFiscale}` },
          { label: 'Fornitore', render: (t) => (t.fornitore === 'openapi'
            ? <Badge value="openapi" label="Openapi" />
            : <Badge value={t.corrispettiviMode} label={`A-Cube · ${t.corrispettiviMode === 'web' ? 'web AdE' : 'art. 24'}`} />) },
          { label: 'Onboarding', render: (t) => <Badge value={t.onboarding} /> },
          { label: 'Segnalazioni', render: (t) => <ul className="text-xs text-slate-600">{t.segnali.map((s) => <li key={s.codice}>{s.testo}</li>)}</ul> },
        ]}
      />
    </>
  );
}
