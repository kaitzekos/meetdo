import type { RoundStats, RoundSummary } from '@meetdo/shared';
import { Pencil, Plus, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { InkBars } from '../../components/InkBars';
import { Riso } from '../../components/Riso';
import { api } from '../../lib/api';
import { useAction } from '../../lib/useAction';
import type { AdminTab, StaffSession } from '../../modules/types';
import { ConnectorTicker } from '../connectors';
import { useRoundSnapshot, useRounds, useSubmissionLog } from './hooks';
import { NomineeEditor } from './NomineeEditor';
import { ReviewQueue } from './ReviewQueue';
import { RoundControls, StateStamp } from './RoundControls';
import { SubmissionLog } from './SubmissionLog';
import { RoundTools } from './Tools';

function NewRound({
  session,
  onCreated,
  onCancel,
}: {
  session: StaffSession;
  onCreated(id: string): void;
  onCancel?: () => void;
}) {
  const a = useAction();
  const [category, setCategory] = useState('');
  const [nominees, setNominees] = useState('');
  return (
    <form
      className="ticket flex max-w-2xl flex-col gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void a.run(async () => {
          const r = await api<RoundSummary>(`/api/events/${session.eventId}/rounds`, {
            body: { category: category.trim(), nominees },
            token: session.token,
          });
          onCreated(r.id);
        });
      }}
    >
      <h2 className="display text-3xl">New nominations round</h2>
      <div>
        <label className="label" htmlFor="nr-category">
          Category
        </label>
        <input
          id="nr-category"
          className="field"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          maxLength={120}
          required
          placeholder="Agent of the Year"
          autoFocus
        />
      </div>
      <div>
        <label className="label" htmlFor="nr-nominees">
          Known nominees (optional)
        </label>
        <textarea
          id="nr-nominees"
          className="field min-h-32"
          value={nominees}
          onChange={(e) => setNominees(e.target.value)}
          placeholder={'Byron Lazine\nEric Simon = The Broke Agent'}
          aria-describedby="nr-nominees-hint"
        />
        <p id="nr-nominees-hint" className="mt-1 text-sm text-ink-2">
          One per line, with other names after “=”. Leave it empty to let the chat decide: new names
          are added as they come in.
        </p>
      </div>
      <div className="flex gap-2">
        <button
          type="submit"
          className="btn btn-pink"
          disabled={!category.trim()}
          aria-disabled={a.busy}
        >
          {a.busy ? 'Creating…' : 'Create round'}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      <ErrorText>{a.error}</ErrorText>
    </form>
  );
}

/** The tally strip: four counts in a printed row, read left to right. */
function Tally({ stats }: { stats: RoundStats }) {
  const items: [string, number][] = [
    ['messages', stats.rawSubmissions],
    ['people', stats.uniqueParticipants],
    ['counted', stats.validNominations],
    ['to review', stats.pendingReview],
  ];
  return (
    <div className="flex flex-col gap-2">
      <dl className="perf flex flex-wrap gap-x-6 gap-y-1 border-b-2 border-rule py-2">
        {items.map(([label, n]) => (
          <div key={label} className="flex items-baseline gap-1.5">
            <dt className="order-2 text-sm text-ink-2">{label}</dt>
            <dd className="tnum order-1 text-2xl font-extrabold">{n}</dd>
          </div>
        ))}
      </dl>
      {stats.weakIdentity && (
        <p className="line-pending px-3 py-2 text-sm">
          Some people are told apart by display name only, so two people with the same name count
          once. Use a chat source that sends user IDs or emails when results matter.
        </p>
      )}
    </div>
  );
}

