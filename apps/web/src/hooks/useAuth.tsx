'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { UserDTO } from '@krikbuzz/shared';
import { api } from '@/lib/api';

interface AuthContextValue {
  user: UserDTO | null;
  token: string | null;
  isLoading: boolean;
  authSheetOpen: boolean;
  authPromptReason: string | null;
  openAuthSheet: (reason?: string) => void;
  closeAuthSheet: () => void;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  requireAuthAction: (reason: string, action: () => void) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_KEY = 'kb_auth_token';
const USER_KEY = 'kb_auth_user';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authSheetOpen, setAuthSheetOpen] = useState(false);
  const [authPromptReason, setAuthPromptReason] = useState<string | null>(null);

  useEffect(() => {
    try {
      const savedToken = localStorage.getItem(TOKEN_KEY);
      const savedUser = localStorage.getItem(USER_KEY);
      if (savedToken && savedUser) {
        setToken(savedToken);
        setUser(JSON.parse(savedUser));
        api
          .me(savedToken)
          .then((res) => {
            setUser(res.user);
            localStorage.setItem(USER_KEY, JSON.stringify(res.user));
          })
          .catch(() => {
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(USER_KEY);
            setToken(null);
            setUser(null);
          })
          .finally(() => setIsLoading(false));
        return;
      }
    } catch {
      // ignore storage errors
    }
    setIsLoading(false);
  }, []);

  const persistAuth = (newToken: string, newUser: UserDTO) => {
    setToken(newToken);
    setUser(newUser);
    try {
      localStorage.setItem(TOKEN_KEY, newToken);
      localStorage.setItem(USER_KEY, JSON.stringify(newUser));
    } catch {
      // ignore
    }
  };

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login({ email, password });
    persistAuth(res.token, res.user);
    setAuthSheetOpen(false);
    setAuthPromptReason(null);
  }, []);

  const signup = useCallback(async (name: string, email: string, password: string) => {
    const res = await api.signup({ name, email, password });
    persistAuth(res.token, res.user);
    setAuthSheetOpen(false);
    setAuthPromptReason(null);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {
      // ignore
    }
  }, []);

  const openAuthSheet = useCallback((reason?: string) => {
    setAuthPromptReason(reason ?? null);
    setAuthSheetOpen(true);
  }, []);

  const closeAuthSheet = useCallback(() => {
    setAuthSheetOpen(false);
    setAuthPromptReason(null);
  }, []);

  const requireAuthAction = useCallback(
    (reason: string, action: () => void) => {
      if (token && user) {
        action();
        return true;
      }
      openAuthSheet(reason);
      return false;
    },
    [token, user, openAuthSheet]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        authSheetOpen,
        authPromptReason,
        openAuthSheet,
        closeAuthSheet,
        login,
        signup,
        logout,
        requireAuthAction,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
