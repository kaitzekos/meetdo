import type { LeaderboardRow } from '@meetdo/shared';
import { useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { api } from '../../lib/api';
import { useAction } from '../../lib/useAction';
import type { StaffSession } from '../../modules/types';

/** Inline editor for one nominee: rename, merge a duplicate into another, or teach an alias. */
export function NomineeEditor({
  row,
  nominees,
  roundId,
  session,
  onDone,
}: {
  row: LeaderboardRow;
  nominees: LeaderboardRow[];
  roundId: string;
  session: StaffSession;
  onDone(): void;
}) {
  const a = useAction();
  const [name, setName] = useState(row.name);
  const [target, setTarget] = useState('');
  const [alias, setAlias] = useState('');
  const token = session.token;

  return (
    <div className="ticket mt-1 mb-2 flex flex-col gap-4 p-4" role="group" aria-label={`Edit ${row.name}`}>
      <form
        className="flex flex-col gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run(async () => {
            await api(`/api/rounds/${roundId}/nominees/${row.nomineeId}`, { method: 'PATCH', body: { name: name.trim() }, token });
            onDone();
          });
        }}
      >
        <label className="label" htmlFor={`rename-${row.nomineeId}`}>
          Rename
        </label>
        <div className="flex gap-2">
          <input id={`rename-${row.nomineeId}`} className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
          <button type="submit" className="btn" disabled={a.busy || !name.trim() || name.trim() === row.name}>
            Save
          </button>
        </div>
        <p className="text-sm text-ink-2">The old spelling keeps matching as an alias.</p>
      </form>

      <form
        className="flex flex-col gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!target) return;
          void a.run(async () => {
            await api(`/api/rounds/${roundId}/merge`, { body: { sourceId: row.nomineeId, targetId: target }, token });
            onDone();
          });
        }}
      >
        <label className="label" htmlFor={`merge-${row.nomineeId}`}>
          Merge into
        </label>
        <div className="flex gap-2">
          <select id={`merge-${row.nomineeId}`} className="field" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Choose the nominee this is a duplicate of</option>
            {nominees
              .filter((n) => n.nomineeId !== row.nomineeId)
              .map((n) => (
                <option key={n.nomineeId} value={n.nomineeId}>
                  {n.name} ({n.count})
                </option>
              ))}
          </select>
          <button type="submit" className="btn" disabled={a.busy || !target}>
            Merge
          </button>
        </div>
        <p className="text-sm text-ink-2">Votes move across, and “{row.name}” becomes an alias so future messages match.</p>
      </form>

      <form
        className="flex flex-col gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run(async () => {
            await api(`/api/rounds/${roundId}/aliases`, { body: { nomineeId: row.nomineeId, alias: alias.trim() }, token });
            setAlias('');
          });
        }}
      >
        <label className="label" htmlFor={`alias-${row.nomineeId}`}>
          Also matches
        </label>
        <div className="flex gap-2">
          <input
            id={`alias-${row.nomineeId}`}
            className="field"
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
            maxLength={200}
            placeholder="A nickname, brand or common misspelling"
          />
          <button type="submit" className="btn" disabled={a.busy || !alias.trim()}>
            Add alias
          </button>
        </div>
      </form>

      <div className="flex items-center justify-between gap-2">
        <ErrorText>{a.error}</ErrorText>
        <button type="button" className="btn btn-sm ml-auto" onClick={onDone}>
          Close
        </button>
      </div>
    </div>
  );
}
