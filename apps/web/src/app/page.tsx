'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, MapPin, Moon, Sun, Zap } from 'lucide-react';
import type { MatchDTO } from '@krikbuzz/shared';
import { api } from '@/lib/api';
import { useTheme } from '@/hooks/useTheme';

export default function HomePage() {
  const { theme, toggleTheme } = useTheme();
  const [matches, setMatches] = useState<MatchDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setError(null);
    api
      .listMatches()
      .then((res) => setMatches(res.matches))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to reach live API'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="min-h-screen">
      <header className="border-b border-stadium-border bg-stadium-bg/90 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="h-9 w-9 rounded-xl bg-[#C6F432] text-[#0B1020] inline-flex items-center justify-center">
              <Zap className="h-5 w-5 fill-current" />
            </span>
            <div>
              <div className="font-display text-2xl font-bold tracking-wide leading-none">
                KRIKBUZZ <span className="text-[#C6F432]">LIVE</span>
              </div>
              <div className="text-[10px] text-stadium-muted uppercase tracking-widest">
                Real-Time Match Centre
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-stadium-surface border border-stadium-border inline-flex items-center justify-center text-stadium-muted hover:text-stadium-text"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8 space-y-6">
        <div className="space-y-1">
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight">
            Live &amp; Featured Matches
          </h1>
          <p className="text-sm text-stadium-muted max-w-xl">
            Sub-second WebSocket scores with gap-free replay, AI commentary, over predictions,
            moderated fan chat, and grounded match Q&amp;A.
          </p>
        </div>

        {loading && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="h-48 rounded-2xl shimmer-bar" />
            <div className="h-48 rounded-2xl shimmer-bar" />
          </div>
        )}

        {error && !loading && (
          <div className="rounded-2xl bg-stadium-surface border border-[#FF4D5E]/40 p-6 text-center space-y-3">
            <p className="text-sm text-[#FF4D5E]">{error}</p>
            <button
              type="button"
              onClick={load}
              className="min-h-[44px] rounded-xl bg-[#C6F432] text-[#0B1020] px-5 text-sm font-bold"
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !error && matches.length === 0 && (
          <div className="rounded-2xl bg-stadium-surface border border-stadium-border p-10 text-center">
            <p className="font-display text-xl font-bold">No matches scheduled</p>
            <p className="text-xs text-stadium-muted mt-1">Run the seed script to add the live demo match.</p>
          </div>
        )}

        {!loading && !error && matches.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            {matches.map((match) => (
              <Link
                key={match.id}
                href={`/match/${match.id}`}
                className="group rounded-2xl bg-stadium-surface border border-stadium-border p-5 hover:border-[#C6F432]/60 transition flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FF4D5E]/15 border border-[#FF4D5E]/40 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-[#FF4D5E]">
                      <span className="h-2 w-2 rounded-full bg-[#FF4D5E] animate-pulseLive" />
                      {match.status === 'live' ? 'LIVE' : match.status}
                    </span>
                    <span className="text-[11px] font-semibold text-stadium-muted tabular-nums">
                      {match.format} · Cycle #{match.currentCycle}
                    </span>
                  </div>

                  <div>
                    <h2 className="font-display text-2xl font-bold leading-tight group-hover:text-[#C6F432] transition">
                      {match.teamA}
                    </h2>
                    <div className="text-xs text-stadium-muted font-semibold my-0.5">vs</div>
                    <h2 className="font-display text-2xl font-bold leading-tight group-hover:text-[#C6F432] transition">
                      {match.teamB}
                    </h2>
                  </div>

                  <p className="text-xs text-stadium-muted flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    {match.venue}
                  </p>
                </div>

                <div className="pt-3 border-t border-stadium-border flex items-center justify-between text-xs">
                  <span className="text-stadium-muted truncate pr-2">{match.tossSummary}</span>
                  <span className="inline-flex items-center gap-1 font-bold text-[#C6F432] shrink-0">
                    Open
                    <ArrowRight className="h-4 w-4 group-hover:translate-x-0.5 transition" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
