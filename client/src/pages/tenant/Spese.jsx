import { api, day, eur, today } from '../../api';
import { Field, Message, PageTitle, Table, clean, useAction, useApi, useForm } from '../../ui';

const CAT = ['carburante', 'manutenzione', 'pedaggi', 'assicurazione', 'leasing', 'telefono', 'altro'];

export default function Spese() {
  const { data, reload } = useApi('/t/expenses');
  const { data: passive, reload: reloadP } = useApi('/t/passive-invoices');
  const { data: vehicles } = useApi('/t/vehicles');
  const f = useForm({ data: today(), categoria: 'carburante', documento: 'scontrino' });
  const { busy, msg, run } = useAction();
  return (
    <>
      <PageTitle>Spese</PageTitle>
      <form className="card mb-4 grid gap-3 md:grid-cols-7" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/t/expenses', { method: 'POST', body: clean({ ...f.values, importo: Number(f.values.importo), iva: Number(f.values.iva || 0) }) }); await reload(); }, 'Spesa registrata'); }}>
        <Field label="Data"><input className="input" type="date" {...f.bind('data')} required /></Field>
        <Field label="Categoria"><select className="input" {...f.bind('categoria')}>{CAT.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Fornitore"><input className="input" {...f.bind('fornitore')} /></Field>
        <Field label="Importo €"><input className="input" type="number" step="0.01" {...f.bind('importo')} required /></Field>
        <Field label="di cui IVA €"><input className="input" type="number" step="0.01" {...f.bind('iva')} /></Field>
        <Field label="Documento"><select className="input" {...f.bind('documento')}>{['scontrino', 'fattura', 'ricevuta', 'nessuno'].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Veicolo"><select className="input" {...f.bind('vehicleId')}><option value="">—</option>{(vehicles || []).map((v) => <option key={v._id} value={v._id}>{v.targa}</option>)}</select></Field>
        <div className="md:col-span-7"><Message msg={msg} /><button className="btn-primary" disabled={busy} type="submit">Registra</button></div>
      </form>
      <Table rows={data} columns={[
        { label: 'Data', render: (s) => day(s.data) }, { label: 'Categoria', key: 'categoria' }, { label: 'Fornitore', key: 'fornitore' },
        { label: 'Importo', render: (s) => eur(s.importo) }, { label: 'IVA', render: (s) => eur(s.iva) }, { label: 'Documento', key: 'documento' },
      ]} />
      <h2 className="mb-2 mt-6 text-lg font-semibold">Fatture passive ricevute (SdI)</h2>
      <Table rows={passive} empty="Nessuna fattura passiva ricevuta" columns={[
        { label: 'Data', render: (p) => day(p.data) }, { label: 'Fornitore', render: (p) => p.fornitore?.denominazione }, { label: 'Numero', key: 'numero' },
        { label: 'Totale', render: (p) => eur(p.totale) },
        { label: 'Categoria', render: (p) => <select className="input" value={p.categoriaSpesa || ''} onChange={async (e) => { await api(`/t/passive-invoices/${p._id}`, { method: 'PATCH', body: { categoriaSpesa: e.target.value || undefined } }); reloadP(); }}><option value="">—</option>{CAT.map((c) => <option key={c}>{c}</option>)}</select> },
      ]} />
    </>
  );
}
