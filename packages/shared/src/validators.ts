import type { BallEvent, InningsScorecard } from './types.js';

export interface ValidationResult {
  valid: boolean;
  reason?: string;
}

const NUMBER_REGEX = /\d+(?:\.\d+)?/g;

/**
 * Extracts all numeric tokens from a string, normalized as plain strings.
 * E.g. "6 runs in over 4.2, strike rate 150.0" -> ["6", "4.2", "150.0", "150"]
 */
export function extractNumbers(text: string): string[] {
  const matches = text.match(NUMBER_REGEX);
  if (!matches) return [];
  return matches.map((m) => {
    const n = Number(m);
    return Number.isFinite(n) ? String(n) : m;
  });
}

function buildAllowedNumberSet(values: Array<number | string>): Set<string> {
  const set = new Set<string>();
  for (const v of values) {
    const s = String(v).trim();
    if (!s) continue;
    set.add(s);
    const n = Number(s);
    if (Number.isFinite(n)) {
      set.add(String(n));
      if (Number.isInteger(n)) {
        set.add(String(n));
      } else {
        set.add(n.toFixed(1));
        set.add(n.toFixed(2));
      }
    }
    // If an over string like "14.3", also allow "14" and "3" and "15" (1-indexed over)
    if (/^\d+\.\d+$/.test(s)) {
      const [a, b] = s.split('.');
      set.add(String(Number(a)));
      set.add(String(Number(b)));
    }
  }
  return set;
}

/**
 * Verifies every number and every known roster name mentioned in `text`
 * is present in the allowed facts for that response.
 * Any unlisted number or unlisted roster player rejects the LLM output.
 */
export function validateLlmFactuality(
  text: string,
  allowedNumbers: Array<number | string>,
  allowedNames: string[],
  allKnownRosterNames: string[] = []
): ValidationResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Empty output' };
  }

  // 1. Verify every numeric token exists in allowedNumbers
  const allowedNumSet = buildAllowedNumberSet(allowedNumbers);
  const foundNumbers = extractNumbers(trimmed);
  for (const num of foundNumbers) {
    if (!allowedNumSet.has(num)) {
      return {
        valid: false,
        reason: `Unverified number "${num}" not present in structured input`,
      };
    }
  }

  // 2. Verify no known player from outside the allowed list is mentioned
  const lowerText = trimmed.toLowerCase();
  const allowedNameParts = new Set<string>();
  for (const fullName of allowedNames) {
    const norm = fullName.trim().toLowerCase();
    if (!norm) continue;
    allowedNameParts.add(norm);
    for (const part of norm.split(/\s+/)) {
      if (part.length >= 3) allowedNameParts.add(part);
    }
  }

  for (const rosterName of allKnownRosterNames) {
    const normFull = rosterName.trim().toLowerCase();
    if (!normFull || allowedNameParts.has(normFull)) continue;

    // Check full name match
    const fullRegex = new RegExp(`\\b${escapeRegex(normFull)}\\b`, 'i');
    if (fullRegex.test(lowerText)) {
      return {
        valid: false,
        reason: `Unverified player "${rosterName}" not present in structured input`,
      };
    }

    // Check unique surname / last token (length >= 4) if it isn't shared with an allowed player
    const parts = normFull.split(/\s+/);
    const lastName = parts[parts.length - 1];
    if (lastName && lastName.length >= 4 && !allowedNameParts.has(lastName)) {
      const lastRegex = new RegExp(`\\b${escapeRegex(lastName)}\\b`, 'i');
      if (lastRegex.test(lowerText)) {
        return {
          valid: false,
          reason: `Unverified player "${rosterName}" not present in structured input`,
        };
      }
    }
  }

  return { valid: true };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildAllowedNumbersForBall(ball: BallEvent): Array<number | string> {
  return [
    ball.over,
    ball.over + 1,
    ball.ballInOver,
    ball.innings,
    ball.batRuns,
    ball.extraRuns,
    ball.totalRuns,
    `${ball.over}.${ball.ballInOver}`,
  ];
}

export function buildAllowedNamesForBall(ball: BallEvent): string[] {
  const names = [ball.strikerName, ball.nonStrikerName, ball.bowlerName];
  if (ball.playerOutName) names.push(ball.playerOutName);
  return names;
}

export function validateBallCommentary(
  commentary: string,
  ball: BallEvent,
  allRosterNames: string[] = []
): ValidationResult {
  if (commentary.length > 220) {
    return { valid: false, reason: 'Commentary exceeds maximum length' };
  }
  return validateLlmFactuality(
    commentary,
    buildAllowedNumbersForBall(ball),
    buildAllowedNamesForBall(ball),
    allRosterNames
  );
}

/**
 * Deterministic fallback commentary generated purely from the ball's structured fields.
 */
