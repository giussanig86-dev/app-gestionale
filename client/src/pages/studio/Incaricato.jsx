import { api, day } from '../../api';
import { Badge, Field, Message, PageTitle, clean, useAction, useApi, useForm } from '../../ui';

export default function Incaricato() {
  const { data: a, reload } = useApi('/studio/appointee');
  const nuovo = useForm({});
  const cred = useForm({ password: '', pin: '' });
  const { busy, msg, run } = useAction();

  if (a === null) {
    return (
      <>
        <PageTitle>Incaricato AdE dello studio</PageTitle>
        <p className="mb-3 text-sm text-slate-600">Persona dello studio che i clienti nominano sul portale Fatture e Corrispettivi. Una sola password Fisconline per tutti i clienti in binario A.</p>
        <form className="card grid max-w-2xl gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/studio/appointee', { method: 'POST', body: clean(nuovo.values) }); await reload(); }, 'Incaricato creato'); }}>
          <Field label="Nome e cognome"><input className="input" {...nuovo.bind('nome')} required /></Field>
          <Field label="Codice fiscale"><input className="input uppercase" {...nuovo.bind('fiscalId')} required /></Field>
          <Field label="Email"><input className="input" type="email" {...nuovo.bind('email')} required /></Field>
          <Field label="Cellulare (+39…)"><input className="input" {...nuovo.bind('telefono')} /></Field>
          <div className="md:col-span-2"><Message msg={msg} /><button className="btn-primary" disabled={busy} type="submit">Crea incaricato su A-Cube</button></div>
        </form>
      </>
    );
  }
  if (!a) return null;
  const s = a.scadenza;
  return (
    <>
      <PageTitle>Incaricato AdE dello studio</PageTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card space-y-2 text-sm">
          <div className="text-lg font-semibold">{a.nome} <span className="text-sm font-normal text-slate-500">{a.fiscalId}</span></div>
          <div>Stato: <Badge value={s.stato} /></div>
          <div>Password aggiornata il: <b>{day(a.credenzialiAggiornateIl) || '—'}</b></div>
          <div>Scade il: <b>{day(a.passwordScadeIl) || '—'}</b>{s.giorni !== null && <span className={s.giorni <= 7 ? 'ml-2 font-semibold text-red-600' : 'ml-2'}>({s.giorni} giorni)</span>}</div>
          <div>Avvisi inviati: {(a.avvisiInviati || []).map((x) => `T-${x.soglia}`).join(', ') || 'nessuno'}</div>
          {a.ultimoErroreAuth?.at && <div className="rounded bg-red-50 p-2 text-red-800">Ultimo errore di autenticazione AdE ({day(a.ultimoErroreAuth.at)}): {a.ultimoErroreAuth.messaggio}</div>}
        </section>
        <section className="card">
          <h2 className="mb-1 font-semibold">Aggiorna credenziali Fisconline</h2>
          <p className="mb-3 text-xs text-slate-500">Prima rinnova la password sul portale AdE, poi inseriscila qui. Password e PIN vengono passati ad A-Cube e non sono salvati nel gestionale. Gli invii bloccati per errore di autenticazione ripartono subito.</p>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api('/studio/appointee/credentials', { method: 'PUT', body: clean(cred.values) }); cred.setValues({ password: '', pin: '' }); await reload(); return r; }, 'Credenziali aggiornate su A-Cube'); }}>
            <Field label="Nuova password"><input className="input" type="password" autoComplete="new-password" {...cred.bind('password')} required /></Field>
            <Field label="PIN Fisconline"><input className="input" type="password" autoComplete="off" {...cred.bind('pin')} required /></Field>
            <Field label="Username (solo se diverso dal codice fiscale)"><input className="input" {...cred.bind('username')} /></Field>
            <Message msg={msg} />
            <button className="btn-primary" disabled={busy} type="submit">Invia ad A-Cube</button>
          </form>
        </section>
      </div>
    </>
  );
}
