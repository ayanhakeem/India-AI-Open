import {
  computeScorecard,
  LEGAL_BALLS_PER_OVER,
  MAX_WICKETS,
  type BallEvent,
  type ExtraType,
  type MatchDTO,
  type PlayerDTO,
  type WicketType,
} from '@krikbuzz/shared';
import type { CreateBallInput } from '../lib/store.js';

export interface SimulationStepResult {
  ballInput: CreateBallInput;
  overStarted: boolean; // true when this is the FIRST ball of an over
  overCompleted: boolean; // true when this ball finishes an over (6th legal ball or innings ended)
  completedOverNumber: number;
  completedOverRuns: number;
  inningsCompleted: boolean;
  matchCompleted: boolean;
  target: number | null;
  resultText: string | null;
}

function getTeamSquads(
  match: MatchDTO & { firstInningsBattingTeam: string },
  players: PlayerDTO[],
  innings: number
): { batting: PlayerDTO[]; bowling: PlayerDTO[]; battingTeam: string; bowlingTeam: string } {
  const battingTeam =
    innings === 1
      ? match.firstInningsBattingTeam
      : match.firstInningsBattingTeam === match.teamA
        ? match.teamB
        : match.teamA;
  const bowlingTeam = battingTeam === match.teamA ? match.teamB : match.teamA;

  const batting = players
    .filter((p) => p.team === battingTeam)
    .sort((a, b) => a.battingOrder - b.battingOrder);
  const bowling = players
    .filter((p) => p.team === bowlingTeam)
    .sort((a, b) => a.battingOrder - b.battingOrder);

  return { batting, bowling, battingTeam, bowlingTeam };
}

function pickBowler(bowlingSquad: PlayerDTO[], over: number, lastBowlerId: string | null): PlayerDTO {
  // Prefer dedicated bowlers and all-rounders (last 6 players in batting order)
  const candidates = bowlingSquad.filter((p) => p.role === 'bowler' || p.role === 'allrounder');
  const pool = candidates.length >= 2 ? candidates : bowlingSquad;
  let bowler = pool[over % pool.length];
  if (bowler.id === lastBowlerId && pool.length > 1) {
    bowler = pool[(over + 1) % pool.length];
  }
  return bowler;
}

interface DeliveryOutcome {
  batRuns: number;
  extraType: ExtraType;
  extraRuns: number;
  isLegal: boolean;
  wicketType: WicketType;
  runOutStriker?: boolean;
}

