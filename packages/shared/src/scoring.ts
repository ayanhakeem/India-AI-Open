import type {
  BallEvent,
  BatterStats,
  BowlerStats,
  FallOfWicket,
  InningsScorecard,
  MatchScorecard,
  OverSummary,
  PlayerDTO,
  PredictionBucket,
} from './types.js';

export const OVERS_PER_INNINGS = 20;
export const MAX_WICKETS = 10;
export const LEGAL_BALLS_PER_OVER = 6;
export const MAX_LEGAL_BALLS_PER_INNINGS = OVERS_PER_INNINGS * LEGAL_BALLS_PER_OVER;

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / LEGAL_BALLS_PER_OVER);
  const ballsInCurrent = safeBalls % LEGAL_BALLS_PER_OVER;
  return `${completedOvers}.${ballsInCurrent}`;
}

export function computeRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Math.round(((runs * 6) / legalBalls) * 100) / 100;
}

export function computeStrikeRate(runs: number, ballsFaced: number): number {
  if (ballsFaced <= 0) return 0;
  return Math.round(((runs * 100) / ballsFaced) * 100) / 100;
}

export function formatDismissal(ball: BallEvent): string {
  switch (ball.wicketType) {
    case 'bowled':
      return `b ${ball.bowlerName}`;
    case 'caught':
      return `c field b ${ball.bowlerName}`;
    case 'lbw':
      return `lbw b ${ball.bowlerName}`;
    case 'stumped':
      return `st wk b ${ball.bowlerName}`;
    case 'runout':
      return 'run out';
    default:
      return 'not out';
  }
}

export function getPredictionBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

const BUCKET_ORDER: Record<PredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

/**
 * 10 points for exact bucket, 3 points for adjacent bucket, 0 otherwise.
 */
