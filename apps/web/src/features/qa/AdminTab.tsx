import type { Question, QuestionStatus } from '@meetdo/shared';
import { Check, EyeOff, MessageSquareReply, MessagesSquare, MonitorPlay, MonitorX, RotateCcw, Star, ThumbsUp } from 'lucide-react';
import { useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { Riso } from '../../components/Riso';
import { api } from '../../lib/api';
import { clock } from '../../lib/time';
import { useAction } from '../../lib/useAction';
import type { AdminTab, StaffSession } from '../../modules/types';
import { authorLabel, sortQuestions, sourceLabel, useAllQuestions, type QaSort } from './hooks';
import { HostReply, SortToggle, StarMark } from './parts';

type Filter = 'open' | 'answered' | 'hidden';

const lineFor: Record<QuestionStatus, string> = {
  pending: 'line-pending',
  live: 'line-live',
  answered: 'line-hair',
  hidden: 'line-hair',
};

function ReplyEditor({ q, session, onDone }: { q: Question; session: StaffSession; onDone(): void }) {
  const a = useAction();
  const [draft, setDraft] = useState(q.reply ?? '');
  const save = (text: string) =>
    a.run(async () => {
      await api(`/api/questions/${q.id}/reply`, { method: 'PUT', body: { text }, token: session.token });
      onDone();
    });
  return (
    <form
      className="perf mt-3 flex flex-col gap-2 pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save(draft);
      }}
    >
      <label className="label mb-0" htmlFor={`reply-${q.id}`}>
        Host reply, shown under the question
      </label>
      <textarea id={`reply-${q.id}`} className="field min-h-20" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} autoFocus />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-sm btn-pink" disabled={a.busy || !draft.trim()}>
          Save reply
        </button>
        {q.reply && (
          <button type="button" className="btn btn-sm" disabled={a.busy} onClick={() => void save('')}>
            Remove reply
          </button>
        )}
        <button type="button" className="btn btn-sm" onClick={onDone}>
          Cancel
        </button>
      </div>
      <ErrorText>{a.error}</ErrorText>
    </form>
  );
}

function StaffQuestion({ q, session, onPresenter }: { q: Question; session: StaffSession; onPresenter: boolean }) {
  const a = useAction();
  const [replying, setReplying] = useState(false);
  const source = sourceLabel(q);
  const setStatus = (status: QuestionStatus) => a.run(() => api(`/api/questions/${q.id}/status`, { body: { status }, token: session.token }));
  const star = (starred: boolean) => a.run(() => api(`/api/questions/${q.id}/star`, { body: { starred }, token: session.token }));
  const isPublic = q.status === 'live' || q.status === 'answered';

  return (
    <li className={`p-3 ${lineFor[q.status]} ${q.pinned ? 'bg-wash' : ''}`}>
      <div className="grid grid-cols-[1fr_auto] items-start gap-3">
        <div className="min-w-0">
          {q.pinned && <StarMark />}
          <p className={`text-lg break-words ${q.status === 'hidden' ? 'struck text-ink-2' : ''}`}>{q.text}</p>
          <p className="mt-1 text-sm text-ink-2">
            <span className="font-bold text-ink">{authorLabel(q)}</span>
            {source && ` · ${source}`} · <span className="tnum">{clock(q.createdAt)}</span>
            {q.status === 'pending' && ' · waiting for approval'}
            {onPresenter && <span className="font-bold text-pink-text"> · on the presenter screen</span>}
          </p>
        </div>
        <p className="tnum flex items-center gap-1 font-bold" title="Votes">
          <ThumbsUp size={16} aria-hidden />
          {q.votes}
          <span className="sr-only">{q.votes === 1 ? 'vote' : 'votes'}</span>
        </p>
      </div>
      {!replying && <HostReply q={q} />}
      <div className="mt-3 flex flex-wrap gap-2">
        {q.status === 'pending' && (
          <button type="button" className="btn btn-sm btn-pink" disabled={a.busy} onClick={() => void setStatus('live')}>
            <Check size={16} strokeWidth={2.5} aria-hidden />
            Approve
          </button>
        )}
        {isPublic && (
          <button type="button" className={`btn btn-sm ${q.pinned ? 'btn-yellow' : ''}`} disabled={a.busy} onClick={() => void star(!q.pinned)}>
            <Star size={16} aria-hidden />
            {q.pinned ? 'Unstar' : 'Star on presenter'}
          </button>
        )}
        {q.status === 'live' && (
          <button type="button" className="btn btn-sm" disabled={a.busy} onClick={() => void setStatus('answered')}>
            <Check size={16} aria-hidden />
            Mark answered
          </button>
        )}
        {(q.status === 'answered' || q.status === 'hidden') && (
          <button type="button" className="btn btn-sm" disabled={a.busy} onClick={() => void setStatus('live')}>
            <RotateCcw size={16} aria-hidden />
            {q.status === 'hidden' ? 'Restore' : 'Reopen'}
          </button>
        )}
        {q.status !== 'hidden' && (
          <button type="button" className="btn btn-sm" aria-expanded={replying} onClick={() => setReplying((v) => !v)}>
            <MessageSquareReply size={16} aria-hidden />
            {q.reply ? 'Edit reply' : 'Reply'}
          </button>
        )}
        {q.status !== 'hidden' && (
          <button type="button" className="btn btn-sm" disabled={a.busy} onClick={() => void setStatus('hidden')}>
            <EyeOff size={16} aria-hidden />
            Dismiss
          </button>
        )}
      </div>
      {replying && <ReplyEditor q={q} session={session} onDone={() => setReplying(false)} />}
      <ErrorText>{a.error}</ErrorText>
    </li>
  );
}

