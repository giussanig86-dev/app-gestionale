import { useState } from 'react';
import { eur, today } from '../../api';
import { PageTitle, Table, useApi } from '../../ui';

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

function Barre({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.totale));
  return (
    <div className="card">
      <div className="flex h-40 items-end gap-2">
        {rows.map((r) => (
          <div key={r.chiave} className="flex flex-1 flex-col items-center gap-1" title={`${eur(r.totale)} · ${r.corse} corse`}>
            <div className="w-full rounded-t bg-slate-700" style={{ height: `${Math.max(2, (r.totale / max) * 128)}px` }} />
            <span className="text-xs text-slate-500">{MESI[Number(r.chiave.slice(5, 7)) - 1]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const cols = (label) => [
  { label, key: 'chiave' },
  { label: 'Corse', key: 'corse' },
  { label: 'Incasso', render: (r) => eur(r.totale) },
  { label: 'Km', key: 'km' },
  { label: 'Medio', render: (r) => eur(r.corse ? r.totale / r.corse : 0) },
];

/** Statistiche sulle corse chiuse (importi IVA inclusa). */
export default function Statistiche() {
  const [da, setDa] = useState(`${today().slice(0, 4)}-01-01`);
  const [a, setA] = useState(today());
  const { data, error } = useApi(`/t/stats?da=${da}&a=${a}`);
  const ORIGINI = { manuale: 'Inserite a mano', preventivo: 'Da preventivo', online: 'Prenotazioni online', rete: 'Dalla rete colleghi' };
  return (
    <>
      <PageTitle actions={<div className="flex gap-2"><input type="date" className="input" value={da} onChange={(e) => setDa(e.target.value)} /><input type="date" className="input" value={a} onChange={(e) => setA(e.target.value)} /></div>}>Statistiche</PageTitle>
      {error && <p className="text-sm text-red-700">{error.message}</p>}
      {data && (
        <div className="space-y-5">
          <div className="grid gap-3 md:grid-cols-4">
            {[['Corse chiuse', data.totali.corse], ['Incasso (IVA incl.)', eur(data.totali.totale)], ['Corsa media', eur(data.totali.medio)], ['Km', data.totali.km.toLocaleString('it-IT')]].map(([l, v]) => (
              <div key={l} className="card"><div className="text-xs text-slate-500">{l}</div><div className="text-2xl font-semibold">{v}</div></div>
            ))}
          </div>
          {data.mesi.length > 0 && <Barre rows={data.mesi} />}
          {data.subappalto.corse > 0 && (
            <div className="card text-sm">Subappalto: {data.subappalto.corse} servizi affidati e completati · incassato {eur(data.subappalto.incassi)} · compensi ai fornitori {eur(data.subappalto.compensi)} · <b>margine {eur(data.subappalto.margine)}</b></div>
          )}
          <div className="grid gap-5 lg:grid-cols-2">
            <div><h2 className="mb-2 font-semibold">Per autista</h2><Table rowKey={(r) => r.chiave} rows={data.autisti} columns={cols('Autista')} /></div>
            <div><h2 className="mb-2 font-semibold">Per mezzo</h2><Table rowKey={(r) => r.chiave} rows={data.mezzi} columns={cols('Targa')} /></div>
            <div><h2 className="mb-2 font-semibold">Primi committenti</h2><Table rowKey={(r) => r.chiave} rows={data.committenti} columns={cols('Committente')} /></div>
            <div><h2 className="mb-2 font-semibold">Da dove arrivano</h2><Table rowKey={(r) => r.chiave} rows={data.origini.map((o) => ({ ...o, chiave: ORIGINI[o.chiave] || o.chiave }))} columns={cols('Origine')} /></div>
          </div>
        </div>
      )}
    </>
  );
}