function RoundView({
  session,
  round,
  code,
  onDeleted,
}: {
  session: StaffSession;
  round: RoundSummary;
  code: string;
  onDeleted(): void;
}) {
  const { snap, error } = useRoundSnapshot(session, round.id);
  const log = useSubmissionLog(session, round.id, snap);
  const [editing, setEditing] = useState<string | null>(null);
  const locked = round.state === 'locked';
  const nominees = useMemo(() => snap?.leaderboard ?? [], [snap]);
  const rows = useMemo(
    () => nominees.map((r) => ({ id: r.nomineeId, name: r.name, count: r.count })),
    [nominees],
  );

  return (
    <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
      <section aria-labelledby="round-title" className="min-w-0">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <h2 id="round-title" className="display text-[clamp(2rem,4vw,3.5rem)]">
            <Riso>{round.category || 'Untitled round'}</Riso>
          </h2>
          <StateStamp state={round.state} />
        </div>
        {error && <ErrorText>{error}</ErrorText>}
        {snap && <Tally stats={snap.stats} />}
        <div className="mt-5">
          {snap ? (
            <InkBars
              rows={rows}
              showRank
              emptyText={
                round.state === 'open'
                  ? 'Waiting for the first nomination from chat.'
                  : 'No nominees yet. Open the window or add nominees.'
              }
              actions={
                locked
                  ? undefined
                  : (row) => (
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-expanded={editing === row.id}
                        aria-label={`Edit ${row.name}`}
                        onClick={() => setEditing((e) => (e === row.id ? null : row.id))}
                      >
                        <Pencil size={16} aria-hidden />
                      </button>
                    )
              }
              below={(row) => {
                const n = nominees.find((x) => x.nomineeId === row.id);
                return editing === row.id && n ? (
                  <NomineeEditor
                    row={n}
                    nominees={nominees}
                    roundId={round.id}
                    session={session}
                    onDone={() => setEditing(null)}
                  />
                ) : null;
              }}
            />
          ) : (
            !error && <p className="line-pending px-4 py-6 text-ink-2">Loading the count…</p>
          )}
        </div>
        <div className="mt-6">
          <SubmissionLog items={log} session={session} locked={locked} />
        </div>
      </section>
      <aside className="flex min-w-0 flex-col gap-6">
        <RoundControls session={session} round={round} />
        {snap && (
          <ReviewQueue items={snap.review} nominees={nominees} session={session} locked={locked} />
        )}
        <RoundTools session={session} round={round} code={code} onDeleted={onDeleted} />
      </aside>
    </div>
  );
}

function NominationsTab({ session }: { session: StaffSession }) {
  const rounds = useRounds(session);
  const [picked, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Follow the open round by default; otherwise the newest.
  const selected =
    picked && rounds.some((r) => r.id === picked)
      ? picked
      : (rounds.find((r) => r.state === 'open')?.id ?? rounds[rounds.length - 1]?.id ?? null);
  const round = rounds.find((r) => r.id === selected) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <ConnectorTicker session={session} />
      {rounds.length > 0 && (
        <nav aria-label="Rounds" className="flex flex-wrap items-center gap-2">
          {rounds.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-current={r.id === selected ? 'page' : undefined}
              onClick={() => {
                setSelected(r.id);
                setCreating(false);
              }}
              className={`flex items-center gap-2 px-3 py-1.5 text-sm font-bold ${r.id === selected && !creating ? 'line-live bg-yellow text-on-ink' : r.state === 'open' ? 'line-live' : 'line-hair'}`}
            >
              {r.state === 'open' && <span aria-hidden className="size-2 bg-pink" />}
              <span>{r.category || 'Untitled round'}</span>
            </button>
          ))}
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCreating(true)}
            aria-pressed={creating}
          >
            <Plus size={16} aria-hidden />
            New round
          </button>
        </nav>
      )}
      {creating || !rounds.length ? (
        <NewRound
          session={session}
          onCreated={(id) => {
            setSelected(id);
            setCreating(false);
          }}
          onCancel={rounds.length ? () => setCreating(false) : undefined}
        />
      ) : round ? (
        <RoundView
          key={round.id}
          session={session}
          round={round}
          code={session.hello.event.code}
          onDeleted={() => setSelected(null)}
        />
      ) : null}
    </div>
  );
}

export const nominationsAdminTab: AdminTab = {
  id: 'nominations',
  label: 'Nominations',
  icon: Trophy,
  order: 10,
  Component: NominationsTab,
};