function QuestionList({ items, session, activeId, empty }: { items: Question[]; session: StaffSession; activeId: string | null; empty: string }) {
  if (!items.length) return <p className="line-hair px-3 py-4 text-sm text-ink-2">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((q) => (
        <StaffQuestion key={q.id} q={q} session={session} onPresenter={q.id === activeId} />
      ))}
    </ul>
  );
}

function PresenterControls({ session }: { session: StaffSession }) {
  const a = useAction();
  const active = session.hello.activeItem;
  const showing = active?.module === 'qa' ? (active.id === 'top' ? 'top' : 'one') : null;
  const put = (item: { module: string; id: string } | null) =>
    a.run(() => api(`/api/events/${session.eventId}/active`, { method: 'PUT', body: item, token: session.token }));
  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`btn btn-sm ${showing === 'top' ? 'btn-yellow' : ''}`} aria-pressed={showing === 'top'} disabled={a.busy} onClick={() => void put({ module: 'qa', id: 'top' })}>
          <MonitorPlay size={16} aria-hidden />
          Show top 5 on presenter
        </button>
        {showing && (
          <button type="button" className="btn btn-sm" disabled={a.busy} onClick={() => void put(null)}>
            <MonitorX size={16} aria-hidden />
            Take Q&amp;A off presenter
          </button>
        )}
      </div>
      <p className="text-sm text-ink-2">
        {showing === 'top' ? 'The presenter shows the five most voted questions.' : showing === 'one' ? 'The presenter shows the starred question.' : 'Star a question to put it on the presenter screen.'}
      </p>
      <ErrorText>{a.error}</ErrorText>
    </div>
  );
}

function QaTab({ session }: { session: StaffSession }) {
  const questions = useAllQuestions(session);
  const [filter, setFilter] = useState<Filter>('open');
  const [sort, setSort] = useState<QaSort>('popular');
  const moderation = session.hello.settings.qaModeration;
  const active = session.hello.activeItem;
  const activeId = active?.module === 'qa' && active.id !== 'top' ? active.id : null;

  const by = (s: QuestionStatus) => questions.filter((q) => q.status === s);
  // The queue reads oldest first, like a ticket roll.
  const pending = by('pending').sort((a, b) => a.createdAt - b.createdAt);
  const live = sortQuestions(by('live'), sort);
  const filters: [Filter, string, number][] = [
    ['open', moderation ? 'Queue and live' : 'Live', pending.length + live.length],
    ['answered', 'Answered', by('answered').length],
    ['hidden', 'Dismissed', by('hidden').length],
  ];

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h2 className="display text-[clamp(2rem,4vw,3.5rem)]">
          <Riso>Q&amp;A</Riso>
        </h2>
        <PresenterControls session={session} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Question filters" className="flex flex-wrap gap-2">
          {filters.map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              aria-current={filter === id ? 'page' : undefined}
              onClick={() => setFilter(id)}
              className={`flex items-center gap-2 px-3 py-1.5 text-sm font-bold ${filter === id ? 'line-live bg-yellow text-on-ink' : 'line-hair'}`}
            >
              {label}
              <span className="tnum">{n}</span>
            </button>
          ))}
        </nav>
        {filter === 'open' && <SortToggle sort={sort} onChange={setSort} />}
      </div>

      {filter === 'open' && (
        <>
          {(moderation || pending.length > 0) && (
            <section aria-labelledby="qa-queue" className="flex flex-col gap-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 id="qa-queue" className="text-lg font-bold">
                  Waiting for approval
                </h3>
                <span className="tnum text-sm font-bold">{pending.length}</span>
              </div>
              <QuestionList items={pending} session={session} activeId={activeId} empty="Nothing waiting. New questions land here first while approval is on." />
            </section>
          )}
          <section aria-labelledby="qa-live" className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 id="qa-live" className="text-lg font-bold">
                Live
              </h3>
              <span className="tnum text-sm font-bold">{live.length}</span>
            </div>
            <QuestionList
              items={live}
              session={session}
              activeId={activeId}
              empty={
                session.hello.settings.chatToQa
                  ? 'No live questions yet. They come from the audience page and from chat messages that start with “Q:” or end with “?”.'
                  : 'No live questions yet. The audience asks on their phones with the event code.'
              }
            />
          </section>
        </>
      )}
      {filter === 'answered' && (
        <QuestionList items={sortQuestions(by('answered'), 'recent')} session={session} activeId={activeId} empty="No answered questions yet." />
      )}
      {filter === 'hidden' && (
        <QuestionList items={sortQuestions(by('hidden'), 'recent')} session={session} activeId={activeId} empty="Nothing dismissed." />
      )}
    </div>
  );
}

export const qaAdminTab: AdminTab = { id: 'qa', label: 'Q&A', icon: MessagesSquare, order: 20, Component: QaTab };
