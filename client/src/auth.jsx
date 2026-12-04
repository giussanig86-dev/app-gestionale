import { createContext, useContext, useEffect, useState } from 'react';
import { api, setToken, setActiveTenant } from './api';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!localStorage.getItem('token')) { setLoading(false); return; }
    api('/auth/me').then(setUser).catch(() => setToken(null)).finally(() => setLoading(false));
  }, []);

  async function login(email, password) {
    const r = await api('/auth/login', { method: 'POST', body: { email, password } });
    setToken(r.token);
    if (r.user.ruolo !== 'studio') setActiveTenant(null);
    const me = await api('/auth/me');
    setUser(me);
    return me;
  }

  function logout() { setToken(null); setActiveTenant(null); setUser(null); }

  return <AuthCtx.Provider value={{ user, loading, login, logout }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
