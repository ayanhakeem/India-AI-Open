'use client';

import { useEffect, useState } from 'react';
import { Mic, MicOff, Send, ShieldCheck, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/useAuth';

interface QaItem {
  id: string;
  question: string;
  answer: string;
  grounded: boolean;
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who is the best bowler?',
  'What is the current run rate?',
  'How many fours and sixes?',
  'What was the last wicket?',
  'Current partnership?',
];

export function AskPanel({ matchId }: { matchId: string }) {
  const { user, token, openAuthSheet } = useAuth();
  const [question, setQuestion] = useState('');
  const [items, setItems] = useState<QaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    setVoiceSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
  }, []);

  const ask = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q) return;
    if (!token || !user) {
      openAuthSheet('Sign in to ask live match questions.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await api.askMatch(matchId, q, token);
      setItems((prev) => [
        ...prev,
        {
          id: `${Date.now()}`,
          question: q,
          answer: res.answer,
          grounded: res.grounded,
        },
      ]);
      setQuestion('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not answer right now. Try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const startVoice = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Rec) return;

    const rec = new Rec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setQuestion(transcript);
        void ask(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  return (
    <div className="rounded-2xl bg-stadium-surface border border-stadium-border flex flex-col h-[500px] lg:h-[580px] overflow-hidden">
      <div className="px-4 py-2.5 bg-stadium-surface2/60 border-b border-stadium-border flex items-center justify-between gap-2">
        <h3 className="font-display text-base font-bold uppercase tracking-wide">Ask the Match</h3>
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#C6F432]">
          <ShieldCheck className="h-3.5 w-3.5" />
          Data-grounded
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        <p className="text-[11px] text-stadium-muted rounded-xl bg-stadium-bg border border-stadium-border px-3 py-2">
          Answers are computed strictly from this match&apos;s ball-by-ball records. No predictions
          or invented stats.
        </p>

        {/* Suggested prompt chips */}
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void ask(s)}
              className="min-h-[36px] rounded-full bg-stadium-surface2 border border-stadium-border px-3 py-1 text-[11px] font-medium text-stadium-text hover:border-[#C6F432]/60 transition"
            >
              {s}
            </button>
          ))}
        </div>

        {/* Conversation history */}
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="space-y-1.5">
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#C6F432] text-[#0B1020] px-3 py-2 text-xs font-medium">
                  {item.question}
                </div>
              </div>
              <div className="flex justify-start">
                <div className="max-w-[90%] rounded-2xl rounded-bl-sm bg-stadium-bg border border-stadium-border px-3 py-2 text-xs text-stadium-text leading-relaxed">
                  {item.answer}
                </div>
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-stadium-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C6F432]" />
              Querying match stats…
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-stadium-border p-3 space-y-2">
        {error && (
          <p role="alert" className="text-xs text-[#FF4D5E]">
            {error}
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(question);
          }}
          className="flex items-center gap-2"
        >
          {voiceSupported && (
            <button
              type="button"
              onClick={startVoice}
              aria-label={listening ? 'Listening for question' : 'Ask by voice'}
              className={`min-w-[44px] min-h-[44px] rounded-xl border inline-flex items-center justify-center transition ${
                listening
                  ? 'bg-[#FF4D5E] border-[#FF4D5E] text-white'
                  : 'bg-stadium-bg border-stadium-border text-stadium-muted hover:text-[#C6F432]'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          )}

          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={300}
            placeholder="Ask about score, batters, overs…"
            aria-label="Ask the match question"
            className="flex-1 min-h-[44px] rounded-xl bg-stadium-bg border border-stadium-border px-3.5 text-xs text-stadium-text placeholder:text-stadium-muted/60"
          />

          <button
            type="submit"
            disabled={loading || !question.trim()}
            aria-label="Submit question"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[#C6F432] text-[#0B1020] inline-flex items-center justify-center hover:brightness-95 transition disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
