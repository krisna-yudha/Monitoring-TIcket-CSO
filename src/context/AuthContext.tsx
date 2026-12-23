import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  apiClient,
  ApiClientError,
  getStoredAuthToken,
  setStoredAuthToken,
} from '../services/api/apiClient';
import type { AuthUser } from '../types/spreadsheet';

interface AuthContextValue {
  user: AuthUser | null;
  isLoadingAuth: boolean;
  authError: string | null;
  login: (username: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  clearAuthError: () => void;
  updateCurrentUser: (updater: (prev: AuthUser | null) => AuthUser | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  initialUser = null,
}: {
  children: ReactNode;
  initialUser?: AuthUser | null;
}) {
  const [user, setUser] = useState<AuthUser | null>(initialUser);
  const [isLoadingAuth, setIsLoadingAuth] = useState(() =>
    initialUser ? false : Boolean(getStoredAuthToken()),
  );
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (initialUser) return;
    const token = getStoredAuthToken();
    if (!token) {
      setIsLoadingAuth(false);
      return;
    }

    let cancelled = false;
    apiClient
      .me()
      .then((res) => {
        if (!cancelled) {
          setUser(res.user);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStoredAuthToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingAuth(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [initialUser]);

  useEffect(() => {
    if (initialUser || typeof window === 'undefined') return;
    const handleUnauthorized = (event: Event) => {
      const detail = (event as CustomEvent<string | undefined>).detail;
      setStoredAuthToken(null);
      setUser(null);
      setAuthError(detail || 'Sesi Anda telah berakhir. Silakan login kembali.');
    };
    window.addEventListener('eskal:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('eskal:unauthorized', handleUnauthorized);
  }, [initialUser]);

  const login = useCallback(async (username: string, password: string): Promise<boolean> => {
    setAuthError(null);
    try {
      const res = await apiClient.login(username, password);
      setStoredAuthToken(res.token);
      setUser(res.user);
      return true;
    } catch (err) {
      if (err instanceof ApiClientError) {
        setAuthError(err.details ? `${err.message} ${err.details}` : err.message);
      } else {
        setAuthError('Gagal login. Periksa koneksi server.');
      }
      return false;
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getStoredAuthToken()) {
        await apiClient.logout();
      }
    } catch {
      // Ignore logout network error and clear token locally.
    } finally {
      setStoredAuthToken(null);
      setUser(null);
    }
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const updateCurrentUser = useCallback(
    (updater: (prev: AuthUser | null) => AuthUser | null) => {
      setUser(updater);
    },
    [],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoadingAuth,
      authError,
      login,
      logout,
      clearAuthError,
      updateCurrentUser,
    }),
    [user, isLoadingAuth, authError, login, logout, clearAuthError, updateCurrentUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
