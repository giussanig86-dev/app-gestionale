import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, eur, setActiveTenant, today } from '../../api';
import { Badge, Field, Message, PageTitle, Table, useAction, useApi } from '../../ui';
import { TenantForm } from './Clienti';

const STEP_LABEL = {
  anagrafica: 'Verifica anagrafica',
  brc: 'Crea BusinessRegistryConfiguration su A-Cube (con webhook)',
  nominaIncaricato: 'Nomina dell\'incaricato sul portale Fatture e Corrispettivi (manuale)',
  assignIncaricato: 'Collega l\'incaricato al cliente (assign)',
  numerazione: 'Numerazione fatture',
  testInvio: 'Test: validazione fattura di prova',
  merchant: 'Art. 24: crea merchant MF2',
  ateco: 'Art. 24: codici ATECO (2-5)',
  pem: 'Art. 24: crea PEM',
  pemAttivato: 'Art. 24: attiva PEM (certificato AdE)',
  pemConfigurato: 'Art. 24: configura intestazione e piè di pagina',
};

export default function ClienteDettaglio() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, reload } = useApi(`/studio/tenants/${id}`);
  const { busy, msg, run } = useAction();
  const [modifica, setModifica] = useState(false);
  const [rec, setRec] = useState(null);
  const [periodo, setPeriodo] = useState({ da: today().slice(0, 8) + '01', a: today() });
  if (!data) return null;
  const { tenant: t, utenti, casse, steps, progress } = data;
  const nome = t.denominazione || `${t.nome} ${t.cognome}`;

  const step = (s, body) => run(async () => { await api(`/studio/tenants/${id}/onboarding/${s}`, { method: 'POST', body: body || {} }); await reload(); }, `${STEP_LABEL[s]}: fatto`);

  function apriArea() { setActiveTenant(id); nav('/app'); }

  return (
    <>
      <PageTitle actions={<>
        <button type="button" className="btn-secondary" onClick={() => setModifica(!modifica)}>{modifica ? 'Chiudi modifica' : 'Modifica anagrafica'}</button>
        <button type="button" className="btn-primary" onClick={apriArea}>Apri area cliente →</button>
      </>}>
        <Link to="/studio" className="text-slate-400">Clienti /</Link> {nome}
      </PageTitle>
      <Message msg={msg} />
      {modifica && <div className="mb-4"><TenantForm initial={t} onSubmit={async (b) => { await api(`/studio/tenants/${id}`, { method: 'PATCH', body: b }); await reload(); }} /></div>}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <h2 className="mb-2 font-semibold">Onboarding <Badge value={t.onboarding?.stato} /> <span className="text-sm text-slate-500">{progress.completati}/{progress.totali}</span></h2>
          <ol className="space-y-2">
            {steps.map((s) => {
              const st = t.onboarding?.steps?.[s];
              return (
                <li key={s} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 text-sm">
                  <span>{st?.done ? '✅' : '⬜️'} {STEP_LABEL[s]}{st?.note && <span className="block text-xs text-slate-500">{st.note}</span>}</span>
                  {s === 'nominaIncaricato'
                    ? <button type="button" className="btn-secondary" disabled={busy} onClick={() => step(s, { data: today() })}>{st?.done ? 'Riconferma' : 'Confermo nomina'}</button>
                    : <button type="button" className="btn-secondary" disabled={busy} onClick={() => step(s)}>{st?.done ? 'Ripeti' : 'Esegui'}</button>}
                </li>
              );
            })}
          </ol>
          {t.corrispettiviMode === 'web' && (
            <p className="mt-3 text-xs text-slate-500">
              Nomina: il cliente (o lo studio con delega) accede a Fatture e Corrispettivi → Gestione incarichi e nomina come incaricato
              per i corrispettivi la persona dello studio configurata in «Incaricato AdE». Solo dopo si esegue l'assign.
            </p>
          )}
        </section>

        <section className="card space-y-3">
          <h2 className="font-semibold">Corrispettivi</h2>
          <p className="text-sm">Binario attivo: <Badge value={t.corrispettiviMode} label={t.corrispettiviMode === 'web' ? 'A · procedura web AdE' : 'B · art. 24 (MF1/MF2)'} /></p>
          <div className="flex gap-2">
            {['web', 'art24'].filter((m) => m !== t.corrispettiviMode).map((m) => (
              <button key={m} type="button" className="btn-secondary" disabled={busy}
                onClick={() => run(async () => { await api(`/studio/tenants/${id}`, { method: 'PATCH', body: { corrispettiviMode: m } }); await reload(); }, 'Binario cambiato')}>
                Passa a {m === 'web' ? 'web AdE' : 'art. 24'}
              </button>
            ))}
          </div>
          {t.acube?.pemSerial && <p className="text-sm">PEM {t.acube.pemSerial} <Badge value={t.acube.pemStatus} /></p>}
          <h3 className="pt-2 text-sm font-semibold">Utenti e casse</h3>
          <Table rows={utenti} columns={[
            { label: 'Utente', render: (u) => `${u.nome || ''} ${u.cognome || ''} (${u.email})` },
            { label: 'Ruolo', key: 'ruolo' },
            { label: 'Cassa MF1', render: (u) => {
              const c = casse.find((x) => x._id === u.cashRegisterId);
              if (c) return c.nome;
              if (u.ruolo === 'autista' && t.acube?.pemSerial) {
                return <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api(`/studio/tenants/${id}/cash-registers`, { method: 'POST', body: { userId: u._id } }); await reload(); }, 'Cassa creata')}>Crea cassa</button>;
              }
              return '—';
            } },
          ]} />
        </section>

        <section className="card lg:col-span-2">
          <h2 className="mb-2 font-semibold">Riconciliazione corrispettivi</h2>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Da"><input className="input" type="date" value={periodo.da} onChange={(e) => setPeriodo({ ...periodo, da: e.target.value })} /></Field>
            <Field label="A"><input className="input" type="date" value={periodo.a} onChange={(e) => setPeriodo({ ...periodo, a: e.target.value })} /></Field>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => setRec(await api(`/studio/tenants/${id}/reconciliation?da=${periodo.da}&a=${periodo.a}`)))}>Confronta con A-Cube</button>
          </div>
          {rec && <div className="mt-3"><Table rowKey={(r) => r.data} rows={rec} columns={[
            { label: 'Giorno', key: 'data' },
            { label: 'Gestionale', render: (r) => eur(r.gestionale) },
            { label: 'A-Cube', render: (r) => eur(r.acube) },
            { label: 'Differenza', render: (r) => <span className={r.ok ? '' : 'font-semibold text-red-600'}>{eur(r.differenza)}</span> },
          ]} /></div>}
        </section>
      </div>
    </>
  );
}
