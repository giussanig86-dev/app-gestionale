import { useState } from 'react';
import { api } from '../../api';
import { Badge, Field, Message, PageTitle, Table, clean, useAction, useApi, useForm } from '../../ui';

export default function Committenti() {
  const { data, reload } = useApi('/t/customers');
  const [edit, setEdit] = useState(null);
  return (
    <>
      <PageTitle actions={<button type="button" className="btn-primary" onClick={() => setEdit(edit ? null : {})}>{edit ? 'Chiudi' : 'Nuovo committente'}</button>}>Committenti</PageTitle>
      {edit && <CustomerForm key={edit._id || 'new'} initial={edit} onSaved={() => { setEdit(null); reload(); }} />}
      <Table rows={(data || []).filter((c) => c.attivo !== false)} columns={[
        { label: 'Nome', render: (c) => <button type="button" className="underline" onClick={() => setEdit(c)}>{c.nomeVisualizzato}</button> },
        { label: 'Tipo', render: (c) => <Badge value={c.tipo} label={`${c.tipo} · ${c.categoria}`} /> },
        { label: 'P.IVA / CF', render: (c) => c.partitaIva || c.codiceFiscale },
        { label: 'SdI', render: (c) => c.codiceDestinatario || c.pec },
        { label: 'Documento', key: 'documento' },
      ]} />
    </>
  );
}

function CustomerForm({ initial, onSaved }) {
  const f = useForm({ tipo: 'b2b', categoria: 'azienda', documento: 'auto', nazione: 'IT', ...initial, sede: { nazione: 'IT', ...(initial.sede || {}) } });
  const { busy, msg, run } = useAction();
  async function submit(e) {
    e.preventDefault();
    const body = clean(f.values);
    for (const k of ['_id', 'id', 'tenantId', 'createdAt', 'updatedAt', '__v', 'attivo', 'nomeVisualizzato']) delete body[k];
    if (body.sede && !body.sede.via) delete body.sede;
    const ok = await run(() => (initial._id ? api(`/t/customers/${initial._id}`, { method: 'PATCH', body }) : api('/t/customers', { method: 'POST', body })));
    if (ok) onSaved();
  }
  return (
    <form onSubmit={submit} className="card mb-4 grid gap-3 md:grid-cols-4">
      <Field label="Tipo"><select className="input" {...f.bind('tipo')}><option value="b2b">Azienda</option><option value="privato">Privato</option></select></Field>
      <Field label="Categoria"><select className="input" {...f.bind('categoria')}>{['agenzia', 'hotel', 'piattaforma', 'azienda', 'pa', 'privato', 'altro'].map((x) => <option key={x}>{x}</option>)}</select></Field>
      <Field label="Denominazione"><input className="input" {...f.bind('denominazione')} /></Field>
      <Field label="Nome / Cognome"><div className="flex gap-1"><input className="input" {...f.bind('nome')} /><input className="input" {...f.bind('cognome')} /></div></Field>
      <Field label="Nazione"><input className="input uppercase" maxLength={2} {...f.bind('nazione')} /></Field>
      <Field label="Partita IVA"><input className="input" {...f.bind('partitaIva')} /></Field>
      <Field label="Codice fiscale"><input className="input uppercase" {...f.bind('codiceFiscale')} /></Field>
      <Field label="Codice destinatario"><input className="input uppercase" maxLength={7} {...f.bind('codiceDestinatario')} /></Field>
      <Field label="PEC"><input className="input" type="email" {...f.bind('pec')} /></Field>
      <Field label="Email"><input className="input" type="email" {...f.bind('email')} /></Field>
      <Field label="Via"><input className="input" {...f.bind('sede.via')} /></Field>
      <Field label="Civico"><input className="input" {...f.bind('sede.civico')} /></Field>
      <Field label="CAP"><input className="input" {...f.bind('sede.cap')} /></Field>
      <Field label="Comune"><input className="input" {...f.bind('sede.comune')} /></Field>
      <Field label="Provincia"><input className="input uppercase" maxLength={2} {...f.bind('sede.provincia')} /></Field>
      <Field label="Documento"><select className="input" {...f.bind('documento')}><option value="auto">Automatico</option><option value="fattura">Sempre fattura</option><option value="scontrino">Sempre scontrino</option></select></Field>
      <div className="md:col-span-4"><Message msg={msg} /><button className="btn-primary" disabled={busy} type="submit">Salva</button></div>
    </form>
  );
}
