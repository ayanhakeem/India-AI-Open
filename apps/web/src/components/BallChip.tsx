'use client';

import type { BallEvent } from '@krikbuzz/shared';

export function getBallChipInfo(ball: BallEvent): {
  label: string;
  ariaLabel: string;
  className: string;
} {
  if (ball.wicketType !== 'none') {
    return {
      label: 'W',
      ariaLabel: `Wicket (${ball.wicketType})`,
      className: 'bg-[#FF4D5E] text-white border-[#FF4D5E]/60 font-bold',
    };
  }
  if (ball.extraType === 'wide') {
    const lbl = ball.extraRuns > 1 ? `${ball.extraRuns}Wd` : 'Wd';
    return {
      label: lbl,
      ariaLabel: `Wide, ${ball.extraRuns} extra runs`,
      className: 'bg-amber-400/20 text-amber-300 border-amber-400/40 font-semibold',
    };
  }
  if (ball.extraType === 'noball') {
    const lbl = ball.batRuns > 0 ? `${ball.totalRuns}Nb` : 'Nb';
    return {
      label: lbl,
      ariaLabel: `No ball, ${ball.totalRuns} total runs`,
      className: 'bg-amber-400/20 text-amber-300 border-amber-400/40 font-semibold',
    };
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    const tag = ball.extraType === 'bye' ? 'B' : 'LB';
    return {
      label: `${ball.extraRuns}${tag}`,
      ariaLabel: `${ball.extraRuns} ${ball.extraType}`,
      className: 'bg-stadium-surface2 text-stadium-muted border-stadium-border font-semibold',
    };
  }
  if (ball.batRuns === 6) {
    return {
      label: '6',
      ariaLabel: 'Six runs',
      className: 'bg-[#A855F7] text-white border-[#A855F7]/70 font-bold shadow-sm shadow-[#A855F7]/40',
    };
  }
  if (ball.batRuns === 4) {
    return {
      label: '4',
      ariaLabel: 'Four runs',
      className: 'bg-[#3B9EFF] text-white border-[#3B9EFF]/70 font-bold shadow-sm shadow-[#3B9EFF]/40',
    };
  }
  if (ball.batRuns === 0) {
    return {
      label: '•',
      ariaLabel: 'Dot ball, 0 runs',
      className: 'bg-stadium-surface2 text-stadium-muted border-stadium-border font-bold',
    };
  }
  return {
    label: String(ball.batRuns),
    ariaLabel: `${ball.batRuns} run${ball.batRuns === 1 ? '' : 's'}`,
    className: 'bg-stadium-surface2 text-stadium-text border-stadium-border font-semibold',
  };
}

export function BallChip({ ball, size = 'md' }: { ball: BallEvent; size?: 'sm' | 'md' | 'lg' }) {
  const info = getBallChipInfo(ball);
  const sizeClass =
    size === 'sm'
      ? 'min-w-[26px] h-[26px] px-1 text-[11px]'
      : size === 'lg'
        ? 'min-w-[36px] h-[36px] px-2 text-sm'
        : 'min-w-[30px] h-[30px] px-1.5 text-xs';

  return (
    <span
      role="img"
      aria-label={info.ariaLabel}
      className={`inline-flex items-center justify-center rounded-full border tabular-nums shrink-0 ${sizeClass} ${info.className}`}
    >
      {info.label}
    </span>
  );
}
