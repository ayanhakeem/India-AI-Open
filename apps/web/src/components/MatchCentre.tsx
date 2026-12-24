'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowLeft,
  Bell,
  ClipboardList,
  MessageSquare,
  Moon,
  Sparkles,
  Sun,
  Trophy,
  WifiOff,
  LogOut,
  User,
  RefreshCw,
} from 'lucide-react';
import { useMatchStream } from '@/hooks/useMatchStream';
import { useTheme } from '@/hooks/useTheme';
import { useAuth } from '@/hooks/useAuth';
import { api } from '@/lib/api';
import { ConnectionPill } from './ConnectionPill';
import { StickyScoreboard } from './StickyScoreboard';
import { LiveFeedPanel } from './LiveFeedPanel';
import { ScorecardPanel } from './ScorecardPanel';
import { PredictPanel } from './PredictPanel';
import { ChatPanel } from './ChatPanel';
import { AskPanel } from './AskPanel';
import { AuthSheet } from './AuthSheet';

type MobileTab = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';
type RightTab = 'predict' | 'chat' | 'ask';
type CenterTab = 'live' | 'scorecard';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function MatchCentre({ matchId }: { matchId: string }) {
  const stream = useMatchStream(matchId);
  const { theme, toggleTheme } = useTheme();
  const { user, token, openAuthSheet, logout } = useAuth();

  const [mobileTab, setMobileTab] = useState<MobileTab>('live');
  const [centerTab, setCenterTab] = useState<CenterTab>('live');
  const [rightTab, setRightTab] = useState<RightTab>('predict');
  const [pushStatus, setPushStatus] = useState<'idle' | 'enabled' | 'unavailable'>('idle');

  const enablePush = async () => {
    try {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        setPushStatus('unavailable');
        return;
      }
      const keyRes = await api.getVapidKey();
      if (!keyRes.enabled || !keyRes.publicKey) {
        setPushStatus('unavailable');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return;

      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey),
      });
      const json = sub.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
        await api.subscribePush(
          {
            endpoint: json.endpoint,
            keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          },
          token
        );
        setPushStatus('enabled');
      }
    } catch {
      setPushStatus('unavailable');
    }
  };

  if (stream.isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-6 space-y-4">
        <div className="h-12 rounded-2xl shimmer-bar" />
        <div className="h-44 rounded-2xl shimmer-bar" />
        <div className="h-72 rounded-2xl shimmer-bar" />
      </div>
    );
  }

  if (stream.error || !stream.match) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center space-y-4">
        <h1 className="font-display text-3xl font-bold">Unable to load match</h1>
        <p className="text-sm text-stadium-muted">{stream.error ?? 'Match not found.'}</p>
        <button
          type="button"
          onClick={stream.retry}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#C6F432] text-[#0B1020] px-5 font-bold text-sm"
        >
          <RefreshCw className="h-4 w-4" />
          Retry
        </button>
      </div>
    );
  }

  const activeCycle = stream.scorecard?.cycle ?? stream.match.currentCycle;

  return (
    <div className="min-h-screen pb-24 lg:pb-8">
      {/* Top Header */}
      <header className="sticky top-0 z-40 border-b border-stadium-border bg-stadium-bg/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href="/"
              aria-label="Back to matches"
              className="min-w-[40px] min-h-[40px] -ml-1 inline-flex items-center justify-center rounded-xl text-stadium-muted hover:text-stadium-text"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <h1 className="font-display text-lg font-bold tracking-wide leading-tight truncate">
                {stream.match.shortTitle}
              </h1>
              <p className="text-[10px] text-stadium-muted truncate hidden sm:block">
                {stream.match.venue}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ConnectionPill
              state={stream.connectionState}
              caughtUpCount={stream.caughtUpCount}
            />

            <button
              type="button"
              onClick={() => void enablePush()}
              aria-label="Enable wicket push notifications"
              title={
                pushStatus === 'enabled'
                  ? 'Wicket alerts enabled'
                  : pushStatus === 'unavailable'
                    ? 'Push alerts require VAPID keys on server'
                    : 'Enable wicket alerts'
              }
              className={`min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl border transition ${
                pushStatus === 'enabled'
                  ? 'bg-[#C6F432]/15 border-[#C6F432]/40 text-[#C6F432]'
                  : 'bg-stadium-surface border-stadium-border text-stadium-muted hover:text-stadium-text'
              }`}
            >
              <Bell className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl bg-stadium-surface border border-stadium-border text-stadium-muted hover:text-stadium-text"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {user ? (
              <button
                type="button"
                onClick={logout}
                aria-label="Log out"
                title={`Signed in as ${user.name}`}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-stadium-surface border border-stadium-border px-2.5 text-xs font-semibold text-stadium-text hover:border-[#FF4D5E]/60"
              >
                <span className="hidden sm:inline max-w-[90px] truncate">{user.name}</span>
                <LogOut className="h-3.5 w-3.5 text-stadium-muted" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAuthSheet('Sign in to predict, chat, and ask the match.')}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#C6F432] text-[#0B1020] px-3 text-xs font-bold hover:brightness-95"
              >
                <User className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign in</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Offline Banner */}
      {stream.connectionState === 'offline' && (
        <div
          role="status"
          className="bg-[#FF4D5E]/20 border-b border-[#FF4D5E]/40 text-xs text-center py-2 px-4 flex items-center justify-center gap-2"
        >
          <WifiOff className="h-3.5 w-3.5 text-[#FF4D5E]" />
          You are offline — showing the last cached scorecard. Will reconnect automatically.
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-3 sm:px-6 pt-4">
        {/* Desktop 3-Column Layout */}
        <div className="hidden lg:grid lg:grid-cols-12 lg:gap-5 lg:items-start">
          {/* Left Column: Match Meta & Navigation */}
          <aside className="col-span-3 sticky top-20 space-y-4">
            <div className="rounded-2xl bg-stadium-surface border border-stadium-border p-4 space-y-2">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#C6F432]">
                <span className="h-2 w-2 rounded-full bg-[#C6F432] animate-pulseLive" />
                {stream.match.format} · Cycle #{activeCycle}
              </div>
              <h2 className="font-display text-2xl font-bold leading-tight">
                {stream.match.title}
              </h2>
              <p className="text-xs text-stadium-muted">{stream.match.venue}</p>
              <p className="text-xs text-stadium-text pt-2 border-t border-stadium-border">
                {stream.match.tossSummary}
              </p>
            </div>

            <nav aria-label="Primary match views" className="rounded-2xl bg-stadium-surface border border-stadium-border p-2 space-y-1">
              <button
                type="button"
                onClick={() => setCenterTab('live')}
                className={`w-full min-h-[44px] flex items-center gap-2.5 rounded-xl px-3 text-sm font-semibold transition ${
                  centerTab === 'live'
                    ? 'bg-[#C6F432] text-[#0B1020]'
                    : 'text-stadium-muted hover:text-stadium-text hover:bg-stadium-surface2'
                }`}
              >
                <Activity className="h-4 w-4" />
                Live Ball Feed
              </button>
              <button
                type="button"
                onClick={() => setCenterTab('scorecard')}
                className={`w-full min-h-[44px] flex items-center gap-2.5 rounded-xl px-3 text-sm font-semibold transition ${
                  centerTab === 'scorecard'
                    ? 'bg-[#C6F432] text-[#0B1020]'
                    : 'text-stadium-muted hover:text-stadium-text hover:bg-stadium-surface2'
                }`}
              >
                <ClipboardList className="h-4 w-4" />
                Full Scorecard
              </button>
            </nav>

            {stream.scorecard && (
              <div className="rounded-2xl bg-stadium-surface border border-stadium-border p-4 grid grid-cols-2 gap-3 text-center">
                <div>
                  <div className="text-[10px] uppercase text-stadium-muted">Fours</div>
                  <div className="font-display text-2xl font-bold text-[#3B9EFF] tabular-nums">
                    {stream.scorecard.totalFours}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-stadium-muted">Sixes</div>
                  <div className="font-display text-2xl font-bold text-[#A855F7] tabular-nums">
                    {stream.scorecard.totalSixes}
                  </div>
                </div>
              </div>
            )}
          </aside>

          {/* Center Column: Scoreboard + Feed/Scorecard */}
          <div className="col-span-5 space-y-4">
            <div className="sticky top-[72px] z-20">
              <StickyScoreboard
                match={stream.match}
                scorecard={stream.scorecard}
                lastEventFlash={stream.lastEventFlash}
              />
            </div>

            {centerTab === 'live' ? (
              <LiveFeedPanel
                balls={stream.balls}
                cycle={activeCycle}
                summaries={stream.summaries}
              />
            ) : (
              <ScorecardPanel scorecard={stream.scorecard} summaries={stream.summaries} />
            )}
          </div>

          {/* Right Column: Predict / Chat / Ask */}
          <aside className="col-span-4 sticky top-20 space-y-3">
            <div
              role="tablist"
              aria-label="Interactive panels"
              className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-stadium-surface border border-stadium-border"
            >
              {(
                [
                  { id: 'predict', label: 'Predict', icon: Trophy },
                  { id: 'chat', label: 'Chat', icon: MessageSquare },
                  { id: 'ask', label: 'Ask AI', icon: Sparkles },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={rightTab === id}
                  type="button"
                  onClick={() => setRightTab(id)}
                  className={`min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                    rightTab === id
                      ? 'bg-[#C6F432] text-[#0B1020]'
                      : 'text-stadium-muted hover:text-stadium-text'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {rightTab === 'predict' && (
              <PredictPanel
                match={stream.match}
                scorecard={stream.scorecard}
                leaderboard={stream.leaderboard}
              />
            )}
            {rightTab === 'chat' && (
              <ChatPanel
                matchId={stream.match.id}
                messages={stream.chatMessages}
                onMessageSent={stream.appendLocalChat}
              />
            )}
            {rightTab === 'ask' && <AskPanel matchId={stream.match.id} />}
          </aside>
        </div>

        {/* Mobile / Tablet Layout (360px first) */}
        <div className="lg:hidden space-y-4">
          <StickyScoreboard
            match={stream.match}
            scorecard={stream.scorecard}
            lastEventFlash={stream.lastEventFlash}
          />

          {mobileTab === 'live' && (
            <LiveFeedPanel
              balls={stream.balls}
              cycle={activeCycle}
              summaries={stream.summaries}
            />
          )}
          {mobileTab === 'scorecard' && (
            <ScorecardPanel scorecard={stream.scorecard} summaries={stream.summaries} />
          )}
          {mobileTab === 'predict' && (
            <PredictPanel
              match={stream.match}
              scorecard={stream.scorecard}
              leaderboard={stream.leaderboard}
            />
          )}
          {mobileTab === 'chat' && (
            <ChatPanel
              matchId={stream.match.id}
              messages={stream.chatMessages}
              onMessageSent={stream.appendLocalChat}
            />
          )}
          {mobileTab === 'ask' && <AskPanel matchId={stream.match.id} />}
        </div>
      </main>

      {/* Mobile Bottom Tab Navigation (44px+ touch targets) */}
      <nav
        aria-label="Match sections"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-stadium-border bg-stadium-surface/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5">
          {(
            [
              { id: 'live', label: 'Live', icon: Activity },
              { id: 'scorecard', label: 'Card', icon: ClipboardList },
              { id: 'predict', label: 'Predict', icon: Trophy },
              { id: 'chat', label: 'Chat', icon: MessageSquare },
              { id: 'ask', label: 'Ask', icon: Sparkles },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = mobileTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMobileTab(id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition ${
                  active ? 'text-[#C6F432]' : 'text-stadium-muted'
                }`}
              >
                <Icon className="h-5 w-5" />
                {label}
              </button>
            );
          })}
        </div>
      </nav>

      <AuthSheet />
    </div>
  );
}
