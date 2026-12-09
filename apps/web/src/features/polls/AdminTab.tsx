import type { PollState, PollSummary } from '@meetdo/shared';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  MonitorUp,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton';
import { ErrorText } from '../../components/ErrorText';
import { Riso } from '../../components/Riso';
import { api } from '../../lib/api';
import { useAction } from '../../lib/useAction';
import type { AdminTab, StaffSession } from '../../modules/types';
import { stateLabel, typeLabel, useStaffPolls } from './hooks';
import { PollEditor } from './PollEditor';
import { PollResultsView } from './Results';

function PollStamp({ state }: { state: PollState }) {
  const cls =
    state === 'open'
      ? 'line-live bg-pink text-on-ink'
      : state === 'closed'
        ? 'line-live'
        : 'line-pending';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-sm font-extrabold tracking-wide uppercase ${cls}`}
    >
      {stateLabel[state]}
    </span>
  );
}

function PollDetail({
  session,
  poll,
  onEdit,
  onDeleted,
}: {
  session: StaffSession;
  poll: PollSummary;
  onEdit(): void;
  onDeleted(): void;
}) {
  const a = useAction();
  const active = session.hello.activeItem;
  const onPresenter = active?.module === 'polls' && active.id === poll.id;
  const call = (path: string, body: unknown = {}, method?: string) =>
    a.run(() => api(path, { body, method, token: session.token }));
  const chatToPolls = session.hello.settings.chatToPolls;

  return (
    <section aria-labelledby="poll-title" className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="poll-title" className="display text-[clamp(2rem,4vw,3.5rem)]">
          <Riso>{poll.title}</Riso>
        </h2>
        <PollStamp state={poll.state} />
      </div>
      <p className="perf flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b-2 border-rule py-2">
        <span className="font-bold">
          {typeLabel[poll.type]}
          {poll.type === 'multiple_choice' && poll.multiSelect && ', pick several'}
          {poll.type === 'rating' && `, 1 to ${poll.scale}`}
        </span>
        <span>
          <span className="tnum text-2xl font-extrabold">{poll.respondents}</span>{' '}
          <span className="text-sm text-ink-2">answered</span>
        </span>
        {poll.hideResults && (
          <span className="text-sm text-ink-2">Results hidden from the audience until closed</span>
        )}
      </p>

      <div className="flex flex-wrap gap-2">
        {poll.state === 'open' ? (
          <button
            type="button"
            className="btn"
            aria-disabled={a.busy}
            onClick={() => call(`/api/polls/${poll.id}/state`, { state: 'closed' })}
          >
            <Square size={16} aria-hidden />
            Close poll
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-pink"
            aria-disabled={a.busy}
            onClick={() => call(`/api/polls/${poll.id}/state`, { state: 'open' })}
          >
            <Play size={18} aria-hidden />
            {poll.state === 'draft' ? 'Open poll' : 'Reopen poll'}
          </button>
        )}
        <button
          type="button"
          className={`btn ${onPresenter ? 'bg-yellow text-on-ink' : ''}`}
          aria-disabled={a.busy || onPresenter}
          onClick={() =>
            !onPresenter &&
            call(`/api/events/${session.eventId}/active`, { module: 'polls', id: poll.id }, 'PUT')
          }
        >
          <MonitorUp size={18} aria-hidden />
          {onPresenter ? 'On the presenter screen' : 'Show on presenter'}
        </button>
      </div>
      {poll.state === 'draft' && (
        <p className="-mt-2 text-sm text-ink-2">
          Opening this poll closes any other open poll. The presenter screen shows it once it is
          open.
        </p>
      )}
      {poll.type === 'multiple_choice' && (
        <p className={`-mt-2 text-sm ${chatToPolls ? '' : 'text-ink-2'}`}>
          {chatToPolls ? (
            'Chat votes are on: a lone letter or number in the chat counts, and each sender’s latest vote wins.'
          ) : (
            <>
              Chat votes are off.{' '}
              <button
                type="button"
                className="font-bold underline"
                onClick={() => session.goTo('settings')}
              >
                Turn on “Chat letters vote in polls”
              </button>{' '}
              to count A, B, C from the chat.
            </>
          )}
        </p>
      )}
      <ErrorText>{a.error}</ErrorText>

      <PollResultsView
        poll={poll}
        size="panel"
        onHide={(rid, hidden) =>
          void call(`/api/polls/${poll.id}/responses/${rid}/hidden`, { hidden })
        }
      />

      <div className="perf flex flex-wrap gap-2 pt-4">
        <button type="button" className="btn btn-sm" onClick={onEdit}>
          <Pencil size={16} aria-hidden />
          Edit poll
        </button>
        <ConfirmButton
          label="Reset results"
          confirm="Press again to clear all answers"
          icon={<RotateCcw size={16} aria-hidden />}
          busy={a.busy}
          disabled={poll.respondents === 0}
          onConfirm={() => void call(`/api/polls/${poll.id}/reset`)}
        />
        <ConfirmButton
          label="Delete poll"
          confirm="Press again to delete"
          icon={<Trash2 size={16} aria-hidden />}
          busy={a.busy}
          onConfirm={() =>
            void a.run(async () => {
              await api(`/api/polls/${poll.id}`, { method: 'DELETE', token: session.token });
              onDeleted();
            })
          }
        />
      </div>
    </section>
  );
}

function PollList({
  session,
  polls,
  selected,
  onSelect,
}: {
  session: StaffSession;
  polls: PollSummary[];
  selected: string | null;
  onSelect(id: string): void;
}) {
  const a = useAction();
  const move = (index: number, by: -1 | 1) => {
    const ids = polls.map((p) => p.id);
    const [id] = ids.splice(index, 1);
    ids.splice(index + by, 0, id!);
    void a.run(() =>
      api(`/api/events/${session.eventId}/polls/order`, { body: { ids }, token: session.token }),
    );
  };
  return (
    <nav aria-label="Polls">
      <ol className="flex flex-col gap-2">
        {polls.map((p, i) => (
          <li key={p.id} className="flex items-stretch gap-1">
            <button
              type="button"
              aria-current={p.id === selected ? 'page' : undefined}
              onClick={() => onSelect(p.id)}
              className={`flex min-w-0 flex-1 flex-col items-start px-3 py-2 text-left ${p.id === selected ? 'line-live bg-yellow text-on-ink' : p.state === 'open' ? 'line-live' : p.state === 'draft' ? 'line-pending' : 'line-hair'}`}
            >
              <span className="flex w-full items-center gap-2 font-bold">
                {p.state === 'open' && <span aria-hidden className="size-2 shrink-0 bg-pink" />}
                <span className="truncate">{p.title}</span>
              </span>
              <span className={`text-sm ${p.id === selected ? '' : 'text-ink-2'}`}>
                {typeLabel[p.type]} · {stateLabel[p.state]} ·{' '}
                <span className="tnum">{p.respondents}</span> answered
              </span>
            </button>
            <span className="flex flex-col gap-1">
              <button
                type="button"
                className="btn btn-sm min-h-0 flex-1 px-2"
                aria-label={`Move “${p.title}” up`}
                disabled={i === 0}
                aria-disabled={a.busy}
                onClick={() => move(i, -1)}
              >
                <ArrowUp size={14} aria-hidden />
              </button>
              <button
                type="button"
                className="btn btn-sm min-h-0 flex-1 px-2"
                aria-label={`Move “${p.title}” down`}
                disabled={i === polls.length - 1}
                aria-disabled={a.busy}
                onClick={() => move(i, 1)}
              >
                <ArrowDown size={14} aria-hidden />
              </button>
            </span>
          </li>
        ))}
      </ol>
      <ErrorText>{a.error}</ErrorText>
    </nav>
  );
}

function PollsTab({ session }: { session: StaffSession }) {
  const polls = useStaffPolls(session);
  const [picked, setPicked] = useState<string | null>(null);
  const [mode, setMode] = useState<'view' | 'new' | 'edit'>('view');

  // Follow the open poll by default; otherwise the newest.
  const selected =
    picked && polls.some((p) => p.id === picked)
      ? picked
      : (polls.find((p) => p.state === 'open')?.id ?? polls[polls.length - 1]?.id ?? null);
  const poll = polls.find((p) => p.id === selected) ?? null;
  const saved = (id: string) => {
    setPicked(id);
    setMode('view');
  };

  if (!polls.length || mode === 'new')
    return (
      <PollEditor
        session={session}
        onSaved={saved}
        onCancel={polls.length ? () => setMode('view') : undefined}
      />
    );

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(16rem,22rem)_1fr]">
      <aside className="flex flex-col gap-3">
        <PollList session={session} polls={polls} selected={selected} onSelect={saved} />
        <button type="button" className="btn btn-sm self-start" onClick={() => setMode('new')}>
          <Plus size={16} aria-hidden />
          New poll
        </button>
      </aside>
      {poll &&
        (mode === 'edit' ? (
          <PollEditor
            key={poll.id}
            session={session}
            poll={poll}
            onSaved={saved}
            onCancel={() => setMode('view')}
          />
        ) : (
          <PollDetail
            key={poll.id}
            session={session}
            poll={poll}
            onEdit={() => setMode('edit')}
            onDeleted={() => setPicked(null)}
          />
        ))}
    </div>
  );
}

export const pollsAdminTab: AdminTab = {
  id: 'polls',
  label: 'Polls',
  icon: BarChart3,
  order: 20,
  Component: PollsTab,
};
