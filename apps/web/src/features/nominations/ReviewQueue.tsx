import type { LeaderboardRow, ReviewItem } from '@meetdo/shared';
import { Check, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { api } from '../../lib/api';
import { clock } from '../../lib/time';
import { useRefocusList } from '../../lib/useRefocus';
import { useAction } from '../../lib/useAction';
import type { StaffSession } from '../../modules/types';

function ReviewCard({
  item,
  nominees,
  session,
  locked,
  onLeave,
}: {
  item: ReviewItem;
  nominees: LeaderboardRow[];
  session: StaffSession;
  locked: boolean;
  onLeave(): void;
}) {
  const a = useAction();
  const [other, setOther] = useState('');
  const [newName, setNewName] = useState(item.suggestedName ?? item.text);
  const [adding, setAdding] = useState(false);
  const resolve = (body: unknown) => {
    onLeave();
    return a.run(() =>
      api(`/api/submissions/${item.submissionId}/resolve`, { body, token: session.token }),
    );
  };
  const errorId = `review-error-${item.submissionId}`;
  const pct = Math.round(item.confidence * 100);

  return (
    <li className="line-pending flex flex-col gap-3 p-3" data-item tabIndex={-1}>
      <div>
        <p className="text-sm text-ink-2">
          <span className="font-bold text-ink">{item.senderName}</span> ·{' '}
          <span className="tnum">{clock(item.sentAt)}</span>
        </p>
        <p className="mt-1 text-lg font-bold break-words">“{item.text}”</p>
        {item.suggestedName && (
          <p className="line-hair mt-2 inline-flex flex-wrap items-baseline gap-x-2 px-2 py-1 text-sm">
            <span>
              Looks like <strong>{item.suggestedName}</strong>
            </span>
            <span className="tnum text-ink-2">{pct}% sure</span>
          </p>
        )}
        {item.reason && <p className="mt-1 text-sm text-ink-2">{item.reason}</p>}
      </div>
      {!locked && (
        <div className="flex flex-wrap gap-2">
          {item.suggestedNomineeId && item.suggestedName && (
            <button
              type="button"
              className="btn btn-sm btn-pink"
              aria-disabled={a.busy}
              onClick={() => resolve({ nomineeId: item.suggestedNomineeId })}
            >
              <Check size={16} strokeWidth={2.5} aria-hidden />
              Count for {item.suggestedName}
            </button>
          )}
          <label className="sr-only" htmlFor={`other-${item.submissionId}`}>
            Count for another nominee
          </label>
          <select
            id={`other-${item.submissionId}`}
            className="field min-h-9 w-auto py-1 text-sm"
            value={other}
            onChange={(e) => setOther(e.target.value)}
          >
            <option value="">Count for…</option>
            {nominees.map((n) => (
              <option key={n.nomineeId} value={n.nomineeId}>
                {n.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!other}
            aria-disabled={a.busy}
            onClick={() => void resolve({ nomineeId: other })}
          >
            Count
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-disabled={a.busy}
            onClick={() => setAdding((v) => !v)}
            aria-expanded={adding}
          >
            <Plus size={16} aria-hidden />
            New nominee
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-disabled={a.busy}
            onClick={() => resolve({ ignore: true })}
          >
            <X size={16} aria-hidden />
            Not a nomination
          </button>
        </div>
      )}
      {adding && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (newName.trim()) void resolve({ newName: newName.trim() });
          }}
        >
          <label className="sr-only" htmlFor={`new-${item.submissionId}`}>
            New nominee name
          </label>
          <input
            id={`new-${item.submissionId}`}
            className="field min-h-9 py-1"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={200}
            autoFocus
            aria-invalid={Boolean(a.error) || undefined}
            aria-describedby={a.error ? errorId : undefined}
          />
          <button
            type="submit"
            className="btn btn-sm"
            disabled={!newName.trim()}
            aria-disabled={a.busy}
          >
            Add and count
          </button>
        </form>
      )}
      <ErrorText id={errorId}>{a.error}</ErrorText>
    </li>
  );
}

/** Messages the matcher was not sure about. Every decision teaches the round a new alias. */
export function ReviewQueue({
  items,
  nominees,
  session,
  locked,
}: {
  items: ReviewItem[];
  nominees: LeaderboardRow[];
  session: StaffSession;
  locked: boolean;
}) {
  // A decided card leaves the queue; focus goes to the card now in its place.
  const { ref, leave } = useRefocusList<HTMLElement>(items.map((i) => i.submissionId));
  return (
    <section aria-labelledby="review-title" ref={ref}>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 id="review-title" className="text-lg font-bold">
          Needs a decision
        </h3>
        <span className="tnum text-sm font-bold">{items.length}</span>
      </div>
      {items.length ? (
        <ul className="-m-1.5 flex max-h-[32rem] flex-col gap-2 overflow-y-auto p-1.5">
          {items.map((item, i) => (
            <ReviewCard
              key={item.submissionId}
              item={item}
              nominees={nominees}
              session={session}
              locked={locked}
              onLeave={() => leave(item.submissionId, i)}
            />
          ))}
        </ul>
      ) : (
        <p className="line-hair px-3 py-4 text-sm text-ink-2" data-fallback tabIndex={-1}>
          Nothing to review. Unclear messages show up here, and each choice you make is remembered
          for the rest of the round.
        </p>
      )}
    </section>
  );
}