export function buildCommentaryTemplate(ball: BallEvent): string {
  const overLabel = `${ball.over}.${ball.ballInOver}`;

  if (ball.wicketType !== 'none') {
    const outName = ball.playerOutName ?? ball.strikerName;
    switch (ball.wicketType) {
      case 'bowled':
        return `${overLabel}: WICKET! ${ball.bowlerName} cleans up ${outName}, timber!`;
      case 'caught':
        return `${overLabel}: WICKET! ${outName} skies it off ${ball.bowlerName} and is caught!`;
      case 'lbw':
        return `${overLabel}: WICKET! ${ball.bowlerName} traps ${outName} right in front, LBW!`;
      case 'stumped':
        return `${overLabel}: WICKET! ${outName} steps out to ${ball.bowlerName} and is stumped!`;
      case 'runout':
        return `${overLabel}: WICKET! Mix-up in the middle and ${outName} is run out!`;
    }
  }

  if (ball.extraType === 'wide') {
    return ball.extraRuns > 1
      ? `${overLabel}: Wide down the leg side from ${ball.bowlerName}, ${ball.extraRuns} extras.`
      : `${overLabel}: Wide ball from ${ball.bowlerName}, 1 extra run added.`;
  }

  if (ball.extraType === 'noball') {
    if (ball.batRuns === 6) {
      return `${overLabel}: NO BALL AND SIX! ${ball.strikerName} sends ${ball.bowlerName} flying for ${ball.totalRuns}!`;
    }
    if (ball.batRuns === 4) {
      return `${overLabel}: NO BALL AND FOUR! ${ball.strikerName} punishes ${ball.bowlerName} for ${ball.totalRuns}!`;
    }
    return `${overLabel}: No ball from ${ball.bowlerName}! ${ball.totalRuns} total run${ball.totalRuns === 1 ? '' : 's'} added.`;
  }

  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    const label = ball.extraType === 'bye' ? 'bye' : 'leg bye';
    return `${overLabel}: ${ball.extraRuns} ${label}${ball.extraRuns === 1 ? '' : 's'} off ${ball.bowlerName} to ${ball.strikerName}.`;
  }

  if (ball.batRuns === 6) {
    return `${overLabel}: SIX! ${ball.strikerName} launches ${ball.bowlerName} deep into the stands!`;
  }
  if (ball.batRuns === 4) {
    return `${overLabel}: FOUR! ${ball.strikerName} crunches ${ball.bowlerName} to the boundary!`;
  }
  if (ball.batRuns === 0) {
    return `${overLabel}: Dot ball. Tight line from ${ball.bowlerName}, ${ball.strikerName} defends.`;
  }
  if (ball.batRuns === 1) {
    return `${overLabel}: ${ball.strikerName} works ${ball.bowlerName} into the gap for 1 run.`;
  }
  if (ball.batRuns === 2) {
    return `${overLabel}: Good running! ${ball.strikerName} picks up 2 runs off ${ball.bowlerName}.`;
  }
  return `${overLabel}: ${ball.strikerName} collects ${ball.batRuns} runs off ${ball.bowlerName}.`;
}

export interface InningsSummaryFacts {
  battingTeam: string;
  bowlingTeam: string;
  innings: number;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  fours: number;
  sixes: number;
  extras: number;
  topBatter: { name: string; runs: number; balls: number } | null;
  bestBowler: { name: string; wickets: number; runs: number; overs: string } | null;
}

export function extractInningsSummaryFacts(scorecard: InningsScorecard): InningsSummaryFacts {
  const topBatter =
    [...scorecard.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] ?? null;
  const bestBowler =
    [...scorecard.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] ?? null;

  return {
    battingTeam: scorecard.battingTeam,
    bowlingTeam: scorecard.bowlingTeam,
    innings: scorecard.innings,
    runs: scorecard.runs,
    wickets: scorecard.wickets,
    overs: scorecard.overs,
    runRate: scorecard.runRate,
    fours: scorecard.fours,
    sixes: scorecard.sixes,
    extras: scorecard.extras.total,
    topBatter: topBatter
      ? { name: topBatter.name, runs: topBatter.runs, balls: topBatter.balls }
      : null,
    bestBowler: bestBowler
      ? {
          name: bestBowler.name,
          wickets: bestBowler.wickets,
          runs: bestBowler.runs,
          overs: bestBowler.overs,
        }
      : null,
  };
}

export function buildInningsSummaryAllowedNumbers(facts: InningsSummaryFacts): Array<number | string> {
  const nums: Array<number | string> = [
    facts.innings,
    facts.runs,
    facts.wickets,
    facts.overs,
    facts.runRate,
    facts.fours,
    facts.sixes,
    facts.extras,
    facts.runs + 1, // target for chase
  ];
  if (facts.topBatter) {
    nums.push(facts.topBatter.runs, facts.topBatter.balls);
  }
  if (facts.bestBowler) {
    nums.push(facts.bestBowler.wickets, facts.bestBowler.runs, facts.bestBowler.overs);
  }
  return nums;
}

export function buildInningsSummaryAllowedNames(facts: InningsSummaryFacts): string[] {
  const names = [facts.battingTeam, facts.bowlingTeam];
  if (facts.topBatter) names.push(facts.topBatter.name);
  if (facts.bestBowler) names.push(facts.bestBowler.name);
  return names;
}

export function buildInningsSummaryTemplate(facts: InningsSummaryFacts): {
  summary: string;
  highlights: string[];
} {
  const summary =
    facts.innings === 1
      ? `${facts.battingTeam} posted ${facts.runs}/${facts.wickets} in ${facts.overs} overs at a run rate of ${facts.runRate}, setting a target of ${facts.runs + 1}.`
      : `${facts.battingTeam} finished on ${facts.runs}/${facts.wickets} in ${facts.overs} overs at a run rate of ${facts.runRate}.`;

  const highlights: string[] = [];
  if (facts.topBatter) {
    highlights.push(
      `Top scorer: ${facts.topBatter.name} made ${facts.topBatter.runs} off ${facts.topBatter.balls} balls.`
    );
  }
  if (facts.bestBowler) {
    highlights.push(
      `Best bowler: ${facts.bestBowler.name} took ${facts.bestBowler.wickets} for ${facts.bestBowler.runs} in ${facts.bestBowler.overs} overs.`
    );
  }
  highlights.push(
    `Boundaries: ${facts.fours} fours and ${facts.sixes} sixes, with ${facts.extras} extras.`
  );

  return { summary, highlights: highlights.slice(0, 3) };
}
