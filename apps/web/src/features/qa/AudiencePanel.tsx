import type { Question } from '@meetdo/shared';
import { Check, Send, ThumbsUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { useAnnouncer, useThrottledSummary } from '../../components/LiveRegion';
import type { AudienceSession } from '../../modules/types';
import {
  authorLabel,
  sortQuestions,
  sourceLabel,
  usePublicQuestions,
  useVoted,
  type QaSort,
} from './hooks';
import { HostReply, SortToggle, StarMark } from './parts';

const MAX = 500;
type Ack = { ok: boolean; error?: string; status?: string; voted?: boolean };

function QuestionItem({
  q,
  voted,
  onVote,
  busy,
}: {
  q: Question;
  voted: boolean;
  onVote(): void;
  busy: boolean;
}) {
  const answered = q.status === 'answered';
  const source = sourceLabel(q);
  return (
    <li
      className={`grid grid-cols-[1fr_auto] items-start gap-3 p-3 ${q.pinned ? 'line-live bg-wash' : answered ? 'line-hair' : 'line-live'}`}
    >
      <div className="min-w-0">
        {q.pinned && <StarMark />}
        <p className="text-lg break-words">{q.text}</p>
        <p className="mt-1 text-sm text-ink-2">
          {authorLabel(q)}
          {source && ` · ${source}`}
        </p>
        <HostReply q={q} />
      </div>
      {answered ? (
        <p className="flex min-h-11 min-w-14 flex-col items-center justify-center text-sm text-ink-2">
          <span className="tnum font-bold text-ink">{q.votes}</span>
          <span className="sr-only">votes</span>
        </p>
      ) : (
        <button
          type="button"
          className={`btn min-w-14 flex-col gap-0.5 px-2 ${voted ? 'btn-pink' : ''}`}
          aria-pressed={voted}
          aria-label={`Upvote, ${q.votes} ${q.votes === 1 ? 'vote' : 'votes'}`}
          aria-disabled={busy}
          onClick={onVote}
        >
          <ThumbsUp size={18} strokeWidth={2.25} aria-hidden />
          <span className="tnum">{q.votes}</span>
        </button>
      )}
    </li>
  );
}

export function QaAudience({ session }: { session: AudienceSession }) {
  const questions = usePublicQuestions(session);
  const [voted, setVoted] = useVoted(session);
  const [sort, setSort] = useState<QaSort>('popular');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [voting, setVoting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ key: number; pending: boolean } | null>(null);
  const socket = session.live.socket;
  const field = useRef<HTMLTextAreaElement>(null);
  const live = useAnnouncer();
  const news = useAnnouncer();

  const open = sortQuestions(
    questions.filter((q) => q.status === 'live'),
    sort,
  );
  const answered = sortQuestions(
    questions.filter((q) => q.status === 'answered'),
    'recent',
  );
  // New questions arrive silently; sum them up now and then instead of reading each one.
  useThrottledSummary(
    `${open.length} ${open.length === 1 ? 'question' : 'questions'} in the list.`,
    news.say,
  );

  const vote = (q: Question) => {
    if (!socket || voting === q.id) return;
    setVoting(q.id);
    setError(null);
    socket.timeout(8000).emit('qa:vote', { questionId: q.id }, (err: Error | null, res?: Ack) => {
      setVoting(null);
      if (err) return setError('No answer from the server. Check your connection and vote again.');
      if (!res?.ok) return setError(res?.error ?? 'Your vote did not go through. Try again.');
      setVoted((v) =>
        res.voted ? [...v.filter((id) => id !== q.id), q.id] : v.filter((id) => id !== q.id),
      );
    });
  };

  return (
    <section className="flex flex-col gap-4" aria-labelledby="qa-title">
      <h2 id="qa-title" className="display text-[clamp(2rem,9vw,3rem)]">
        Questions
      </h2>

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const value = text.trim();
          if (!value || busy || !socket) return;
          setBusy(true);
          setError(null);
          socket
            .timeout(8000)
            .emit(
              'qa:ask',
              { text: value, name: session.name || undefined },
              (err: Error | null, res?: Ack) => {
                setBusy(false);
                if (err)
                  return setError(
                    'No answer from the server. Check your connection and send again.',
                  );
                if (!res?.ok)
                  return setError(res?.error ?? 'Your question did not go through. Try again.');
                setText('');
                setSent((s) => ({ key: (s?.key ?? 0) + 1, pending: res.status === 'pending' }));
                live.say(
                  res.status === 'pending'
                    ? 'Sent. A host checks questions before they show here.'
                    : 'Your question is up. Others can vote for it now.',
                );
                // The ask button turns off with the box empty; keep focus in the box.
                field.current?.focus();
              },
            );
        }}
      >
        <label htmlFor="qa-text" className="text-lg font-bold">
          Ask a question
        </label>
        <textarea
          ref={field}
          id="qa-text"
          className="field min-h-24 text-lg"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX}
          aria-describedby={error ? 'qa-as qa-error' : 'qa-as'}
          aria-invalid={Boolean(error) || undefined}
        />
        <div className="flex items-start justify-between gap-3">
          <p id="qa-as" className="text-sm text-ink-2">
            {session.name ? (
              <>
                Asking as <strong className="text-ink">{session.name}</strong>
              </>
            ) : (
              'Asking anonymously. Add your name above to show it.'
            )}
            {text.length > MAX - 80 && <span className="tnum"> · {MAX - text.length} left</span>}
          </p>
          <button
            type="submit"
            className="btn btn-pink shrink-0"
            disabled={!text.trim()}
            aria-disabled={busy}
          >
            <Send size={18} strokeWidth={2.25} aria-hidden />
            {busy ? 'Sending…' : 'Ask'}
          </button>
        </div>
        <ErrorText id="qa-error">{error}</ErrorText>
        {sent && (
          <p
            key={sent.key}
            className={`ink-stamp px-4 py-3 ${sent.pending ? 'line-pending' : 'line-live bg-wash'}`}
          >
            {sent.pending
              ? 'Sent. A host checks questions before they show here.'
              : 'Your question is up. Others can vote for it now.'}
          </p>
        )}
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-2">
          <span className="tnum font-bold text-ink">{open.length}</span>{' '}
          {open.length === 1 ? 'question' : 'questions'}
        </p>
        <SortToggle sort={sort} onChange={setSort} touch />
      </div>
      {open.length ? (
        <ul className="flex flex-col gap-2">
          {open.map((q) => (
            <QuestionItem
              key={q.id}
              q={q}
              voted={voted.includes(q.id)}
              busy={voting === q.id}
              onVote={() => vote(q)}
            />
          ))}
        </ul>
      ) : (
        <p className="line-pending px-4 py-6 text-center text-ink-2">
          No questions yet. Ask the first one.
        </p>
      )}

      {answered.length > 0 && (
        <>
          <h3 className="mt-2 flex items-center gap-2 text-lg font-bold">
            <Check size={18} strokeWidth={2.5} aria-hidden />
            Answered
          </h3>
          <ul className="flex flex-col gap-2">
            {answered.map((q) => (
              <QuestionItem
                key={q.id}
                q={q}
                voted={voted.includes(q.id)}
                busy={false}
                onVote={() => {}}
              />
            ))}
          </ul>
        </>
      )}
      {live.region}
      {news.region}
    </section>
  );
}
