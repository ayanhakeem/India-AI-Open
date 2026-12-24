'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { MatchDTO, MatchScorecard } from '@krikbuzz/shared';
import { BallChip } from './BallChip';

export function StickyScoreboard({
  match,
  scorecard,
  lastEventFlash,
}: {
  match: MatchDTO;
  scorecard: MatchScorecard | null;
  lastEventFlash: 'four' | 'six' | 'wicket' | null;
}) {
  const prefersReduced = useReducedMotion();
  const inn =
    scorecard?.innings.find((i) => i.innings === scorecard.currentInnings) ??
    scorecard?.innings[0] ??
    null;

  const striker = inn?.batters.find((b) => b.playerId === inn.strikerId) ?? null;
  const nonStriker = inn?.batters.find((b) => b.playerId === inn.nonStrikerId) ?? null;
  const bowler = inn?.bowlers.find((b) => b.playerId === inn.currentBowlerId) ?? null;
  const thisOverBalls = inn?.currentOver?.balls ?? [];

  const liveAnnouncement = inn
    ? `${inn.battingTeam} ${inn.runs} for ${inn.wickets} in ${inn.overs} overs. Run rate ${inn.runRate}.`
    : `${match.title} waiting for first ball.`;

  const borderGlow =
    lastEventFlash === 'wicket'
      ? 'border-[#FF4D5E] shadow-lg shadow-[#FF4D5E]/25'
      : lastEventFlash === 'six'
        ? 'border-[#A855F7] shadow-lg shadow-[#A855F7]/25'
        : lastEventFlash === 'four'
          ? 'border-[#3B9EFF] shadow-lg shadow-[#3B9EFF]/25'
          : 'border-stadium-border';

  return (
    <section
      aria-label="Live scoreboard"
      className={`relative overflow-hidden rounded-2xl bg-stadium-surface border transition-colors duration-300 ${borderGlow}`}
    >
      {/* Screen-reader polite score announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Subtle flash overlay for wicket / 4 / 6 */}
      {lastEventFlash && !prefersReduced && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 animate-wicketFlash ${
            lastEventFlash === 'wicket'
              ? 'bg-[#FF4D5E]/25'
              : lastEventFlash === 'six'
                ? 'bg-[#A855F7]/20'
                : 'bg-[#3B9EFF]/20'
          }`}
        />
      )}

      <div className="relative p-4">
        {/* Teams & event badge */}
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-display text-lg font-bold tracking-wide uppercase truncate">
              {inn?.battingTeam ?? match.teamA}
            </span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-stadium-surface2 text-stadium-muted shrink-0">
              INN {inn?.innings ?? 1}
            </span>
          </div>

          {lastEventFlash && (
            <motion.span
              initial={prefersReduced ? false : { scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider shrink-0 ${
                lastEventFlash === 'wicket'
                  ? 'bg-[#FF4D5E] text-white'
                  : lastEventFlash === 'six'
                    ? 'bg-[#A855F7] text-white'
                    : 'bg-[#3B9EFF] text-white'
              }`}
            >
              {lastEventFlash === 'wicket' ? 'WICKET!' : lastEventFlash === 'six' ? 'SIX!' : 'FOUR!'}
            </motion.span>
          )}
        </div>

        {/* Giant condensed score line with rolling digit animation */}
        <div className="flex items-baseline justify-between gap-3">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <div className="flex items-baseline font-display text-5xl sm:text-6xl font-bold leading-none tabular-nums tracking-tight">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={inn?.runs ?? 0}
                  initial={prefersReduced ? false : { y: -12, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={prefersReduced ? undefined : { y: 12, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  {inn?.runs ?? 0}
                </motion.span>
              </AnimatePresence>
              <span className="text-stadium-muted mx-0.5">/</span>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={inn?.wickets ?? 0}
                  initial={prefersReduced ? false : { y: -10, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={prefersReduced ? undefined : { y: 10, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className={lastEventFlash === 'wicket' ? 'text-[#FF4D5E]' : ''}
                >
                  {inn?.wickets ?? 0}
                </motion.span>
              </AnimatePresence>
            </div>
            <span className="font-display text-2xl text-stadium-muted tabular-nums">
              ({inn?.overs ?? '0.0'})
            </span>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[11px] uppercase tracking-wider text-stadium-muted">CRR</div>
            <div className="font-display text-xl font-bold tabular-nums text-[#C6F432]">
              {(inn?.runRate ?? 0).toFixed(2)}
            </div>
          </div>
        </div>

        {/* Chase strip (Target & Required Rate) */}
        {scorecard?.target !== null && scorecard?.currentInnings === 2 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs rounded-xl bg-stadium-bg/70 border border-stadium-border px-3 py-1.5 tabular-nums">
            <span className="font-semibold text-stadium-text">
              Target <span className="text-[#C6F432]">{scorecard.target}</span>
            </span>
            <span className="text-stadium-muted">•</span>
            <span className="text-stadium-text">
              Need <strong>{scorecard.requiredRuns}</strong> in{' '}
              <strong>{scorecard.ballsRemaining}</strong> balls
            </span>
            <span className="text-stadium-muted">•</span>
            <span className="text-stadium-muted">
              RRR <strong className="text-stadium-text">{scorecard.requiredRunRate?.toFixed(2)}</strong>
            </span>
          </div>
        )}

        {scorecard?.resultText && (
          <div className="mt-2 rounded-xl bg-[#C6F432]/15 border border-[#C6F432]/40 px-3 py-1.5 text-xs font-bold text-[#C6F432]">
            {scorecard.resultText}
          </div>
        )}

        {/* Crease batters & current bowler */}
        <div className="mt-3 pt-3 border-t border-stadium-border grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div className="space-y-1">
            {striker && (
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-stadium-text truncate">
                  {striker.name}
                  <span className="text-[#C6F432] ml-1" aria-label="on strike">*</span>
                </span>
                <span className="tabular-nums text-stadium-text font-semibold shrink-0">
                  {striker.runs} <span className="text-stadium-muted font-normal">({striker.balls})</span>
                </span>
              </div>
            )}
            {nonStriker && (
              <div className="flex items-center justify-between gap-2 text-stadium-muted">
                <span className="truncate">{nonStriker.name}</span>
                <span className="tabular-nums shrink-0">
                  {nonStriker.runs} ({nonStriker.balls})
                </span>
              </div>
            )}
          </div>

          {bowler && (
            <div className="flex items-center justify-between sm:justify-end gap-3 text-stadium-muted sm:border-l sm:border-stadium-border sm:pl-3">
              <div className="min-w-0 sm:text-right">
                <div className="text-[10px] uppercase tracking-wider">Bowling</div>
                <div className="font-semibold text-stadium-text truncate">{bowler.name}</div>
              </div>
              <div className="tabular-nums font-semibold text-stadium-text shrink-0 sm:text-right">
                {bowler.wickets}/{bowler.runs}
                <div className="text-[11px] text-stadium-muted font-normal">({bowler.overs})</div>
              </div>
            </div>
          )}
        </div>

        {/* This Over ball chips */}
        <div className="mt-3 pt-3 border-t border-stadium-border flex items-center gap-2 overflow-x-auto">
          <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-semibold shrink-0">
            This Over
          </span>
          <div className="flex items-center gap-1.5">
            {thisOverBalls.length === 0 ? (
              <span className="text-xs text-stadium-muted">Waiting for delivery…</span>
            ) : (
              thisOverBalls.map((b) => <BallChip key={b.seq} ball={b} size="sm" />)
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
