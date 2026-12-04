import { api } from '../../api';
import { Badge, Field, Message, PageTitle, Table, clean, useAction, useApi, useForm } from '../../ui';

export default function Autisti() {
  const { data, reload } = useApi('/t/users');
  const f = useForm({ ruolo: 'autista' });
  const { busy, msg, run } = useAction();
  return (
    <>
      <PageTitle>Autisti e utenti</PageTitle>
      <Table rows={data} columns={[
        { label: 'Nome', render: (u) => `${u.nome || ''} ${u.cognome || ''}` }, { label: 'Email', key: 'email' },
        { label: 'Ruolo', render: (u) => <Badge value={u.ruolo} /> }, { label: 'Dispositivo', key: 'dispositivo' },
        { label: 'Cassa MF1', render: (u) => (u.cashRegisterId ? '✓' : '—') },
        { label: 'Attivo', render: (u) => <button type="button" className="underline" onClick={() => run(async () => { await api(`/t/users/${u._id}`, { method: 'PATCH', body: { attivo: !u.attivo } }); await reload(); })}>{u.attivo ? 'sì' : 'no'}</button> },
      ]} />
      <form className="card mt-4 grid gap-3 md:grid-cols-6" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/t/users', { method: 'POST', body: clean(f.values) }); await reload(); }, 'Utente creato'); }}>
        <Field label="Nome"><input className="input" {...f.bind('nome')} /></Field>
        <Field label="Cognome"><input className="input" {...f.bind('cognome')} /></Field>
        <Field label="Email"><input className="input" type="email" {...f.bind('email')} required /></Field>
        <Field label="Password iniziale"><input className="input" type="password" minLength={10} {...f.bind('password')} required /></Field>
        <Field label="Ruolo"><select className="input" {...f.bind('ruolo')}><option value="autista">Autista</option><option value="titolare">Titolare</option></select></Field>
        <Field label="Dispositivo"><input className="input" {...f.bind('dispositivo')} /></Field>
        <div className="md:col-span-6"><Message msg={msg} /><button className="btn-primary" disabled={busy} type="submit">Crea</button></div>
      </form>
    </>
  );
}
