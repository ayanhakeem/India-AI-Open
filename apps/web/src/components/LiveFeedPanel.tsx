'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUp, Sparkles } from 'lucide-react';
import type { BallEvent, InningsSummaryDTO } from '@krikbuzz/shared';
import { BallChip } from './BallChip';

export function LiveFeedPanel({
  balls,
  cycle,
  summaries,
}: {
  balls: BallEvent[];
  cycle: number;
  summaries: InningsSummaryDTO[];
}) {
  const prefersReduced = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrolledDown, setScrolledDown] = useState(false);
  const [unseenCount, setUnseenCount] = useState(0);
  const prevTopSeqRef = useRef(0);

  const cycleBalls = useMemo(
    () =>
      balls
        .filter((b) => b.cycle === cycle)
        .sort((a, b) => b.seq - a.seq),
    [balls, cycle]
  );

  // Group by (innings, over), newest first
  const groups = useMemo(() => {
    const map = new Map<
      string,
      { key: string; innings: number; over: number; runs: number; wickets: number; bowler: string; balls: BallEvent[] }
    >();
    for (const b of cycleBalls) {
      const key = `${b.innings}-${b.over}`;
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          innings: b.innings,
          over: b.over,
          runs: 0,
          wickets: 0,
          bowler: b.bowlerName,
          balls: [],
        };
        map.set(key, g);
      }
      g.runs += b.totalRuns;
      if (b.wicketType !== 'none') g.wickets += 1;
      g.balls.push(b);
    }
    return [...map.values()].sort((a, b) => b.innings - a.innings || b.over - a.over);
  }, [cycleBalls]);

  const newestSeq = cycleBalls[0]?.seq ?? 0;

  useEffect(() => {
    if (newestSeq > prevTopSeqRef.current) {
      const diff = prevTopSeqRef.current === 0 ? 0 : newestSeq - prevTopSeqRef.current;
      prevTopSeqRef.current = newestSeq;
      if (scrolledDown && diff > 0) {
        setUnseenCount((c) => c + diff);
      }
    }
  }, [newestSeq, scrolledDown]);

  useEffect(() => {
    const onScroll = () => {
      const isDown = window.scrollY > 260;
      setScrolledDown(isDown);
      if (!isDown) setUnseenCount(0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const jumpToLatest = () => {
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
    setUnseenCount(0);
  };

  if (cycleBalls.length === 0) {
    return (
      <div className="rounded-2xl bg-stadium-surface border border-stadium-border p-8 text-center">
        <p className="font-display text-xl font-semibold">Match starting shortly</p>
        <p className="text-xs text-stadium-muted mt-1">
          Deliveries will stream here live every 2.5 seconds.
        </p>
      </div>
    );
  }

  return (
    <div ref={scrollRef} className="space-y-4">
      {/* Floating "New balls" button when scrolled down */}
      {scrolledDown && unseenCount > 0 && (
        <div className="sticky top-16 z-30 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={jumpToLatest}
            className="pointer-events-auto min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-[#C6F432] text-[#0B1020] px-4 py-1.5 text-xs font-bold shadow-xl hover:brightness-95 transition"
          >
            <ArrowUp className="h-3.5 w-3.5" />
            {unseenCount} new ball{unseenCount === 1 ? '' : 's'}
          </button>
        </div>
      )}

      {/* AI Innings Summaries */}
      {summaries.length > 0 && (
        <div className="space-y-2">
          {summaries.map((s) => (
            <div
              key={s.id}
              className="rounded-2xl bg-stadium-surface border border-[#C6F432]/30 p-4"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#C6F432] mb-1">
                <Sparkles className="h-3.5 w-3.5" />
                Innings {s.innings} Summary · {s.battingTeam} {s.runs}/{s.wickets} ({s.overs})
              </div>
              <p className="text-xs text-stadium-text leading-relaxed">{s.summary}</p>
              <ul className="mt-2 space-y-1 text-xs text-stadium-muted list-disc list-inside">
                {s.highlights.map((h, idx) => (
                  <li key={idx}>{h}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* Over groups */}
      {groups.map((group) => (
        <div
          key={group.key}
          className="rounded-2xl bg-stadium-surface border border-stadium-border overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-stadium-surface2/60 border-b border-stadium-border">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-base font-bold tracking-wide uppercase">
                Inn {group.innings} · Over {group.over + 1}
              </span>
              <span className="text-xs text-stadium-muted truncate">{group.bowler}</span>
            </div>
            <span className="text-xs font-bold tabular-nums shrink-0 text-stadium-text">
              {group.runs} runs · {group.wickets} wkt{group.wickets === 1 ? '' : 's'}
            </span>
          </div>

          <div className="divide-y divide-stadium-border">
            {group.balls.map((ball) => {
              const isWicket = ball.wicketType !== 'none';
              const isSix = ball.batRuns === 6;
              const isFour = ball.batRuns === 4;

              return (
                <motion.article
                  key={ball.seq}
                  initial={prefersReduced ? false : { opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className={`flex items-start gap-3 px-4 py-3 ${
                    isWicket
                      ? 'bg-[#FF4D5E]/10'
                      : isSix
                        ? 'bg-[#A855F7]/8'
                        : isFour
                          ? 'bg-[#3B9EFF]/8'
                          : ''
                  }`}
                >
                  <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                    <span className="text-[11px] font-bold tabular-nums text-stadium-muted">
                      {ball.over}.{ball.ballInOver}
                    </span>
                    <BallChip ball={ball} size="md" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-xs font-semibold text-stadium-text truncate">
                        {ball.bowlerName} to {ball.strikerName}
                      </p>
                      <span className="text-[10px] text-stadium-muted tabular-nums shrink-0">
                        #{ball.seq}
                      </span>
                    </div>

                    {ball.commentary && ball.commentarySource !== 'pending' ? (
                      <p className="text-xs text-stadium-muted mt-1 leading-relaxed">
                        {ball.commentary}
                      </p>
                    ) : (
                      <div
                        aria-label="Loading commentary"
                        className="mt-1.5 h-3.5 w-4/5 rounded-full shimmer-bar"
                      />
                    )}
                  </div>
                </motion.article>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
