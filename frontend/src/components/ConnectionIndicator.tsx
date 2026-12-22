import type { MatchSocketStatus } from '../hooks/useMatchSocket';

interface ConnectionIndicatorProps {
  status: MatchSocketStatus;
  reconnectAttempt?: number;
  compact?: boolean;
}

export function ConnectionIndicator({
  status,
  reconnectAttempt = 0,
  compact = false,
}: ConnectionIndicatorProps) {
  let dotClass = 'bg-slate-400';
  let textClass = 'text-slate-300';
  let borderClass = 'border-[#24324d] bg-[#162238]';
  let label = 'Offline';

  if (status === 'connected') {
    dotClass = 'bg-emerald-400 kb-pulse';
    textClass = 'text-emerald-300';
    borderClass = 'border-emerald-500/35 bg-emerald-500/10';
    label = 'Live';
  } else if (status === 'connecting') {
    dotClass = 'bg-amber-400 kb-pulse';
    textClass = 'text-amber-300';
    borderClass = 'border-amber-500/35 bg-amber-500/10';
    label = 'Connecting';
  } else if (status === 'reconnecting') {
    dotClass = 'bg-amber-400 kb-pulse';
    textClass = 'text-amber-300';
    borderClass = 'border-amber-500/35 bg-amber-500/10';
    label =
      !compact && reconnectAttempt > 0 ? `Reconnecting (${reconnectAttempt})` : 'Reconnecting';
  } else if (status === 'error') {
    dotClass = 'bg-red-400';
    textClass = 'text-red-300';
    borderClass = 'border-red-500/35 bg-red-500/10';
    label = 'Offline';
  }

  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex shrink-0 items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium tracking-wide whitespace-nowrap ${borderClass} ${textClass}`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
