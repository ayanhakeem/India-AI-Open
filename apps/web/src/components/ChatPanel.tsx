'use client';

import { useEffect, useRef, useState } from 'react';
import { Send, ShieldAlert, Clock } from 'lucide-react';
import type { ChatMessageDTO } from '@krikbuzz/shared';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/useAuth';

export function ChatPanel({
  matchId,
  messages,
  onMessageSent,
}: {
  matchId: string;
  messages: ChatMessageDTO[];
  onMessageSent: (msg: ChatMessageDTO) => void;
}) {
  const { user, token, openAuthSheet } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ type: 'mod' | 'rate' | 'err'; text: string } | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = setTimeout(() => setCooldownSec((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldownSec]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;

    if (!token || !user) {
      openAuthSheet('Sign in to join the live fan chat.');
      return;
    }

    if (cooldownSec > 0) return;

    setSending(true);
    setNotice(null);
    try {
      const res = await api.sendChat(matchId, trimmed, token);
      onMessageSent(res.message);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          // Keep text in input so the user can edit it!
          setNotice({
            type: 'mod',
            text: "Let's keep the stadium friendly — please edit your message and try again.",
          });
        } else if (err.status === 429) {
          const retryMs = (err.details as { retryAfterMs?: number })?.retryAfterMs ?? 5000;
          setCooldownSec(Math.max(1, Math.ceil(retryMs / 1000)));
          setNotice({
            type: 'rate',
            text: 'Slow down! You can send 5 messages every 10 seconds.',
          });
        } else {
          setNotice({ type: 'err', text: err.message });
        }
      } else {
        setNotice({ type: 'err', text: 'Failed to send message.' });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-2xl bg-stadium-surface border border-stadium-border flex flex-col h-[500px] lg:h-[580px] overflow-hidden">
      <div className="px-4 py-2.5 bg-stadium-surface2/60 border-b border-stadium-border flex items-center justify-between">
        <h3 className="font-display text-base font-bold uppercase tracking-wide">Fan Chat</h3>
        <span className="text-[11px] text-stadium-muted">EN / HI moderated</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {messages.length === 0 ? (
          <p className="text-center text-xs text-stadium-muted mt-10">
            No messages yet. Say hello to the stadium!
          </p>
        ) : (
          messages.map((m) => {
            const isOwn = user?.id === m.userId;
            return (
              <div
                key={m.id}
                className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
              >
                <span className="text-[10px] text-stadium-muted px-1 mb-0.5">
                  {isOwn ? 'You' : m.userName}
                  {m.userRole === 'admin' && (
                    <span className="ml-1 text-[#C6F432] font-bold">ADMIN</span>
                  )}
                </span>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed break-words ${
                    isOwn
                      ? 'bg-[#C6F432] text-[#0B1020] font-medium rounded-br-sm'
                      : 'bg-stadium-bg border border-stadium-border text-stadium-text rounded-bl-sm'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-stadium-border p-3 space-y-2 bg-stadium-surface">
        {notice && (
          <div
            role="alert"
            className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs border ${
              notice.type === 'mod'
                ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
                : 'bg-[#FF4D5E]/15 border-[#FF4D5E]/40 text-[#FF4D5E]'
            }`}
          >
            {notice.type === 'rate' ? (
              <Clock className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>
              {notice.text}
              {cooldownSec > 0 && ` (${cooldownSec}s)`}
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={280}
            placeholder={user ? 'Cheer your team…' : 'Sign in to chat…'}
            aria-label="Chat message"
            className="flex-1 min-h-[44px] rounded-xl bg-stadium-bg border border-stadium-border px-3.5 text-xs text-stadium-text placeholder:text-stadium-muted/60"
          />
          <button
            type="submit"
            disabled={sending || cooldownSec > 0 || !text.trim()}
            aria-label="Send chat message"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-[#C6F432] text-[#0B1020] inline-flex items-center justify-center font-bold hover:brightness-95 transition disabled:opacity-50"
          >
            {cooldownSec > 0 ? (
              <span className="text-xs font-bold tabular-nums">{cooldownSec}s</span>
            ) : (
              <Send className="h-4 w-4" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
