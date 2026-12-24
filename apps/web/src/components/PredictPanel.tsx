'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Lock, Trophy, Loader2 } from 'lucide-react';
import type {
  LeaderboardEntry,
  MatchDTO,
  MatchScorecard,
  PredictionBucket,
  PredictionDTO,
} from '@krikbuzz/shared';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/useAuth';

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5', hint: 'Tight over' },
  { value: '6-10', label: '6–10', hint: 'Steady over' },
  { value: '11+', label: '11+', hint: 'Big over' },
];

export function PredictPanel({
  match,
  scorecard,
  leaderboard,
}: {
  match: MatchDTO;
  scorecard: MatchScorecard | null;
  leaderboard: LeaderboardEntry[];
}) {
  const { user, token, openAuthSheet } = useAuth();
  const [myPredictions, setMyPredictions] = useState<PredictionDTO[]>([]);
  const [submitting, setSubmitting] = useState<PredictionBucket | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const inn =
    scorecard?.innings.find((i) => i.innings === scorecard.currentInnings) ??
    scorecard?.innings[0] ??
    null;

  // Next predictable over (0-indexed). If Innings 1 just ended, open Over 1 of Innings 2.
  const innings1Ended = Boolean(inn && inn.innings === 1 && inn.isComplete);
  const inningsNum = innings1Ended ? 2 : (inn?.innings ?? match.currentInnings);
  const currentOverLegalBalls = innings1Ended ? 0 : (inn?.legalBalls ?? 0) % 6;
  const currentOverIndex = innings1Ended ? -1 : (inn?.currentOver?.over ?? -1);
  const nextOver = innings1Ended ? 0 : (inn && inn.oversList.length > 0 ? currentOverIndex + 1 : 0);
  const ballsLeftBeforeLock =
    currentOverIndex < 0 ? 1 : Math.max(1, 6 - currentOverLegalBalls);
  const canPredict = nextOver < match.oversLimit && (innings1Ended || !inn?.isComplete);

  useEffect(() => {
    if (!token) {
      setMyPredictions([]);
      return;
    }
    api
      .getMyPredictions(match.id, token)
      .then((res) => setMyPredictions(res.predictions))
      .catch(() => {});
  }, [match.id, match.currentCycle, token, leaderboard]);

  const existingForNext = myPredictions.find(
    (p) => p.cycle === match.currentCycle && p.innings === inningsNum && p.over === nextOver
  );

  const myLeaderboardEntry = user
    ? leaderboard.find((e) => e.userId === user.id) ?? null
    : null;

  const handlePredict = async (bucket: PredictionBucket) => {
    if (!token || !user) {
      openAuthSheet('Sign in to predict the next over and climb the leaderboard.');
      return;
    }
    setSubmitting(bucket);
    setFeedback(null);
    try {
      const res = await api.submitPrediction(
        match.id,
        { innings: inningsNum, over: nextOver, bucket },
        token
      );
      setMyPredictions((prev) => [res.prediction, ...prev]);
      setFeedback({
        type: 'ok',
        text: `Locked in ${bucket} runs for Over ${nextOver + 1}! Exact = 10 pts, adjacent = 3 pts.`,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setFeedback({ type: 'err', text: err.message });
      } else {
        setFeedback({ type: 'err', text: 'Could not submit prediction. Try again.' });
      }
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Your rank strip */}
      <div className="rounded-2xl bg-stadium-surface border border-stadium-border p-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-stadium-muted font-semibold">
            Your Standing
          </div>
          <div className="font-display text-2xl font-bold tabular-nums">
            {myLeaderboardEntry ? `${myLeaderboardEntry.points} pts` : user ? '0 pts' : 'Guest'}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider text-stadium-muted font-semibold">
            Rank
          </div>
          <div className="font-display text-2xl font-bold text-[#C6F432] tabular-nums">
            {myLeaderboardEntry ? `#${myLeaderboardEntry.rank}` : '—'}
          </div>
        </div>
      </div>

      {/* Prediction Card */}
      <div className="rounded-2xl bg-stadium-surface border border-stadium-border p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-bold tracking-wide uppercase">
              Predict Over {nextOver + 1}
            </h3>
            <p className="text-[11px] text-stadium-muted">
              Total runs including extras · Innings {inningsNum}
            </p>
          </div>
          {canPredict ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 border border-amber-400/40 px-2.5 py-1 text-[11px] font-semibold text-amber-300 tabular-nums shrink-0">
              <Lock className="h-3 w-3" />
              {ballsLeftBeforeLock} ball{ballsLeftBeforeLock === 1 ? '' : 's'} left
            </span>
          ) : (
            <span className="rounded-full bg-stadium-surface2 px-2.5 py-1 text-[11px] font-semibold text-stadium-muted">
              Locked
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {BUCKETS.map((b) => {
            const isSelected = existingForNext?.bucket === b.value;
            const disabled = !canPredict || Boolean(existingForNext) || submitting !== null;

            return (
              <button
                key={b.value}
                type="button"
                disabled={disabled}
                onClick={() => void handlePredict(b.value)}
                className={`min-h-[68px] rounded-xl border p-2.5 flex flex-col items-center justify-center transition ${
                  isSelected
                    ? 'bg-[#C6F432] text-[#0B1020] border-[#C6F432] font-bold shadow-lg shadow-[#C6F432]/20'
                    : 'bg-stadium-bg border-stadium-border text-stadium-text hover:border-[#C6F432]/60 disabled:opacity-50'
                }`}
              >
                {submitting === b.value ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <>
                    <span className="font-display text-2xl font-bold leading-none tabular-nums">
                      {b.label}
                    </span>
                    <span
                      className={`text-[10px] mt-1 ${
                        isSelected ? 'text-[#0B1020]/80' : 'text-stadium-muted'
                      }`}
                    >
                      {b.hint}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>

        {existingForNext && (
          <div className="flex items-center gap-2 rounded-xl bg-[#C6F432]/12 border border-[#C6F432]/30 px-3 py-2 text-xs text-[#C6F432]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              You picked <strong>{existingForNext.bucket}</strong> for Over {nextOver + 1}. Waiting
              for over completion…
            </span>
          </div>
        )}

        {feedback && (
          <p
            role={feedback.type === 'err' ? 'alert' : 'status'}
            className={`rounded-xl px-3 py-2 text-xs border ${
              feedback.type === 'err'
                ? 'bg-[#FF4D5E]/15 border-[#FF4D5E]/40 text-[#FF4D5E]'
                : 'bg-[#C6F432]/15 border-[#C6F432]/40 text-[#C6F432]'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      {/* Recent prediction results */}
      {myPredictions.length > 0 && (
        <div className="rounded-2xl bg-stadium-surface border border-stadium-border p-4">
          <h4 className="font-display text-sm font-bold uppercase tracking-wide text-stadium-muted mb-2">
            Your Recent Picks
          </h4>
          <div className="space-y-2">
            {myPredictions.slice(0, 5).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between text-xs rounded-xl bg-stadium-bg border border-stadium-border px-3 py-2 tabular-nums"
              >
                <span>
                  Inn {p.innings} · Over {p.over + 1} · <strong>{p.bucket}</strong>
                </span>
                {p.scored ? (
                  <span
                    className={`font-bold ${
                      p.points === 10
                        ? 'text-[#C6F432]'
                        : p.points === 3
                          ? 'text-[#3B9EFF]'
                          : 'text-stadium-muted'
                    }`}
                  >
                    {p.actualRuns} runs · +{p.points} pts
                  </span>
                ) : (
                  <span className="text-amber-300 font-semibold">Pending</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Leaderboard */}
      <div className="rounded-2xl bg-stadium-surface border border-stadium-border overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-2.5 bg-stadium-surface2/60 border-b border-stadium-border">
          <Trophy className="h-4 w-4 text-[#C6F432]" />
          <h4 className="font-display text-base font-bold uppercase tracking-wide">
            Live Leaderboard
          </h4>
        </div>

        {leaderboard.length === 0 ? (
          <p className="p-4 text-xs text-stadium-muted text-center">
            No scored predictions yet this cycle. Predict the next over to top the board!
          </p>
        ) : (
          <div className="divide-y divide-stadium-border">
            {leaderboard.slice(0, 10).map((entry) => {
              const isMe = user?.id === entry.userId;
              return (
                <div
                  key={entry.userId}
                  className={`flex items-center justify-between px-4 py-2.5 text-xs ${
                    isMe ? 'bg-[#C6F432]/10' : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-display text-base font-bold text-stadium-muted w-6 tabular-nums">
                      #{entry.rank}
                    </span>
                    <span className="font-semibold text-stadium-text truncate">
                      {entry.name} {isMe && <span className="text-[#C6F432]">(You)</span>}
                    </span>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <span className="font-bold text-[#C6F432]">{entry.points}</span>
                    <span className="text-stadium-muted ml-1">pts</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
