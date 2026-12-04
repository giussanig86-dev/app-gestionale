import { useState } from 'react';
import { api, day } from '../../api';
import { Badge, Field, Message, PageTitle, Table, clean, useAction, useApi, useForm } from '../../ui';

const TIPI = {
  veicolo: [['revisione', 'Revisione'], ['assicurazione', 'Assicurazione RCA'], ['bollo', 'Bollo'], ['tagliando', 'Tagliando'], ['licenza', 'Licenza / autorizzazione'], ['ztl', 'Permesso ZTL'], ['altro', 'Altro']],
  autista: [['patente', 'Patente'], ['cqc', 'CQC'], ['kb', 'Certificato KB'], ['visita_medica', 'Visita medica'], ['altro', 'Altro']],
  azienda: [['licenza', 'Licenza / autorizzazione'], ['assicurazione', 'Assicurazione'], ['altro', 'Altro']],
};
const RICORRENZA = { revisione: 24, assicurazione: 12, bollo: 12, tagliando: 12, ztl: 12, patente: 120, cqc: 60, kb: 60, visita_medica: 24 };
const etichetta = (t) => Object.values(TIPI).flat().find(([k]) => k === t)?.[1] || t;
const giorni = (d) => Math.round((new Date(new Date(d).toDateString()) - new Date(new Date().toDateString())) / 86400000);

/** Scadenzario di mezzi, autisti e azienda: avvisi automatici a 30/15/7/1 giorni (notifica ed email). */
export default function Scadenze() {
  const [tutte, setTutte] = useState(false);
  const { data, reload } = useApi(`/t/deadlines${tutte ? '?completata=tutte' : ''}`);
  const { data: vehicles } = useApi('/t/vehicles?attivo=true');
  const { data: users } = useApi('/t/users');
  const f = useForm({ soggetto: 'veicolo', tipo: 'revisione', ricorrenzaMesi: 24 });
  const { busy, msg, run } = useAction();
  const v = f.values;

  return (
    <>
      <PageTitle actions={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tutte} onChange={(e) => setTutte(e.target.checked)} /> mostra completate</label>}>Scadenzario</PageTitle>
      <Table rows={data} empty="Nessuna scadenza" columns={[
        { label: 'Scadenza', render: (d) => {
          const g = giorni(d.scadenza);
          return <span className="flex items-center gap-2">{day(d.scadenza)} {!d.completata && <Badge value={g < 0 ? 'scaduta' : g <= 7 ? 'critico' : g <= 30 ? 'in_scadenza' : 'ok'} label={g < 0 ? `scaduta da ${-g} gg` : g === 0 ? 'oggi' : `tra ${g} gg`} />}</span>;
        } },
        { label: 'Cosa', render: (d) => `${etichetta(d.tipo)}${d.descrizione ? ` · ${d.descrizione}` : ''}` },
        { label: 'Di', render: (d) => (d.soggetto === 'veicolo' ? d.vehicleId?.targa : d.soggetto === 'autista' ? `${d.userId?.nome || ''} ${d.userId?.cognome || ''}` : 'Azienda') },
        { label: 'Rinnovo', render: (d) => (d.ricorrenzaMesi ? `ogni ${d.ricorrenzaMesi} mesi` : '—') },
        { label: '', render: (d) => (d.completata ? <Badge value="ok" label={`fatto ${day(d.completataAt)}`} /> : (
          <span className="flex gap-2">
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(async () => { await api(`/t/deadlines/${d._id}/complete`, { method: 'POST', body: {} }); await reload(); }, d.ricorrenzaMesi ? 'Rinnovata: creata la prossima scadenza' : 'Segnata come fatta')}>Fatto</button>
            <button type="button" className="text-xs text-red-700 underline" onClick={() => {
              // eslint-disable-next-line no-alert
              if (window.confirm('Eliminare la scadenza?')) run(async () => { await api(`/t/deadlines/${d._id}`, { method: 'DELETE' }); await reload(); });
            }}>elimina</button>
          </span>
        )) },
      ]} />
      <Message msg={msg} />

      <form className="card mt-4 grid gap-3 md:grid-cols-6" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/t/deadlines', { method: 'POST', body: clean({ ...v, ricorrenzaMesi: v.ricorrenzaMesi ? Number(v.ricorrenzaMesi) : undefined, vehicleId: v.soggetto === 'veicolo' ? v.vehicleId : undefined, userId: v.soggetto === 'autista' ? v.userId : undefined }) }); await reload(); f.setValues({ ...v, scadenza: '', descrizione: '' }); }, 'Scadenza aggiunta'); }}>
        <Field label="Riguarda"><select className="input" value={v.soggetto} onChange={(e) => f.setValues({ ...v, soggetto: e.target.value, tipo: TIPI[e.target.value][0][0], ricorrenzaMesi: RICORRENZA[TIPI[e.target.value][0][0]] || '' })}>
          <option value="veicolo">Mezzo</option><option value="autista">Autista</option><option value="azienda">Azienda</option>
        </select></Field>
        {v.soggetto === 'veicolo' && <Field label="Mezzo"><select className="input" {...f.bind('vehicleId')} required><option value="">—</option>{(vehicles || []).map((x) => <option key={x._id} value={x._id}>{x.targa}</option>)}</select></Field>}
        {v.soggetto === 'autista' && <Field label="Autista"><select className="input" {...f.bind('userId')} required><option value="">—</option>{(users || []).filter((u) => u.ruolo !== 'studio').map((u) => <option key={u._id} value={u._id}>{u.nome} {u.cognome}</option>)}</select></Field>}
        <Field label="Tipo"><select className="input" value={v.tipo} onChange={(e) => f.setValues({ ...v, tipo: e.target.value, ricorrenzaMesi: RICORRENZA[e.target.value] || '' })}>{TIPI[v.soggetto].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Scade il"><input className="input" type="date" {...f.bind('scadenza')} required /></Field>
        <Field label="Si rinnova ogni (mesi)"><input className="input" type="number" min="1" max="120" {...f.bind('ricorrenzaMesi')} /></Field>
        <Field label="Descrizione"><input className="input" {...f.bind('descrizione')} placeholder="es. polizza n. …" /></Field>
        <div className="md:col-span-6"><button className="btn-primary" disabled={busy} type="submit">Aggiungi scadenza</button></div>
      </form>
    </>
  );
}