function sampleDeliveryOutcome(over: number, wickets: number, rng: () => number): DeliveryOutcome {
  const isPowerplay = over < 6;
  const isDeath = over >= 16;
  const r = rng();

  // Realistic T20 probabilities (~8-9 rpo, ~6-8 wickets/innings, occasional extras)
  if (r < 0.045) {
    return { batRuns: 0, extraType: 'wide', extraRuns: rng() < 0.9 ? 1 : 2, isLegal: false, wicketType: 'none' };
  }
  if (r < 0.062) {
    const nbBat = rng() < 0.25 ? 4 : rng() < 0.35 ? 6 : rng() < 0.65 ? 1 : 0;
    return { batRuns: nbBat, extraType: 'noball', extraRuns: 1, isLegal: false, wicketType: 'none' };
  }
  if (r < 0.08) {
    const byes = rng() < 0.7 ? 1 : 2;
    return {
      batRuns: 0,
      extraType: rng() < 0.5 ? 'bye' : 'legbye',
      extraRuns: byes,
      isLegal: true,
      wicketType: 'none',
    };
  }

  const wicketProb = isDeath ? 0.085 : wickets >= 6 ? 0.07 : 0.05;
  if (r < 0.08 + wicketProb) {
    const wr = rng();
    const wicketType: WicketType =
      wr < 0.45 ? 'caught' : wr < 0.68 ? 'bowled' : wr < 0.84 ? 'lbw' : wr < 0.92 ? 'stumped' : 'runout';
    return {
      batRuns: 0,
      extraType: 'none',
      extraRuns: 0,
      isLegal: true,
      wicketType,
      runOutStriker: rng() < 0.65,
    };
  }

  // Bat runs distribution varies by phase
  const dr = rng();
  if (isDeath) {
    if (dr < 0.20) return { batRuns: 0, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
    if (dr < 0.50) return { batRuns: 1, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
    if (dr < 0.64) return { batRuns: 2, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
    if (dr < 0.82) return { batRuns: 4, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
    return { batRuns: 6, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
  }
  if (isPowerplay) {
    if (dr < 0.30) return { batRuns: 0, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
    if (dr < 0.60) return { batRuns: 1, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
    if (dr < 0.72) return { batRuns: 2, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
    if (dr < 0.90) return { batRuns: 4, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
    return { batRuns: 6, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
  }
  // Middle overs
  if (dr < 0.32) return { batRuns: 0, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
  if (dr < 0.72) return { batRuns: 1, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
  if (dr < 0.82) return { batRuns: 2, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
  if (dr < 0.94) return { batRuns: 4, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
  return { batRuns: 6, extraType: 'none', extraRuns: 0, isLegal: true, wicketType: 'none' };
}

/**
 * Generates the next realistic T20 delivery strictly from persisted match + cycle balls.
 * Stateless reconstruction guarantees seamless resume after API restarts or leader failover.
 */
export function generateNextDelivery(
  match: MatchDTO & { firstInningsBattingTeam: string },
  players: PlayerDTO[],
  cycleBalls: BallEvent[],
  rng: () => number = Math.random
): SimulationStepResult {
  const cycle = match.currentCycle;
  const innings = match.currentInnings;
  const { batting, bowling } = getTeamSquads(match, players, innings);

  const innBalls = cycleBalls
    .filter((b) => b.cycle === cycle && b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  const scorecard = computeScorecard(cycleBalls, {
    matchId: match.id,
    cycle,
    teamA: match.teamA,
    teamB: match.teamB,
    players,
    oversLimit: match.oversLimit,
    firstInningsBattingTeam: match.firstInningsBattingTeam,
  });

  const innScore = scorecard.innings.find((i) => i.innings === innings);
  const currentLegalBalls = innScore?.legalBalls ?? 0;
  const currentRuns = innScore?.runs ?? 0;
  const currentWickets = innScore?.wickets ?? 0;
  const currentOver = Math.floor(currentLegalBalls / LEGAL_BALLS_PER_OVER);
  const currentLegalInOver = currentLegalBalls % LEGAL_BALLS_PER_OVER;

  // Determine crease batters from stored balls
  const dismissedIds = new Set<string>(
    innBalls.filter((b) => b.wicketType !== 'none' && b.playerOutId).map((b) => b.playerOutId!)
  );

  let striker: PlayerDTO;
  let nonStriker: PlayerDTO;
  let lastBowlerId: string | null = null;

  if (innBalls.length === 0) {
    striker = batting[0];
    nonStriker = batting[1];
  } else {
    const last = innBalls[innBalls.length - 1];
    lastBowlerId = last.bowlerId;

    let sId = last.strikerId;
    let nsId = last.nonStrikerId;

    // Apply strike rotation from the previous ball
    const prevRan =
      last.extraType === 'bye' || last.extraType === 'legbye' ? last.extraRuns : last.batRuns;
    if (prevRan % 2 === 1) {
      [sId, nsId] = [nsId, sId];
    }
    if (last.isLegal && last.ballInOver === LEGAL_BALLS_PER_OVER) {
      [sId, nsId] = [nsId, sId];
    }

    const findNotOutReplacement = (excludeIds: Set<string>) =>
      batting.find((p) => !dismissedIds.has(p.id) && !excludeIds.has(p.id)) ?? batting[batting.length - 1];

    if (dismissedIds.has(sId)) {
      sId = findNotOutReplacement(new Set([nsId])).id;
    }
    if (dismissedIds.has(nsId)) {
      nsId = findNotOutReplacement(new Set([sId])).id;
    }

    striker = batting.find((p) => p.id === sId) ?? batting[0];
    nonStriker = batting.find((p) => p.id === nsId) ?? batting[1];
  }

  // Keep the same bowler throughout an over; switch at the start of a new over
  const overBalls = innBalls.filter((b) => b.over === currentOver);
  const bowler =
    overBalls.length > 0
      ? bowling.find((p) => p.id === overBalls[0].bowlerId) ?? pickBowler(bowling, currentOver, null)
      : pickBowler(bowling, currentOver, lastBowlerId);

  const overStarted = overBalls.length === 0;
  const outcome = sampleDeliveryOutcome(currentOver, currentWickets, rng);
  const totalRuns = outcome.batRuns + outcome.extraRuns;
  const nextBallInOver = outcome.isLegal ? currentLegalInOver + 1 : currentLegalInOver;

  let playerOutId: string | null = null;
  let playerOutName: string | null = null;
  if (outcome.wicketType !== 'none') {
    const outPlayer = outcome.wicketType === 'runout' && outcome.runOutStriker === false ? nonStriker : striker;
    playerOutId = outPlayer.id;
    playerOutName = outPlayer.name;
  }

  const newRuns = currentRuns + totalRuns;
  const newWickets = currentWickets + (outcome.wicketType !== 'none' ? 1 : 0);
  const newLegalBalls = currentLegalBalls + (outcome.isLegal ? 1 : 0);
  const maxLegalBalls = match.oversLimit * LEGAL_BALLS_PER_OVER;

  const target = innings === 2 ? scorecard.target : null;
  const chaseWon = target !== null && newRuns >= target;
  const inningsCompleted =
    newWickets >= MAX_WICKETS || newLegalBalls >= maxLegalBalls || chaseWon;
  const matchCompleted = innings === 2 && inningsCompleted;
  const overCompleted = (outcome.isLegal && nextBallInOver === LEGAL_BALLS_PER_OVER) || inningsCompleted;

  const priorOverRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);
  const completedOverRuns = priorOverRuns + totalRuns;

  let nextCycle = cycle;
  let nextInnings = innings;
  let nextTarget: number | null | undefined = target;
  let resultText: string | null = null;

  if (inningsCompleted && innings === 1) {
    nextInnings = 2;
    nextTarget = newRuns + 1;
  } else if (matchCompleted) {
    const inn1Runs = scorecard.innings[0]?.runs ?? 0;
    const inn1Team = scorecard.innings[0]?.battingTeam ?? match.teamA;
    const inn2Team = inn1Team === match.teamA ? match.teamB : match.teamA;
    if (chaseWon) {
      const wicketsLeft = MAX_WICKETS - newWickets;
      resultText = `${inn2Team} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (newRuns === inn1Runs) {
      resultText = 'Match tied';
    } else {
      const margin = inn1Runs - newRuns;
      resultText = `${inn1Team} won by ${margin} run${margin === 1 ? '' : 's'}`;
    }
    // Loop forever cleanly with zero gap: next delivery begins a brand-new cycle
    nextCycle = cycle + 1;
    nextInnings = 1;
    nextTarget = null;
  }

  return {
    ballInput: {
      matchId: match.id,
      cycle,
      innings,
      over: currentOver,
      ballInOver: nextBallInOver,
      isLegal: outcome.isLegal,
      strikerId: striker.id,
      strikerName: striker.name,
      nonStrikerId: nonStriker.id,
      nonStrikerName: nonStriker.name,
      bowlerId: bowler.id,
      bowlerName: bowler.name,
      batRuns: outcome.batRuns,
      extraType: outcome.extraType,
      extraRuns: outcome.extraRuns,
      totalRuns,
      wicketType: outcome.wicketType,
      playerOutId,
      playerOutName,
      commentary: '',
      commentarySource: 'pending',
      nextCycle,
      nextInnings,
      nextTarget,
    },
    overStarted,
    overCompleted,
    completedOverNumber: currentOver,
    completedOverRuns,
    inningsCompleted,
    matchCompleted,
    target: nextTarget ?? null,
    resultText,
  };
}
