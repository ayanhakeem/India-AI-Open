import { describe, expect, it } from 'vitest';
import {
  computeRunRate,
  computeScorecard,
  formatOvers,
  getPredictionBucket,
  scorePrediction,
  type BallEvent,
} from '../src/index.js';

function makeBall(overrides: Partial<BallEvent> & { seq: number }): BallEvent {
  const batRuns = overrides.batRuns ?? 0;
  const extraRuns = overrides.extraRuns ?? 0;
  return {
    id: `ball-${overrides.seq}`,
    matchId: 'demo',
    cycle: 1,
    innings: 1,
    over: 0,
    ballInOver: 1,
    isLegal: true,
    strikerId: 'p1',
    strikerName: 'Rohit Sharma',
    nonStrikerId: 'p2',
    nonStrikerName: 'Virat Kohli',
    bowlerId: 'b1',
    bowlerName: 'Jasprit Bumrah',
    batRuns,
    extraType: 'none',
    extraRuns,
    totalRuns: batRuns + extraRuns,
    wicketType: 'none',
    playerOutId: null,
    playerOutName: null,
    commentary: 'test',
    commentarySource: 'template',
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

describe('formatOvers & computeRunRate', () => {
  it('formats legal balls accurately', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(1)).toBe('0.1');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(119)).toBe('19.5');
    expect(formatOvers(120)).toBe('20.0');
  });

  it('computes run rate as runs * 6 / legalBalls', () => {
    expect(computeRunRate(0, 0)).toBe(0);
    expect(computeRunRate(10, 0)).toBe(0);
    expect(computeRunRate(12, 6)).toBe(12);
    expect(computeRunRate(10, 4)).toBe(15);
    expect(computeRunRate(150, 96)).toBe(9.38);
  });
});

