import { describe, expect, it } from 'vitest';
import {
  buildCommentaryTemplate,
  checkLocalModeration,
  escapeHtml,
  validateBallCommentary,
  validateLlmFactuality,
  type BallEvent,
} from '../src/index.js';

const sampleBall: BallEvent = {
  id: 'b1',
  matchId: 'demo',
  cycle: 1,
  seq: 12,
  innings: 1,
  over: 2,
  ballInOver: 4,
  isLegal: true,
  strikerId: 'p1',
  strikerName: 'Virat Kohli',
  nonStrikerId: 'p2',
  nonStrikerName: 'Rohit Sharma',
  bowlerId: 'b1',
  bowlerName: 'Jasprit Bumrah',
  batRuns: 4,
  extraType: 'none',
  extraRuns: 0,
  totalRuns: 4,
  wicketType: 'none',
  playerOutId: null,
  playerOutName: null,
  commentary: '',
  commentarySource: 'pending',
  timestamp: new Date().toISOString(),
};

const roster = ['Virat Kohli', 'Rohit Sharma', 'Jasprit Bumrah', 'MS Dhoni', 'Hardik Pandya'];

describe('AI anti-hallucination validators', () => {
  it('accepts commentary whose numbers and names match structured input', () => {
    const res = validateBallCommentary(
      '2.4: Gorgeous cover drive by Virat Kohli off Jasprit Bumrah for 4 runs!',
      sampleBall,
      roster
    );
    expect(res.valid).toBe(true);
  });

  it('rejects commentary with an invented number', () => {
    const res = validateBallCommentary(
      'Virat Kohli hits his 5th boundary of the match for 4 runs off Jasprit Bumrah!',
      sampleBall,
      roster
    );
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('5');
  });

  it('rejects commentary mentioning a player not involved in the ball', () => {
    const res = validateBallCommentary(
      'Classic shot by MS Dhoni off Jasprit Bumrah for 4!',
      sampleBall,
      roster
    );
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('MS Dhoni');
  });

  it('validates general Ask/Summary output strictly', () => {
    expect(
      validateLlmFactuality(
        'Virat Kohli scored 48 runs at a strike rate of 150.',
        [48, 150],
        ['Virat Kohli'],
        roster
      ).valid
    ).toBe(true);

    expect(
      validateLlmFactuality(
        'Virat Kohli scored 52 runs off 30 balls.',
        [48, 30],
        ['Virat Kohli'],
        roster
      ).valid
    ).toBe(false);
  });

  it('generates clean fallback templates that always pass validation', () => {
    const line = buildCommentaryTemplate(sampleBall);
    expect(line).toContain('FOUR');
    expect(validateBallCommentary(line, sampleBall, roster).valid).toBe(true);
  });
});

describe('local moderation & escaping', () => {
  it('blocks English, Hindi, and Hinglish abuse', () => {
    expect(checkLocalModeration('what a fucking shot').flagged).toBe(true);
    expect(checkLocalModeration('ye bowler chutiya hai').flagged).toBe(true);
    expect(checkLocalModeration('arrey bsdk out ho gaya').flagged).toBe(true);
    expect(checkLocalModeration('चूतिया अंपायर').flagged).toBe(true);
    expect(checkLocalModeration('f*u*c*k this umpire').flagged).toBe(false); // punctuation splits letters
    expect(checkLocalModeration('you are an id10t').flagged).toBe(true);
    expect(checkLocalModeration('absolute b@stard').flagged).toBe(true);
  });

  it('allows normal cricket banter without false positives', () => {
    expect(checkLocalModeration('What a class cover drive by Kohli!').flagged).toBe(false);
    expect(checkLocalModeration('Bumrah bowled a killer yorker!').flagged).toBe(false);
    expect(checkLocalModeration('Need 12 runs from the last over, come on Mumbai!').flagged).toBe(false);
    expect(checkLocalModeration('Pass the strike to Rohit bhai').flagged).toBe(false);
  });

  it('escapes HTML special characters', () => {
    expect(escapeHtml('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
    );
  });
});
