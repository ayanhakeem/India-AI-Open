export interface LocalModerationResult {
  flagged: boolean;
  reason?: string;
}

// Fast local filter covering common English, Hindi, and Hinglish abusive terms.
// Uses word boundaries after normalization to avoid false positives on benign words.
const BLOCKED_TERMS: string[] = [
  // English profanity / severe harassment
  'fuck',
  'fucking',
  'fucker',
  'motherfucker',
  'shit',
  'bullshit',
  'bitch',
  'bastard',
  'asshole',
  'dickhead',
  'cunt',
  'retard',
  'idiot',
  'moron',
  'loser',
  'kill yourself',
  'kys',
  'stfu',
  'slur',
  // Hinglish / Hindi (Romanized)
  'chutiya',
  'chutiye',
  'madarchod',
  'bhenchod',
  'behenchod',
  'bc',
  'mc',
  'bkl',
  'bsdk',
  'bhosdike',
  'bhosdi',
  'harami',
  'kamina',
  'kamine',
  'kutta',
  'kutte',
  'gadha',
  'ullu',
  'bakwas',
  'randi',
  'lauda',
  'loda',
  'gaand',
  'gandu',
  'jhantu',
  'tatti',
  'chinal',
  'suar',
  // Hindi (Devanagari)
  'चूतिया',
  'मादरचोद',
  'बहनचोद',
  'भोसड़ीके',
  'हरामी',
  'कमीना',
  'रंडी',
  'गांडू',
  'गधा',
  'कुत्ता',
];

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/[0]/g, 'o')
    .replace(/[1!]/g, 'i')
    .replace(/[3]/g, 'e')
    .replace(/[$5]/g, 's')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const ASCII_REGEXES = BLOCKED_TERMS.filter((t) => /^[a-z\s]+$/.test(t)).map(
  (term) => ({
    term,
    regex: new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`, 'i'),
  })
);

const UNICODE_TERMS = BLOCKED_TERMS.filter((t) => !/^[a-z\s]+$/.test(t));

export function checkLocalModeration(text: string): LocalModerationResult {
  const rawLower = text.toLowerCase();
  const normalized = normalizeText(text);

  for (const { term, regex } of ASCII_REGEXES) {
    if (regex.test(rawLower) || regex.test(normalized)) {
      return {
        flagged: true,
        reason: `Blocked by community guidelines filter (${term.length > 3 ? 'abusive language' : 'disallowed term'}).`,
      };
    }
  }

  for (const term of UNICODE_TERMS) {
    if (rawLower.includes(term)) {
      return {
        flagged: true,
        reason: 'Blocked by community guidelines filter (abusive language).',
      };
    }
  }

  return { flagged: false };
}

/**
 * Escapes HTML special characters for safe display in any HTML context.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
