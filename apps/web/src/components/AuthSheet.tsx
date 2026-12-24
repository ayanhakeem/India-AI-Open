'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { ApiError } from '@/lib/api';

export function AuthSheet() {
  const { authSheetOpen, authPromptReason, closeAuthSheet, login, signup } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await signup(name, email, password);
      }
      setName('');
      setPassword('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {authSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-sheet-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeAuthSheet}
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.9 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            className="relative w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-stadium-surface border border-stadium-border p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 id="auth-sheet-title" className="font-display text-2xl font-bold tracking-wide">
                  {mode === 'login' ? 'Sign in to play' : 'Join Krikbuzz Live'}
                </h2>
                {authPromptReason && (
                  <p className="text-xs text-stadium-muted mt-1">{authPromptReason}</p>
                )}
              </div>
              <button
                type="button"
                onClick={closeAuthSheet}
                aria-label="Close sign in sheet"
                className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 inline-flex items-center justify-center rounded-xl text-stadium-muted hover:text-stadium-text"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-stadium-bg mb-5">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`min-h-[44px] rounded-lg text-sm font-semibold transition ${
                  mode === 'login'
                    ? 'bg-[#C6F432] text-[#0B1020]'
                    : 'text-stadium-muted hover:text-stadium-text'
                }`}
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                }}
                className={`min-h-[44px] rounded-lg text-sm font-semibold transition ${
                  mode === 'signup'
                    ? 'bg-[#C6F432] text-[#0B1020]'
                    : 'text-stadium-muted hover:text-stadium-text'
                }`}
              >
                Sign up
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium text-stadium-muted mb-1">
                    Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    className="w-full min-h-[44px] rounded-xl bg-stadium-bg border border-stadium-border px-3.5 text-sm text-stadium-text placeholder:text-stadium-muted/60"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-stadium-muted mb-1">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full min-h-[44px] rounded-xl bg-stadium-bg border border-stadium-border px-3.5 text-sm text-stadium-text placeholder:text-stadium-muted/60"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-stadium-muted mb-1">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'signup' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                  className="w-full min-h-[44px] rounded-xl bg-stadium-bg border border-stadium-border px-3.5 text-sm text-stadium-text placeholder:text-stadium-muted/60"
                />
              </div>

              {error && (
                <p role="alert" className="rounded-xl bg-[#FF4D5E]/15 border border-[#FF4D5E]/40 px-3 py-2 text-xs text-[#FF4D5E]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-[#C6F432] text-[#0B1020] font-bold text-sm hover:brightness-95 transition inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {mode === 'login' ? 'Log in' : 'Create free fan account'}
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
