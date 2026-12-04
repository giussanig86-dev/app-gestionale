import { api, day } from '../../api';
import { Badge, Field, Message, PageTitle, Table, clean, useAction, useApi, useForm } from '../../ui';

const NATURE = ['', 'N1', 'N2.1', 'N2.2', 'N3.1', 'N3.2', 'N3.3', 'N3.4', 'N3.5', 'N3.6', 'N4', 'N5', 'N6.1', 'N6.9', 'N7'];

export default function RegoleIva() {
  const { data: rules, reload } = useApi('/studio/tax-rules');
  const { data: settings, reload: reloadS } = useApi('/studio/settings');
  const f = useForm({ regimeFiscale: '*', tipoAttivita: '*', tipoServizio: '*', voce: '*', aliquota: 0, natura: '' });
  const { busy, msg, run } = useAction();

  async function add(e) {
    e.preventDefault();
    const body = clean({ ...f.values, aliquota: Number(f.values.aliquota) });
    if (!body.natura) body.natura = null;
    await run(async () => { await api('/studio/tax-rules', { method: 'POST', body }); await reload(); }, 'Regola aggiunta');
  }

  return (
    <>
      <PageTitle>Regole IVA</PageTitle>
      <p className="mb-3 text-sm text-slate-600">Aliquote e nature per tipo di servizio. Vince la regola più specifica (e quella del singolo cliente su quella generale). Le regole di default vanno validate da Giorgio.</p>
      <Message msg={msg} />
      <Table rows={(rules || []).filter((r) => r.attiva)} columns={[
        { label: 'Ambito', render: (r) => (r.tenantId ? 'Cliente' : 'Generale') },
        { label: 'Regime', key: 'regimeFiscale' }, { label: 'Attività', key: 'tipoAttivita' }, { label: 'Servizio', key: 'tipoServizio' }, { label: 'Voce', key: 'voce' },
        { label: 'Aliquota', render: (r) => `${r.aliquota}%` }, { label: 'Natura', key: 'natura' },
        { label: 'Riferimento', render: (r) => <span className="text-xs">{r.riferimentoNormativo}</span> },
        { label: 'Validata', render: (r) => (r.validata ? <Badge value="ok" label={`${r.validataDa} ${day(r.validataIl)}`} /> : <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api(`/studio/tax-rules/${r._id}/validate`, { method: 'POST' }); await reload(); })}>Valida</button>) },
        { label: '', render: (r) => <button type="button" className="text-xs text-red-600 underline" onClick={() => run(async () => { await api(`/studio/tax-rules/${r._id}`, { method: 'DELETE' }); await reload(); })}>disattiva</button> },
      ]} />
      <form onSubmit={add} className="card mt-4 grid gap-3 md:grid-cols-8">
        <Field label="Regime"><select className="input" {...f.bind('regimeFiscale')}>{['*', 'forfettario', 'semplificato'].map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Attività"><select className="input" {...f.bind('tipoAttivita')}>{['*', 'ncc', 'taxi'].map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Servizio"><select className="input" {...f.bind('tipoServizio')}>{['*', 'urbano', 'extraurbano'].map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Voce"><select className="input" {...f.bind('voce')}>{['*', 'corsa', 'extra', 'pedaggio', 'bollo'].map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Aliquota %"><input className="input" type="number" min="0" max="100" step="0.01" {...f.bind('aliquota')} /></Field>
        <Field label="Natura"><select className="input" {...f.bind('natura')}>{NATURE.map((x) => <option key={x} value={x}>{x || '—'}</option>)}</select></Field>
        <Field label="Riferimento normativo" className="md:col-span-2"><input className="input" maxLength={100} {...f.bind('riferimentoNormativo')} /></Field>
        <div className="md:col-span-8"><button className="btn-primary" disabled={busy} type="submit">Aggiungi regola</button></div>
      </form>

      <h2 className="mb-2 mt-8 text-lg font-semibold">Impostazioni</h2>
      <Table rowKey={(s) => s.key} rows={settings} columns={[
        { label: 'Chiave', render: (s) => <><div className="font-mono text-xs">{s.key}</div><div className="text-xs text-slate-500">{s.descrizione}</div></> },
        { label: 'Valore', render: (s) => <SettingEditor s={s} onSaved={reloadS} /> },
      ]} />
    </>
  );
}

function SettingEditor({ s, onSaved }) {
  const { busy, run } = useAction();
  const initial = JSON.stringify(s.value);
  async function save(e) {
    const raw = e.target.value;
    if (raw === initial) return;
    let value;
    try { value = JSON.parse(raw); } catch { value = raw; }
    await run(async () => { await api(`/studio/settings/${s.key}`, { method: 'PUT', body: { value } }); onSaved(); });
  }
  return <textarea className="input font-mono text-xs" rows={typeof s.value === 'string' && s.value.length > 60 ? 3 : 1} defaultValue={initial} disabled={busy} onBlur={save} />;
}
