import { api, day } from '../../api';
import { Field, Message, PageTitle, Table, clean, useAction, useApi, useForm } from '../../ui';

export default function Veicoli() {
  const { data, reload } = useApi('/t/vehicles');
  const f = useForm({ licenza: { tipo: 'ncc' } });
  const { busy, msg, run } = useAction();
  return (
    <>
      <PageTitle>Veicoli e licenze</PageTitle>
      <Table rows={(data || []).filter((x) => x.attivo !== false)} columns={[
        { label: 'Targa', key: 'targa' }, { label: 'Modello', key: 'marcaModello' }, { label: 'Posti', key: 'posti' },
        { label: 'Licenza', render: (v) => `${v.licenza?.tipo?.toUpperCase()} ${v.licenza?.numero || ''} ${v.licenza?.comune || ''}` },
        { label: 'Scadenza', render: (v) => day(v.licenza?.scadenza) },
      ]} />
      <form className="card mt-4 grid gap-3 md:grid-cols-6" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/t/vehicles', { method: 'POST', body: clean({ ...f.values, posti: f.values.posti ? Number(f.values.posti) : undefined }) }); await reload(); }, 'Veicolo aggiunto'); }}>
        <Field label="Targa"><input className="input uppercase" {...f.bind('targa')} required /></Field>
        <Field label="Marca e modello"><input className="input" {...f.bind('marcaModello')} /></Field>
        <Field label="Posti"><input className="input" type="number" {...f.bind('posti')} /></Field>
        <Field label="Licenza"><select className="input" {...f.bind('licenza.tipo')}><option value="ncc">NCC</option><option value="taxi">Taxi</option></select></Field>
        <Field label="Numero"><input className="input" {...f.bind('licenza.numero')} /></Field>
        <Field label="Comune"><input className="input" {...f.bind('licenza.comune')} /></Field>
        <div className="md:col-span-6"><Message msg={msg} /><button className="btn-primary" disabled={busy} type="submit">Aggiungi</button></div>
      </form>
    </>
  );
}
