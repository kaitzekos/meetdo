import type { QuizSummary } from '@meetdo/shared';
import { Plus, Timer } from 'lucide-react';
import { useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { Riso } from '../../components/Riso';
import { api } from '../../lib/api';
import { useAction } from '../../lib/useAction';
import type { AdminTab, StaffSession } from '../../modules/types';
import { HostPanel, QuizStamp } from './HostPanel';
import { useQuizHost, useQuizzes } from './hooks';
import { QuizEditor } from './QuizEditor';

function NewQuiz({ session, onCreated, onCancel }: { session: StaffSession; onCreated(id: string): void; onCancel?: () => void }) {
  const a = useAction();
  const [title, setTitle] = useState('');
  return (
    <form
      className="ticket flex max-w-2xl flex-col gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void a.run(async () => {
          const q = await api<QuizSummary>(`/api/events/${session.eventId}/quizzes`, { body: { title: title.trim() }, token: session.token });
          onCreated(q.id);
        });
      }}
    >
      <h2 className="display text-3xl">New quiz</h2>
      <div>
        <label className="label" htmlFor="nq-title">
          Title
        </label>
        <input id="nq-title" className="field" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required placeholder="Friday warm-up" autoFocus />
        <p className="mt-1 text-sm text-ink-2">Add the questions next. Players race the clock: faster correct answers score more.</p>
      </div>
      <div className="flex gap-2">
        <button type="submit" className="btn btn-pink" disabled={a.busy || !title.trim()}>
          {a.busy ? 'Creating…' : 'Create quiz'}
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

function QuizView({ session, quiz, onDeleted }: { session: StaffSession; quiz: QuizSummary; onDeleted(): void }) {
  const { data, error, setDetail } = useQuizHost(session, quiz.id);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="display text-[clamp(2rem,4vw,3.5rem)]">
          <Riso>{quiz.title}</Riso>
        </h2>
        <QuizStamp state={quiz.state} />
      </div>
      <ErrorText>{error}</ErrorText>
      {!data ? (
        !error && <p className="line-pending px-4 py-6 text-ink-2">Loading the quiz…</p>
      ) : data.detail.state === 'draft' ? (
        <QuizEditor session={session} detail={data.detail} onSaved={setDetail} onDeleted={onDeleted} />
      ) : (
        <HostPanel session={session} detail={data.detail} live={data.live} offset={data.offset} />
      )}
    </div>
  );
}

function QuizTab({ session }: { session: StaffSession }) {
  const quizzes = useQuizzes(session);
  const [picked, setPicked] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Follow the running quiz by default; otherwise the newest.
  const selected =
    picked && quizzes.some((q) => q.id === picked)
      ? picked
      : (quizzes.find((q) => q.state !== 'draft' && q.state !== 'finished')?.id ?? quizzes[quizzes.length - 1]?.id ?? null);
  const quiz = quizzes.find((q) => q.id === selected) ?? null;

  return (
    <div className="flex flex-col gap-6">
      {quizzes.length > 0 && (
        <nav aria-label="Quizzes" className="flex flex-wrap items-center gap-2">
          {quizzes.map((q) => {
            const running = q.state !== 'draft' && q.state !== 'finished';
            return (
              <button
                key={q.id}
                type="button"
                aria-current={q.id === selected ? 'page' : undefined}
                onClick={() => {
                  setPicked(q.id);
                  setCreating(false);
                }}
                className={`flex items-center gap-2 px-3 py-1.5 text-sm font-bold ${q.id === selected && !creating ? 'line-live bg-yellow text-on-ink' : running ? 'line-live' : 'line-hair'}`}
              >
                {running && <span aria-hidden className="size-2 bg-pink" />}
                <span>{q.title}</span>
                <span className="tnum font-normal">{q.questionCount}</span>
                <span className="sr-only">questions</span>
              </button>
            );
          })}
          <button type="button" className="btn btn-sm" onClick={() => setCreating(true)} aria-pressed={creating}>
            <Plus size={16} aria-hidden />
            New quiz
          </button>
        </nav>
      )}
      {creating || !quizzes.length ? (
        <NewQuiz
          session={session}
          onCreated={(id) => {
            setPicked(id);
            setCreating(false);
          }}
          onCancel={quizzes.length ? () => setCreating(false) : undefined}
        />
      ) : quiz ? (
        <QuizView key={quiz.id} session={session} quiz={quiz} onDeleted={() => setPicked(null)} />
      ) : null}
    </div>
  );
}

export const quizAdminTab: AdminTab = { id: 'quiz', label: 'Quiz', icon: Timer, order: 40, Component: QuizTab };
