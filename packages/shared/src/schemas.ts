import { z } from 'zod';

export const emailSchema = z.string().trim().email().max(254).toLowerCase();

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters');

export const nameSchema = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(60, 'Name must be at most 60 characters');

export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: nameSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(128),
});

export const predictionBucketSchema = z.enum(['0-5', '6-10', '11+']);

export const createPredictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(0).max(19),
  bucket: predictionBucketSchema,
});

export const createChatSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(280, 'Message must be 280 characters or fewer'),
});

export const askQuestionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, 'Question is too short')
    .max(300, 'Question must be 300 characters or fewer'),
});

export const simulateActionSchema = z.object({
  action: z.enum(['start', 'stop', 'step', 'restart']).default('step'),
});

export const ballsQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
});

export const pushSubscribeSchema = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({
    p256dh: z.string().min(1).max(512),
    auth: z.string().min(1).max(512),
  }),
});

export const askIntentSchema = z.object({
  intent: z.enum([
    'top_scorer',
    'best_bowler',
    'score',
    'run_rate',
    'required_rate',
    'player_stats',
    'over_runs',
    'fours_and_sixes',
    'partnership',
    'last_wicket',
    'out_of_scope',
  ]),
  playerName: z.string().max(80).nullable().optional(),
  over: z.number().int().min(1).max(20).nullable().optional(),
  innings: z.number().int().min(1).max(2).nullable().optional(),
});

export const moderationResultSchema = z.object({
  flagged: z.boolean(),
  reason: z.string().max(120).optional(),
});

export const inningsSummaryLlmSchema = z.object({
  summary: z.string().min(10).max(260),
  highlights: z.array(z.string().min(5).max(160)).min(1).max(3),
});
