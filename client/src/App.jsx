import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import Login from './pages/Login';
import Clienti from './pages/studio/Clienti';
import ClienteDettaglio from './pages/studio/ClienteDettaglio';
import Incaricato from './pages/studio/Incaricato';
import CodaErrori from './pages/studio/CodaErrori';
import RegoleIva from './pages/studio/RegoleIva';
import Notifiche from './pages/studio/Notifiche';
import Dashboard from './pages/tenant/Dashboard';
import Corse from './pages/tenant/Corse';
import Committenti from './pages/tenant/Committenti';
import Veicoli from './pages/tenant/Veicoli';
import Spese from './pages/tenant/Spese';
import Documenti from './pages/tenant/Documenti';
import Export from './pages/tenant/Export';
import Autisti from './pages/tenant/Autisti';
import Autista from './pages/autista/Autista';
import Planning from './pages/tenant/Planning';
import Scadenze from './pages/tenant/Scadenze';
import Preventivi from './pages/tenant/Preventivi';
import Fornitori from './pages/tenant/Fornitori';
import Statistiche from './pages/tenant/Statistiche';
import Servizio from './pages/public/Servizio';
import Preventivo from './pages/public/Preventivo';
import Prenota from './pages/public/Prenota';

function Shell({ links }) {
  const { user, logout } = useAuth();
  return (
    <div className="min-h-screen md:flex">
      <aside className="bg-slate-900 text-slate-100 md:min-h-screen md:w-60">
        <div className="px-4 py-4 text-sm font-semibold">Gestionale NCC<div className="text-xs font-normal text-slate-400">Studio GDS</div></div>
        <nav className="flex flex-wrap gap-1 px-2 pb-3 md:flex-col">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `rounded px-3 py-2 text-sm ${isActive ? 'bg-slate-700' : 'hover:bg-slate-800'}`}>{l.label}</NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-800 px-4 py-3 text-xs text-slate-400">
          {user.email}<button type="button" onClick={logout} className="ml-2 underline">esci</button>
        </div>
      </aside>
      <main className="flex-1 p-4 md:p-6"><Outlet /></main>
    </div>
  );
}

const TENANT_LINKS = [
  { to: '/app', label: 'Riepilogo', end: true },
  { to: '/app/planning', label: 'Planning' },
  { to: '/app/corse', label: 'Corse' },
  { to: '/app/preventivi', label: 'Preventivi e tariffe' },
  { to: '/app/documenti', label: 'Documenti fiscali' },
  { to: '/app/committenti', label: 'Committenti' },
  { to: '/app/veicoli', label: 'Veicoli' },
  { to: '/app/autisti', label: 'Autisti' },
  { to: '/app/scadenze', label: 'Scadenzario' },
  { to: '/app/fornitori', label: 'Fornitori' },
  { to: '/app/spese', label: 'Spese' },
  { to: '/app/statistiche', label: 'Statistiche' },
  { to: '/app/export', label: 'Export DATEV' },
];

const STUDIO_LINKS = [
  { to: '/studio', label: 'Clienti', end: true },
  { to: '/studio/incaricato', label: 'Incaricato AdE' },
  { to: '/studio/coda-errori', label: 'Coda errori' },
  { to: '/studio/regole-iva', label: 'Regole IVA e impostazioni' },
  { to: '/studio/notifiche', label: 'Notifiche' },
];

function Home() {
  const { user } = useAuth();
  if (user.ruolo === 'studio') return <Navigate to="/studio" replace />;
  if (user.ruolo === 'autista') return <Navigate to="/autista" replace />;
  return <Navigate to="/app" replace />;
}

const tenantRoutes = (
  <>
    <Route index element={<Dashboard />} />
    <Route path="planning" element={<Planning />} />
    <Route path="corse" element={<Corse />} />
    <Route path="preventivi" element={<Preventivi />} />
    <Route path="scadenze" element={<Scadenze />} />
    <Route path="fornitori" element={<Fornitori />} />
    <Route path="statistiche" element={<Statistiche />} />
    <Route path="documenti" element={<Documenti />} />
    <Route path="committenti" element={<Committenti />} />
    <Route path="veicoli" element={<Veicoli />} />
    <Route path="autisti" element={<Autisti />} />
    <Route path="spese" element={<Spese />} />
    <Route path="export" element={<Export />} />
  </>
);

/** Pagine pubbliche (link inviati ad autisti, fornitori e clienti; modulo di prenotazione). */
const PUBLIC = /^\/(s|q|prenota)\//;
function PublicRoutes() {
  return (
    <div className="min-h-screen bg-white">
      <Routes>
        <Route path="/s/:token" element={<Servizio />} />
        <Route path="/q/:token" element={<Preventivo />} />
        <Route path="/prenota/:slug" element={<Prenota />} />
      </Routes>
    </div>
  );
}

export default function App() {
  const { pathname } = useLocation();
  if (PUBLIC.test(pathname)) return <PublicRoutes />;
  return <PrivateApp />;
}

function PrivateApp() {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-6 text-sm text-slate-500">Caricamento…</div>;
  if (!user) return <Routes><Route path="*" element={<Login />} /></Routes>;
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      {user.ruolo === 'studio' && (
        <Route path="/studio" element={<Shell links={STUDIO_LINKS} />}>
          <Route index element={<Clienti />} />
          <Route path="clienti/:id" element={<ClienteDettaglio />} />
          <Route path="incaricato" element={<Incaricato />} />
          <Route path="coda-errori" element={<CodaErrori />} />
          <Route path="regole-iva" element={<RegoleIva />} />
          <Route path="notifiche" element={<Notifiche />} />
        </Route>
      )}
      {/* area del cliente: per lo studio vale il cliente selezionato */}
      {user.ruolo !== 'autista' && (
        <Route path="/app" element={<Shell links={user.ruolo === 'studio' ? [{ to: '/studio', label: '← Console studio', end: true }, ...TENANT_LINKS] : TENANT_LINKS} />}>
          {tenantRoutes}
        </Route>
      )}
      <Route path="/autista" element={<Autista />} />
      <Route path="*" element={<Home />} />
    </Routes>
  );
}
