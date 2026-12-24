'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { InningsSummaryDTO, MatchScorecard } from '@krikbuzz/shared';

export function ScorecardPanel({
  scorecard,
  summaries,
}: {
  scorecard: MatchScorecard | null;
  summaries: InningsSummaryDTO[];
}) {
  const [selectedInnings, setSelectedInnings] = useState<number | null>(null);

  if (!scorecard || scorecard.innings.length === 0) {
    return (
      <div className="rounded-2xl bg-stadium-surface border border-stadium-border p-8 text-center">
        <p className="font-display text-lg font-semibold">No scorecard yet</p>
        <p className="text-xs text-stadium-muted mt-1">Stats appear once the first ball is bowled.</p>
      </div>
    );
  }

  const activeNum = selectedInnings ?? scorecard.currentInnings;
  const inn =
    scorecard.innings.find((i) => i.innings === activeNum) ?? scorecard.innings[0];
  const innSummary = summaries.find((s) => s.innings === inn.innings);

  return (
    <div className="space-y-4">
      {scorecard.innings.length > 1 && (
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-stadium-surface border border-stadium-border">
          {scorecard.innings.map((i) => (
            <button
              key={i.innings}
              type="button"
              onClick={() => setSelectedInnings(i.innings)}
              className={`min-h-[44px] rounded-lg px-3 text-xs font-semibold transition ${
                inn.innings === i.innings
                  ? 'bg-[#C6F432] text-[#0B1020]'
                  : 'text-stadium-muted hover:text-stadium-text'
              }`}
            >
              Inn {i.innings}: {i.runs}/{i.wickets} ({i.overs})
            </button>
          ))}
        </div>
      )}

      {innSummary && (
        <div className="rounded-2xl bg-stadium-surface border border-[#C6F432]/30 p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#C6F432] mb-1">
            <Sparkles className="h-3.5 w-3.5" />
            AI Innings Summary
          </div>
          <p className="text-xs text-stadium-text leading-relaxed">{innSummary.summary}</p>
          <ul className="mt-2 space-y-1 text-xs text-stadium-muted list-disc list-inside">
            {innSummary.highlights.map((h, i) => (
              <li key={i}>{h}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Batting Table */}
      <div className="rounded-2xl bg-stadium-surface border border-stadium-border overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 bg-stadium-surface2/60 border-b border-stadium-border">
          <h3 className="font-display text-base font-bold uppercase tracking-wide">
            {inn.battingTeam} Batting
          </h3>
          <span className="text-xs font-bold tabular-nums">
            {inn.runs}/{inn.wickets} ({inn.overs})
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stadium-border text-[10px] uppercase tracking-wider text-stadium-muted">
                <th className="text-left py-2 px-4 font-semibold">Batter</th>
                <th className="text-right py-2 px-2 font-semibold">R</th>
                <th className="text-right py-2 px-2 font-semibold">B</th>
                <th className="text-right py-2 px-2 font-semibold">4s</th>
                <th className="text-right py-2 px-2 font-semibold">6s</th>
                <th className="text-right py-2 px-3 font-semibold">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stadium-border">
              {inn.batters.map((b) => (
                <tr key={b.playerId}>
                  <td className="py-2.5 px-4">
                    <div className="font-semibold text-stadium-text">
                      {b.name}
                      {!b.isOut && <span className="text-[#C6F432] ml-1">*</span>}
                    </div>
                    <div className="text-[11px] text-stadium-muted">{b.dismissal}</div>
                  </td>
                  <td className="text-right py-2.5 px-2 font-bold tabular-nums">{b.runs}</td>
                  <td className="text-right py-2.5 px-2 text-stadium-muted tabular-nums">{b.balls}</td>
                  <td className="text-right py-2.5 px-2 text-[#3B9EFF] tabular-nums">{b.fours}</td>
                  <td className="text-right py-2.5 px-2 text-[#A855F7] tabular-nums">{b.sixes}</td>
                  <td className="text-right py-2.5 px-3 text-stadium-muted tabular-nums">
                    {b.strikeRate.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-2.5 border-t border-stadium-border flex flex-wrap items-center justify-between gap-2 text-xs text-stadium-muted">
          <span>
            Extras: <strong className="text-stadium-text">{inn.extras.total}</strong> (wd{' '}
            {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes})
          </span>
          <span className="tabular-nums">
            Total <strong className="text-stadium-text">{inn.runs}/{inn.wickets}</strong>
          </span>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="rounded-2xl bg-stadium-surface border border-stadium-border overflow-hidden">
        <div className="px-4 py-2.5 bg-stadium-surface2/60 border-b border-stadium-border">
          <h3 className="font-display text-base font-bold uppercase tracking-wide">
            {inn.bowlingTeam} Bowling
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stadium-border text-[10px] uppercase tracking-wider text-stadium-muted">
                <th className="text-left py-2 px-4 font-semibold">Bowler</th>
                <th className="text-right py-2 px-2 font-semibold">O</th>
                <th className="text-right py-2 px-2 font-semibold">M</th>
                <th className="text-right py-2 px-2 font-semibold">R</th>
                <th className="text-right py-2 px-2 font-semibold">W</th>
                <th className="text-right py-2 px-3 font-semibold">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stadium-border">
              {inn.bowlers.map((b) => (
                <tr key={b.playerId}>
                  <td className="py-2.5 px-4 font-semibold text-stadium-text">{b.name}</td>
                  <td className="text-right py-2.5 px-2 tabular-nums">{b.overs}</td>
                  <td className="text-right py-2.5 px-2 text-stadium-muted tabular-nums">{b.maidens}</td>
                  <td className="text-right py-2.5 px-2 tabular-nums">{b.runs}</td>
                  <td className="text-right py-2.5 px-2 font-bold text-[#FF4D5E] tabular-nums">
                    {b.wickets}
                  </td>
                  <td className="text-right py-2.5 px-3 text-stadium-muted tabular-nums">
                    {b.economy.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fall of Wickets */}
      {inn.fallOfWickets.length > 0 && (
        <div className="rounded-2xl bg-stadium-surface border border-stadium-border p-4">
          <h3 className="font-display text-sm font-bold uppercase tracking-wide text-stadium-muted mb-2">
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-2">
            {inn.fallOfWickets.map((fow) => (
              <span
                key={fow.wicketNumber}
                className="rounded-lg bg-stadium-bg border border-stadium-border px-2.5 py-1 text-[11px] tabular-nums"
              >
                <strong className="text-[#FF4D5E]">
                  {fow.runs}-{fow.wicketNumber}
                </strong>{' '}
                {fow.playerOutName} ({fow.over})
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
