import {
  buildInningsSummaryAllowedNames,
  buildInningsSummaryAllowedNumbers,
  buildInningsSummaryTemplate,
  extractInningsSummaryFacts,
  inningsSummaryLlmSchema,
  validateLlmFactuality,
  type InningsScorecard,
  type InningsSummaryDTO,
} from '@krikbuzz/shared';
import type { LlmProvider } from './provider.js';
import { logger } from '../lib/logger.js';

export async function generateInningsSummary(params: {
  matchId: string;
  cycle: number;
  scorecard: InningsScorecard;
  rosterNames: string[];
  llm: LlmProvider;
  timeoutMs: number;
}): Promise<Omit<InningsSummaryDTO, 'id' | 'createdAt'>> {
  const { matchId, cycle, scorecard, rosterNames, llm, timeoutMs } = params;
  const facts = extractInningsSummaryFacts(scorecard);
  const allowedNumbers = buildInningsSummaryAllowedNumbers(facts);
  const allowedNames = buildInningsSummaryAllowedNames(facts);
  const fallback = buildInningsSummaryTemplate(facts);

  let summary = fallback.summary;
  let highlights = fallback.highlights;
  let source: 'llm' | 'template' = 'template';

  if (llm.isEnabled) {
    try {
      const raw = await llm.generate({
        systemPrompt:
          'Write a brief cricket innings summary with 3 bullet highlights strictly from the provided JSON stats. Do NOT invent any numbers, overs, milestones, or player names. Return JSON only: {"summary": string, "highlights": [string, string, string]}.',
        userPrompt: JSON.stringify(facts),
        timeoutMs,
        jsonMode: true,
        temperature: 0.2,
        maxTokens: 220,
      });

      if (raw) {
        const parsed = inningsSummaryLlmSchema.safeParse(JSON.parse(raw));
        if (parsed.success) {
          const allText = [parsed.data.summary, ...parsed.data.highlights].join(' ');
          const check = validateLlmFactuality(allText, allowedNumbers, allowedNames, rosterNames);
          if (check.valid) {
            summary = parsed.data.summary;
            highlights = parsed.data.highlights;
            source = 'llm';
          } else {
            logger.warn('Rejected LLM innings summary due to validator', {
              matchId,
              cycle,
              innings: scorecard.innings,
              reason: check.reason,
            });
          }
        }
      }
    } catch {
      // Fall back to deterministic template
    }
  }

  return {
    matchId,
    cycle,
    innings: scorecard.innings,
    battingTeam: scorecard.battingTeam,
    runs: scorecard.runs,
    wickets: scorecard.wickets,
    overs: scorecard.overs,
    runRate: scorecard.runRate,
    summary,
    highlights,
    source,
  };
}
