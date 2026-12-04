import { api } from '../../api';
import { Badge, Field, Message, PageTitle, Table, clean, useAction, useApi, useForm } from '../../ui';

/** Fornitori e colleghi per il subappalto; adesione alla rete dei clienti dello studio. */
export default function Fornitori() {
  const { data, reload } = useApi('/t/suppliers?attivo=true');
  const settings = useApi('/t/settings/operativita');
  const f = useForm({});
  const { busy, msg, run } = useAction();
  const rete = settings.data?.rete?.accettaAffidamenti;
  return (
    <>
      <PageTitle>Fornitori e subappalto</PageTitle>
      <div className="card mb-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <div>
          <div className="font-medium">Rete dei colleghi dello studio</div>
          <div className="text-slate-600">Se attiva, i colleghi che ti hanno tra i fornitori (con la tua partita IVA) ti affidano servizi che compaiono direttamente nel tuo planning; tu accetti o rifiuti e loro vedono lo stato.</div>
        </div>
        <button type="button" className={rete ? 'btn-secondary' : 'btn-primary'} disabled={busy || !settings.data} onClick={() => run(async () => { await api('/t/settings/operativita', { method: 'PATCH', body: { rete: { accettaAffidamenti: !rete } } }); await settings.reload(); }, rete ? 'Non ricevi più servizi dalla rete' : 'Ora puoi ricevere servizi dai colleghi')}>{rete ? 'Disattiva' : 'Accetta servizi dalla rete'}</button>
      </div>
      <Table rows={data} empty="Nessun fornitore" columns={[
        { label: 'Fornitore', key: 'denominazione' },
        { label: 'P.IVA', key: 'partitaIva' },
        { label: 'Contatti', render: (s) => [s.telefono, s.email].filter(Boolean).join(' · ') },
        { label: 'Rete', render: (s) => (s.rete === 'attiva' ? <Badge value="ok" label="in rete" /> : s.rete === 'non_attiva' ? <Badge value="in_attesa" label="cliente studio, rete non attiva" /> : <Badge value="bozza" label="via link" />) },
        { label: '', render: (s) => <button type="button" className="text-xs text-red-700 underline" onClick={() => run(async () => { await api(`/t/suppliers/${s._id}`, { method: 'DELETE' }); await reload(); })}>disattiva</button> },
      ]} />
      <form className="card mt-4 grid gap-3 md:grid-cols-5" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/t/suppliers', { method: 'POST', body: clean(f.values) }); await reload(); f.setValues({}); }, 'Fornitore aggiunto'); }}>
        <Field label="Ragione sociale"><input className="input" {...f.bind('denominazione')} required /></Field>
        <Field label="Partita IVA"><input className="input" inputMode="numeric" {...f.bind('partitaIva')} /></Field>
        <Field label="Cellulare"><input className="input" inputMode="tel" {...f.bind('telefono')} /></Field>
        <Field label="Email"><input className="input" type="email" {...f.bind('email')} /></Field>
        <Field label="Note"><input className="input" {...f.bind('note')} /></Field>
        <div className="md:col-span-5"><Message msg={msg} /><button className="btn-primary" disabled={busy} type="submit">Aggiungi</button></div>
      </form>
    </>
  );
}
