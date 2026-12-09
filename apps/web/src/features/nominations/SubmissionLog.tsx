import type { SubmissionLogItem } from '@meetdo/shared';
import { useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { api } from '../../lib/api';
import { clock } from '../../lib/time';
import { useAction } from '../../lib/useAction';
import type { StaffSession } from '../../modules/types';

const statusText: Record<SubmissionLogItem['status'], string> = {
  valid: 'Valid',
  pending: 'Checking',
  ambiguous: 'Needs a decision',
  ignored: 'Not a nomination',
  removed: 'Removed',
};

/** Every chat message in the round with what happened to it. State is shown by line form. */
export function SubmissionLog({
  items,
  session,
  locked,
}: {
  items: SubmissionLogItem[];
  session: StaffSession;
  locked: boolean;
}) {
  const a = useAction();
  const [filter, setFilter] = useState<'all' | 'counted' | 'other'>('all');
  const shown = items.filter((i) =>
    filter === 'all' ? true : filter === 'counted' ? i.counted : !i.counted,
  );

  return (
    <details className="ticket p-4">
      <summary className="cursor-pointer text-lg font-bold">
        Every message <span className="tnum font-normal text-ink-2">({items.length})</span>
      </summary>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter messages">
        {(
          [
            ['all', 'All'],
            ['counted', 'Counted'],
            ['other', 'Not counted'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            className={`btn btn-sm ${filter === value ? 'btn-yellow' : ''}`}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <ErrorText>{a.error}</ErrorText>
      <ul className="mx-[-0.375rem] mt-1.5 flex max-h-[28rem] flex-col gap-1.5 overflow-y-auto p-1.5">
        {shown.map((s) => (
          <li
            key={s.id}
            className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm ${s.counted ? 'line-live' : s.status === 'ambiguous' || s.status === 'pending' ? 'line-pending' : 'line-hair'}`}
          >
            <span className="tnum text-ink-2">{clock(s.sentAt)}</span>
            <span className="font-bold">{s.senderName}</span>
            <span
              className={`min-w-0 flex-1 break-words ${s.status === 'removed' ? 'struck text-ink-2' : ''}`}
            >
              “{s.text}”
            </span>
            <span className="text-ink-2">
              {s.nomineeName && s.status === 'valid' ? `→ ${s.nomineeName}` : statusText[s.status]}
              {s.status === 'valid' && !s.counted ? ' (replaced by a later message)' : ''}
            </span>
            {!locked && s.status === 'valid' && (
              <button
                type="button"
                className="btn btn-sm min-h-8"
                aria-disabled={a.busy}
                onClick={() =>
                  a.run(() =>
                    api(`/api/submissions/${s.id}/remove`, { body: {}, token: session.token }),
                  )
                }
              >
                Remove
              </button>
            )}
          </li>
        ))}
        {!shown.length && <li className="line-hair px-3 py-4 text-ink-2">No messages here yet.</li>}
      </ul>
    </details>
  );
}