export function scorePrediction(predicted: PredictionBucket, actualRuns: number): number {
  const actualBucket = getPredictionBucket(actualRuns);
  const diff = Math.abs(BUCKET_ORDER[predicted] - BUCKET_ORDER[actualBucket]);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export interface ScorecardOptions {
  matchId: string;
  cycle: number;
  teamA: string;
  teamB: string;
  players?: PlayerDTO[];
  oversLimit?: number;
  firstInningsBattingTeam?: string;
}

function buildInningsScorecard(
  innings: number,
  balls: BallEvent[],
  battingTeam: string,
  bowlingTeam: string,
  playerOrderMap: Map<string, number>,
  oversLimit: number,
  target: number | null
): InningsScorecard {
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();
  const overMap = new Map<number, OverSummary>();
  const overLegalRuns = new Map<number, { bowlerId: string; runs: number; legalBalls: number }>();
  const fallOfWickets: FallOfWicket[] = [];

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  let partnershipRuns = 0;
  let partnershipBalls = 0;
  let partnershipBatterA: string | null = null;
  let partnershipBatterB: string | null = null;
  let nextBatterOrder = 1;

  const ensureBatter = (id: string, name: string): BatterStats => {
    let entry = batterMap.get(id);
    if (!entry) {
      entry = {
        playerId: id,
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: 'not out',
        battingOrder: playerOrderMap.get(id) ?? nextBatterOrder++,
      };
      batterMap.set(id, entry);
    }
    return entry;
  };

  const ensureBowler = (id: string, name: string): BowlerStats => {
    let entry = bowlerMap.get(id);
    if (!entry) {
      entry = {
        playerId: id,
        name,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        wides: 0,
        noBalls: 0,
      };
      bowlerMap.set(id, entry);
    }
    return entry;
  };

  for (const ball of sorted) {
    const striker = ensureBatter(ball.strikerId, ball.strikerName);
    ensureBatter(ball.nonStrikerId, ball.nonStrikerName);
    const bowler = ensureBowler(ball.bowlerId, ball.bowlerName);

    const ballTotalRuns = ball.batRuns + ball.extraRuns;
    runs += ballTotalRuns;

    if (ball.isLegal) {
      legalBalls += 1;
      bowler.legalBalls += 1;
      partnershipBalls += 1;
    }

    // Extras accounting
    if (ball.extraType !== 'none' && ball.extraRuns > 0) {
      extras.total += ball.extraRuns;
      if (ball.extraType === 'wide') {
        extras.wides += ball.extraRuns;
        bowler.wides += 1;
      } else if (ball.extraType === 'noball') {
        extras.noBalls += ball.extraRuns;
        bowler.noBalls += 1;
      } else if (ball.extraType === 'bye') {
        extras.byes += ball.extraRuns;
      } else if (ball.extraType === 'legbye') {
        extras.legByes += ball.extraRuns;
      }
    }

    // Batter runs and balls faced (wides do not count as a ball faced)
    if (ball.extraType !== 'wide') {
      striker.balls += 1;
    }
    striker.runs += ball.batRuns;
    if (ball.batRuns === 4) {
      striker.fours += 1;
      fours += 1;
    } else if (ball.batRuns === 6) {
      striker.sixes += 1;
      sixes += 1;
    }

    // Bowler runs conceded (byes and leg-byes are NOT charged to the bowler)
    const bowlerChargedRuns =
      ball.extraType === 'bye' || ball.extraType === 'legbye'
        ? ball.batRuns
        : ball.batRuns + ball.extraRuns;
    bowler.runs += bowlerChargedRuns;

    // Over summary tracking
    let overEntry = overMap.get(ball.over);
    if (!overEntry) {
      overEntry = {
        over: ball.over,
        label: `Over ${ball.over + 1}`,
        runs: 0,
        wickets: 0,
        bowlerName: ball.bowlerName,
        balls: [],
        isComplete: false,
      };
      overMap.set(ball.over, overEntry);
    }
    overEntry.runs += ballTotalRuns;
    overEntry.balls.push(ball);
    if (ball.isLegal && ball.ballInOver >= LEGAL_BALLS_PER_OVER) {
      overEntry.isComplete = true;
    }

    const maidenTrack = overLegalRuns.get(ball.over) ?? {
      bowlerId: ball.bowlerId,
      runs: 0,
      legalBalls: 0,
    };
    maidenTrack.runs += bowlerChargedRuns;
    if (ball.isLegal) maidenTrack.legalBalls += 1;
    overLegalRuns.set(ball.over, maidenTrack);

    // Partnership tracking
    partnershipRuns += ballTotalRuns;
    partnershipBatterA = ball.strikerName;
    partnershipBatterB = ball.nonStrikerName;

    // Wicket accounting
    if (ball.wicketType !== 'none' && ball.playerOutId) {
      wickets += 1;
      overEntry.wickets += 1;

      const outBatter = batterMap.get(ball.playerOutId);
      const outName = outBatter?.name ?? ball.playerOutName ?? 'Batter';
      if (outBatter) {
        outBatter.isOut = true;
        outBatter.dismissal = formatDismissal(ball);
      }

      if (ball.wicketType !== 'runout') {
        bowler.wickets += 1;
      }

      fallOfWickets.push({
        wicketNumber: wickets,
        runs,
        over: formatOvers(legalBalls),
        playerOutId: ball.playerOutId,
        playerOutName: outName,
        wicketType: ball.wicketType,
        bowlerName: ball.bowlerName,
      });

      // Reset partnership on wicket
      partnershipRuns = 0;
      partnershipBalls = 0;
      partnershipBatterA = null;
      partnershipBatterB = null;
    }
  }

  // Finalize maiden overs
  for (const track of overLegalRuns.values()) {
    if (track.legalBalls === LEGAL_BALLS_PER_OVER && track.runs === 0) {
      const b = bowlerMap.get(track.bowlerId);
      if (b) b.maidens += 1;
    }
  }

  // Finalize derived batter/bowler rates
  const batters = [...batterMap.values()]
    .map((b) => ({
      ...b,
      strikeRate: computeStrikeRate(b.runs, b.balls),
    }))
    .sort((a, b) => a.battingOrder - b.battingOrder);

  const bowlers = [...bowlerMap.values()].map((b) => ({
    ...b,
    overs: formatOvers(b.legalBalls),
    economy: computeRunRate(b.runs, b.legalBalls),
  }));

  const oversList = [...overMap.values()].sort((a, b) => a.over - b.over);
  const currentOver = oversList.length > 0 ? oversList[oversList.length - 1] : null;

  const maxLegalBalls = oversLimit * LEGAL_BALLS_PER_OVER;
  const chaseReached = target !== null && runs >= target;
  const isComplete = wickets >= MAX_WICKETS || legalBalls >= maxLegalBalls || chaseReached;

  // Determine current striker, non-striker, bowler from last ball (accounting for strike rotation)
  let strikerId: string | null = null;
  let nonStrikerId: string | null = null;
  let currentBowlerId: string | null = null;

  if (sorted.length > 0) {
    const lastBall = sorted[sorted.length - 1];
    currentBowlerId = lastBall.bowlerId;

    // For display continuity on current crease
    let nextStriker = lastBall.strikerId;
    let nextNonStriker = lastBall.nonStrikerId;
    const ranRuns =
      lastBall.extraType === 'bye' || lastBall.extraType === 'legbye'
        ? lastBall.extraRuns
        : lastBall.batRuns;
    if (ranRuns % 2 === 1) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    }
    if (lastBall.isLegal && lastBall.ballInOver === LEGAL_BALLS_PER_OVER) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    }

    if (lastBall.wicketType !== 'none' && lastBall.playerOutId) {
      if (nextStriker === lastBall.playerOutId) {
        strikerId = null;
        nonStrikerId = nextNonStriker;
      } else if (nextNonStriker === lastBall.playerOutId) {
        strikerId = nextStriker;
        nonStrikerId = null;
      } else {
        strikerId = nextStriker;
        nonStrikerId = nextNonStriker;
      }
    } else {
      strikerId = nextStriker;
      nonStrikerId = nextNonStriker;
    }
  }

  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: computeRunRate(runs, legalBalls),
    extras,
    batters,
    bowlers,
    fallOfWickets,
    oversList,
    currentOver,
    strikerId,
    nonStrikerId,
    currentBowlerId,
    partnership: {
      runs: partnershipRuns,
      balls: partnershipBalls,
      batterA: partnershipBatterA,
      batterB: partnershipBatterB,
    },
    lastWicket: fallOfWickets.length > 0 ? fallOfWickets[fallOfWickets.length - 1] : null,
    fours,
    sixes,
    isComplete,
  };
}

