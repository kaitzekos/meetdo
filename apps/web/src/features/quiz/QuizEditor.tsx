import { quizSaveSchema, type QuizDetail, type QuizQuestion } from '@meetdo/shared';
import { ArrowDown, ArrowUp, Play, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { api } from '../../lib/api';
import { useKeyedState } from '../../lib/keyedState';
import { useAction } from '../../lib/useAction';
import type { StaffSession } from '../../modules/types';
import { INKS, LETTERS } from './hooks';

const blank = (): QuizQuestion => ({ text: '', options: ['', ''], correctIndex: 0, timeLimitS: 20, multiplier: 1 });
const TIME_LIMITS = [5, 10, 15, 20, 30, 45, 60, 90, 120];

function QuestionCard({
  q,
  i,
  count,
  update,
  move,
  remove,
}: {
  q: QuizQuestion;
  i: number;
  count: number;
  update(patch: Partial<QuizQuestion>): void;
  move(by: -1 | 1): void;
  remove(): void;
}) {
  const id = `q${i}`;
  const setOption = (j: number, value: string) => update({ options: q.options.map((o, k) => (k === j ? value : o)) });
  const dropOption = (j: number) =>
    update({
      options: q.options.filter((_, k) => k !== j),
      correctIndex: j === q.correctIndex ? 0 : j < q.correctIndex ? q.correctIndex - 1 : q.correctIndex,
    });
  return (
    <li className="ticket flex flex-col gap-4 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-bold">Question {i + 1}</h3>
        <div className="flex gap-1">
          <button type="button" className="btn btn-sm" onClick={() => move(-1)} disabled={i === 0} aria-label={`Move question ${i + 1} up`}>
            <ArrowUp size={16} aria-hidden />
          </button>
          <button type="button" className="btn btn-sm" onClick={() => move(1)} disabled={i === count - 1} aria-label={`Move question ${i + 1} down`}>
            <ArrowDown size={16} aria-hidden />
          </button>
          <button type="button" className="btn btn-sm" onClick={remove} aria-label={`Delete question ${i + 1}`}>
            <Trash2 size={16} aria-hidden />
          </button>
        </div>
      </div>
      <div>
        <label className="label" htmlFor={`${id}-text`}>
          Question
        </label>
        <textarea id={`${id}-text`} className="field min-h-20" value={q.text} maxLength={300} onChange={(e) => update({ text: e.target.value })} />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="label">Options. Pick the correct one.</legend>
        {q.options.map((o, j) => (
          <div key={j} className="flex items-center gap-2">
            <input
              type="radio"
              name={`${id}-correct`}
              className="size-5 shrink-0 accent-[var(--pink-text)]"
              checked={q.correctIndex === j}
              onChange={() => update({ correctIndex: j })}
              aria-label={`${LETTERS[j]} is correct`}
            />
            <span className={`display grid size-10 shrink-0 place-items-center text-xl ${INKS[j]}`} style={{ fontStretch: '100%' }} aria-hidden>
              {LETTERS[j]}
            </span>
            <input className="field" value={o} maxLength={120} onChange={(e) => setOption(j, e.target.value)} aria-label={`Option ${LETTERS[j]}`} />
            <button type="button" className="btn btn-sm" onClick={() => dropOption(j)} disabled={q.options.length <= 2} aria-label={`Remove option ${LETTERS[j]}`}>
              <X size={16} aria-hidden />
            </button>
          </div>
        ))}
        {q.options.length < 6 && (
          <button type="button" className="btn btn-sm self-start" onClick={() => update({ options: [...q.options, ''] })}>
            <Plus size={16} aria-hidden />
            Add option
          </button>
        )}
      </fieldset>
      <div className="flex flex-wrap gap-4">
        <div>
          <label className="label" htmlFor={`${id}-time`}>
            Time limit
          </label>
          <select id={`${id}-time`} className="field w-auto" value={q.timeLimitS} onChange={(e) => update({ timeLimitS: Number(e.target.value) })}>
            {TIME_LIMITS.map((s) => (
              <option key={s} value={s}>
                {s} seconds
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`${id}-points`}>
            Points
          </label>
          <select id={`${id}-points`} className="field w-auto" value={q.multiplier} onChange={(e) => update({ multiplier: Number(e.target.value) })}>
            <option value={1}>Standard</option>
            <option value={2}>Double</option>
          </select>
        </div>
      </div>
    </li>
  );
}

/** Build the quiz while it is a draft. Questions save as one list; the lobby opens from here. */
export function QuizEditor({ session, detail, onSaved, onDeleted }: { session: StaffSession; detail: QuizDetail; onSaved(d: QuizDetail): void; onDeleted(): void }) {
  const [title, setTitle] = useKeyedState(detail.title, detail);
  const [questions, setQuestions] = useKeyedState<QuizQuestion[]>(detail.questions.length ? detail.questions : [blank()], detail);
  const [dirty, setDirty] = useKeyedState(false, detail);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const a = useAction();

  const edit = (next: (qs: QuizQuestion[]) => QuizQuestion[]) => {
    setQuestions(next);
    setDirty(true);
  };
  const save = () => {
    const parsed = quizSaveSchema.safeParse({ title, questions });
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      const n = typeof issue.path[1] === 'number' ? `Question ${issue.path[1] + 1}: ` : '';
      a.setError(issue.path[0] === 'title' ? 'Give the quiz a title.' : `${n}${issue.message}`);
      return;
    }
    void a.run(async () => onSaved(await api<QuizDetail>(`/api/quizzes/${detail.id}`, { method: 'PUT', body: parsed.data, token: session.token })));
  };
  const control = (action: 'lobby') => a.run(() => api(`/api/quizzes/${detail.id}/control`, { body: { action }, token: session.token }));

  return (
    <form
      className="flex max-w-3xl flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div>
        <label className="label" htmlFor="quiz-title">
          Quiz title
        </label>
        <input
          id="quiz-title"
          className="field text-xl font-bold"
          value={title}
          maxLength={120}
          onChange={(e) => {
            setTitle(e.target.value);
            setDirty(true);
          }}
        />
      </div>
      <ol className="flex flex-col gap-4">
        {questions.map((q, i) => (
          <QuestionCard
            key={i}
            q={q}
            i={i}
            count={questions.length}
            update={(patch) => edit((qs) => qs.map((x, j) => (j === i ? { ...x, ...patch } : x)))}
            move={(by) =>
              edit((qs) => {
                const next = [...qs];
                [next[i], next[i + by]] = [next[i + by]!, next[i]!];
                return next;
              })
            }
            remove={() => edit((qs) => qs.filter((_, j) => j !== i))}
          />
        ))}
      </ol>
      <button type="button" className="btn self-start" onClick={() => edit((qs) => [...qs, blank()])}>
        <Plus size={18} aria-hidden />
        Add question
      </button>

      <div className="perf sticky bottom-0 flex flex-wrap items-center gap-2 bg-paper py-3">
        <button type="submit" className="btn btn-pink" disabled={a.busy || !dirty}>
          {a.busy ? 'Saving…' : dirty ? 'Save quiz' : 'Saved'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={a.busy || dirty || !detail.questions.length}
          onClick={() => control('lobby')}
          title={dirty ? 'Save your changes first' : undefined}
        >
          <Play size={18} aria-hidden />
          Open lobby
        </button>
        <span className="text-sm text-ink-2">{dirty ? 'Unsaved changes. Save before you open the lobby.' : 'Opening the lobby puts the quiz on the presenter screen.'}</span>
        <button
          type="button"
          className={`btn btn-sm ml-auto ${confirmDelete ? 'btn-yellow' : ''}`}
          disabled={a.busy}
          onClick={() => {
            if (!confirmDelete) {
              setConfirmDelete(true);
              setTimeout(() => setConfirmDelete(false), 5000);
              return;
            }
            void a.run(async () => {
              await api(`/api/quizzes/${detail.id}`, { method: 'DELETE', token: session.token });
              onDeleted();
            });
          }}
        >
          <Trash2 size={16} aria-hidden />
          {confirmDelete ? 'Press again to delete' : 'Delete quiz'}
        </button>
      </div>
      <ErrorText>{a.error}</ErrorText>
    </form>
  );
}
