'use client';

import { CheckCircle2, Loader2, WifiOff } from 'lucide-react';
import type { ConnectionState } from '@/hooks/useMatchStream';

export function ConnectionPill({
  state,
  caughtUpCount,
}: {
  state: ConnectionState;
  caughtUpCount: number;
}) {
  if (state === 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C6F432]/15 border border-[#C6F432]/40 px-2.5 py-1 text-[11px] font-semibold text-[#C6F432]">
        <span className="h-2 w-2 rounded-full bg-[#C6F432] animate-pulseLive" aria-hidden="true" />
        Live
      </span>
    );
  }
  if (state === 'caught_up') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3B9EFF]/15 border border-[#3B9EFF]/40 px-2.5 py-1 text-[11px] font-semibold text-[#3B9EFF]">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        Caught up {caughtUpCount} ball{caughtUpCount === 1 ? '' : 's'}
      </span>
    );
  }
  if (state === 'offline') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FF4D5E]/15 border border-[#FF4D5E]/40 px-2.5 py-1 text-[11px] font-semibold text-[#FF4D5E]">
        <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
        Offline
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 border border-amber-400/40 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
      {state === 'connecting' ? 'Connecting' : 'Reconnecting…'}
    </span>
  );
}