/**
 * Single pure source of truth for cricket scorecard computation.
 * Used identically by both the API server and the Next.js client.
 */
export function computeScorecard(
  allBalls: BallEvent[],
  options: ScorecardOptions
): MatchScorecard {
  const oversLimit = options.oversLimit ?? OVERS_PER_INNINGS;
  const maxLegalBalls = oversLimit * LEGAL_BALLS_PER_OVER;
  const cycleBalls = allBalls
    .filter((b) => b.cycle === options.cycle)
    .sort((a, b) => a.seq - b.seq);

  const playerOrderMap = new Map<string, number>();
  if (options.players) {
    for (const p of options.players) {
      playerOrderMap.set(p.id, p.battingOrder);
    }
  }

  const firstTeam = options.firstInningsBattingTeam ?? options.teamA;
  const secondTeam = firstTeam === options.teamA ? options.teamB : options.teamA;

  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const innings: InningsScorecard[] = [];
  let target: number | null = null;
  let requiredRuns: number | null = null;
  let ballsRemaining: number | null = null;
  let requiredRunRate: number | null = null;
  let resultText: string | null = null;

  if (inn1Balls.length > 0 || inn2Balls.length === 0) {
    const inn1 = buildInningsScorecard(1, inn1Balls, firstTeam, secondTeam, playerOrderMap, oversLimit, null);
    innings.push(inn1);
    if (inn1.isComplete) {
      target = inn1.runs + 1;
    }
  }

  if (inn2Balls.length > 0) {
    const inn1Runs = innings[0]?.runs ?? 0;
    target = inn1Runs + 1;
    const inn2 = buildInningsScorecard(2, inn2Balls, secondTeam, firstTeam, playerOrderMap, oversLimit, target);
    innings.push(inn2);

    requiredRuns = Math.max(0, target - inn2.runs);
    ballsRemaining = Math.max(0, maxLegalBalls - inn2.legalBalls);
    requiredRunRate = ballsRemaining > 0 ? computeRunRate(requiredRuns, ballsRemaining) : 0;

    if (inn2.runs >= target) {
      const wicketsLeft = MAX_WICKETS - inn2.wickets;
      resultText = `${secondTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (inn2.isComplete) {
      if (inn2.runs === inn1Runs) {
        resultText = 'Match tied';
      } else {
        const margin = inn1Runs - inn2.runs;
        resultText = `${firstTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    }
  }

  const currentInnings = inn2Balls.length > 0 ? 2 : 1;
  const lastSeq = allBalls.length > 0 ? Math.max(...allBalls.map((b) => b.seq)) : 0;

  return {
    matchId: options.matchId,
    cycle: options.cycle,
    innings,
    currentInnings,
    target,
    requiredRuns,
    ballsRemaining,
    requiredRunRate,
    resultText,
    lastSeq,
    totalFours: innings.reduce((sum, i) => sum + i.fours, 0),
    totalSixes: innings.reduce((sum, i) => sum + i.sixes, 0),
  };
}