describe('computeScorecard', () => {
  it('handles wides and no-balls without advancing legal balls', () => {
    const balls: BallEvent[] = [
      makeBall({ seq: 1, over: 0, ballInOver: 1, batRuns: 4 }),
      makeBall({
        seq: 2,
        over: 0,
        ballInOver: 1,
        isLegal: false,
        extraType: 'wide',
        extraRuns: 1,
        batRuns: 0,
        totalRuns: 1,
      }),
      makeBall({
        seq: 3,
        over: 0,
        ballInOver: 1,
        isLegal: false,
        extraType: 'noball',
        extraRuns: 1,
        batRuns: 6,
        totalRuns: 7,
      }),
      makeBall({ seq: 4, over: 0, ballInOver: 2, batRuns: 1 }),
    ];

    const sc = computeScorecard(balls, {
      matchId: 'demo',
      cycle: 1,
      teamA: 'Mumbai Indians',
      teamB: 'Royal Challengers',
    });

    const inn1 = sc.innings[0];
    expect(inn1.runs).toBe(13); // 4 + 1 + 7 + 1
    expect(inn1.legalBalls).toBe(2);
    expect(inn1.overs).toBe('0.2');
    expect(inn1.runRate).toBe(39); // 13 * 6 / 2
    expect(inn1.extras.wides).toBe(1);
    expect(inn1.extras.noBalls).toBe(1);
    expect(inn1.extras.total).toBe(2);
    expect(inn1.fours).toBe(1);
    expect(inn1.sixes).toBe(1);

    const striker = inn1.batters.find((b) => b.playerId === 'p1')!;
    // Wide does not count as ball faced; no-ball does count as ball faced
    expect(striker.runs).toBe(11); // 4 + 6 + 1
    expect(striker.balls).toBe(3);

    const bowler = inn1.bowlers.find((b) => b.playerId === 'b1')!;
    expect(bowler.runs).toBe(13);
    expect(bowler.legalBalls).toBe(2);
    expect(bowler.wides).toBe(1);
    expect(bowler.noBalls).toBe(1);
  });

  it('excludes byes and leg-byes from bowler runs conceded', () => {
    const balls: BallEvent[] = [
      makeBall({
        seq: 1,
        over: 0,
        ballInOver: 1,
        isLegal: true,
        extraType: 'bye',
        extraRuns: 2,
        totalRuns: 2,
      }),
      makeBall({
        seq: 2,
        over: 0,
        ballInOver: 2,
        isLegal: true,
        extraType: 'legbye',
        extraRuns: 1,
        totalRuns: 1,
      }),
    ];

    const sc = computeScorecard(balls, {
      matchId: 'demo',
      cycle: 1,
      teamA: 'Team A',
      teamB: 'Team B',
    });

    const inn = sc.innings[0];
    expect(inn.runs).toBe(3);
    expect(inn.extras.byes).toBe(2);
    expect(inn.extras.legByes).toBe(1);
    expect(inn.bowlers[0].runs).toBe(0);
    expect(inn.batters[0].runs).toBe(0);
  });

  it('tracks wickets, maidens, fall of wickets, and excludes run-out from bowler wickets', () => {
    const balls: BallEvent[] = [
      makeBall({ seq: 1, over: 0, ballInOver: 1, batRuns: 0 }),
      makeBall({
        seq: 2,
        over: 0,
        ballInOver: 2,
        batRuns: 0,
        wicketType: 'bowled',
        playerOutId: 'p1',
        playerOutName: 'Rohit Sharma',
      }),
      makeBall({
        seq: 3,
        over: 0,
        ballInOver: 3,
        strikerId: 'p3',
        strikerName: 'Suryakumar Yadav',
        batRuns: 0,
      }),
      makeBall({
        seq: 4,
        over: 0,
        ballInOver: 4,
        strikerId: 'p3',
        strikerName: 'Suryakumar Yadav',
        batRuns: 0,
        wicketType: 'runout',
        playerOutId: 'p2',
        playerOutName: 'Virat Kohli',
      }),
      makeBall({
        seq: 5,
        over: 0,
        ballInOver: 5,
        strikerId: 'p3',
        strikerName: 'Suryakumar Yadav',
        nonStrikerId: 'p4',
        nonStrikerName: 'Hardik Pandya',
        batRuns: 0,
      }),
      makeBall({
        seq: 6,
        over: 0,
        ballInOver: 6,
        strikerId: 'p3',
        strikerName: 'Suryakumar Yadav',
        nonStrikerId: 'p4',
        nonStrikerName: 'Hardik Pandya',
        batRuns: 0,
      }),
    ];

    const sc = computeScorecard(balls, {
      matchId: 'demo',
      cycle: 1,
      teamA: 'Team A',
      teamB: 'Team B',
    });

    const inn = sc.innings[0];
    expect(inn.wickets).toBe(2);
    expect(inn.overs).toBe('1.0');
    expect(inn.bowlers[0].wickets).toBe(1); // Only bowled, not runout
    expect(inn.bowlers[0].maidens).toBe(1);
    expect(inn.fallOfWickets).toHaveLength(2);
    expect(inn.lastWicket?.playerOutName).toBe('Virat Kohli');
  });

  it('handles cycle scoping and innings 2 chase result', () => {
    const balls: BallEvent[] = [
      // Old cycle ball should be ignored when computing cycle 2
      makeBall({ seq: 1, cycle: 1, innings: 1, over: 0, ballInOver: 1, batRuns: 6 }),
      // Cycle 2, innings 1 (1 over match limit for test)
      makeBall({ seq: 2, cycle: 2, innings: 1, over: 0, ballInOver: 1, batRuns: 4 }),
      makeBall({ seq: 3, cycle: 2, innings: 1, over: 0, ballInOver: 2, batRuns: 2 }),
      makeBall({ seq: 4, cycle: 2, innings: 1, over: 0, ballInOver: 3, batRuns: 1 }),
      makeBall({ seq: 5, cycle: 2, innings: 1, over: 0, ballInOver: 4, batRuns: 0 }),
      makeBall({ seq: 6, cycle: 2, innings: 1, over: 0, ballInOver: 5, batRuns: 1 }),
      makeBall({ seq: 7, cycle: 2, innings: 1, over: 0, ballInOver: 6, batRuns: 0 }),
      // Cycle 2, innings 2 chase (target 9)
      makeBall({ seq: 8, cycle: 2, innings: 2, over: 0, ballInOver: 1, batRuns: 6 }),
      makeBall({ seq: 9, cycle: 2, innings: 2, over: 0, ballInOver: 2, batRuns: 4 }),
    ];

    const sc = computeScorecard(balls, {
      matchId: 'demo',
      cycle: 2,
      teamA: 'Mumbai Indians',
      teamB: 'Chennai Super Kings',
      oversLimit: 1,
    });

    expect(sc.target).toBe(9);
    expect(sc.currentInnings).toBe(2);
    expect(sc.innings[0].runs).toBe(8);
    expect(sc.innings[1].runs).toBe(10);
    expect(sc.innings[1].isComplete).toBe(true);
    expect(sc.resultText).toBe('Chennai Super Kings won by 10 wickets');
    expect(sc.lastSeq).toBe(9);
  });
});

describe('prediction bucket & scoring', () => {
  it('maps runs into exact buckets', () => {
    expect(getPredictionBucket(0)).toBe('0-5');
    expect(getPredictionBucket(5)).toBe('0-5');
    expect(getPredictionBucket(6)).toBe('6-10');
    expect(getPredictionBucket(10)).toBe('6-10');
    expect(getPredictionBucket(11)).toBe('11+');
    expect(getPredictionBucket(24)).toBe('11+');
  });

  it('awards 10 exact, 3 adjacent, 0 opposite', () => {
    expect(scorePrediction('0-5', 3)).toBe(10);
    expect(scorePrediction('6-10', 8)).toBe(10);
    expect(scorePrediction('11+', 15)).toBe(10);

    expect(scorePrediction('0-5', 7)).toBe(3);
    expect(scorePrediction('6-10', 2)).toBe(3);
    expect(scorePrediction('6-10', 14)).toBe(3);
    expect(scorePrediction('11+', 9)).toBe(3);

    expect(scorePrediction('0-5', 11)).toBe(0);
    expect(scorePrediction('11+', 5)).toBe(0);
  });
});
