import type { LinkStatus } from '../lib/socket';

const text: Record<LinkStatus, string> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  failed: 'Offline',
};

/** Connection state by line form: solid when live, dashed while reconnecting. */
export function LinkBadge({ status }: { status: LinkStatus }) {
  const live = status === 'live';
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 px-2 py-0.5 text-sm font-bold ${live ? 'line-live' : 'line-pending'}`}
    >
      <span aria-hidden className={`size-2.5 ${live ? 'bg-pink' : 'border-2 border-dashed border-rule'}`} />
      {text[status]}
    </span>
  );
}
