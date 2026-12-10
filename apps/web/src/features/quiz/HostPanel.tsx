import type { QuizAction, QuizDetail, QuizPublic, QuizState } from '@meetdo/shared';
import {
  Flag,
  ListOrdered,
  MonitorUp,
  Play,
  RotateCcw,
  SkipForward,
  Square,
  Trash2,
} from 'lucide-react';
import { ConfirmButton } from '../../components/ConfirmButton';
import { ErrorText } from '../../components/ErrorText';
import { InkBars } from '../../components/InkBars';
import { api } from '../../lib/api';
import { isOnPresenter, showOnPresenter } from '../../lib/presenter';
import { useAction } from '../../lib/useAction';
import { useRefocus } from '../../lib/useRefocus';
import type { StaffSession } from '../../modules/types';
import { Countdown, OptionTile } from './parts';

export const stateLabel: Record<QuizState, string> = {
  draft: 'Draft',
  lobby: 'Lobby open',
  question: 'Question live',
  reveal: 'Answer shown',
  leaderboard: 'Leaderboard',
  finished: 'Finished',
};

export function QuizStamp({ state }: { state: QuizState }) {
  const cls =
    state === 'question'
      ? 'line-live bg-pink text-on-ink'
      : state === 'draft'
        ? 'line-pending'
        : state === 'finished'
          ? 'line-live bg-ink text-paper'
          : 'line-live';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-sm font-extrabold tracking-wide uppercase ${cls}`}
    >
      {stateLabel[state]}
    </span>
  );
}

/** What the room sees right now, with the correct answer marked for the host. */
function NowShowing({
  detail,
  live,
  offset,
}: {
  detail: QuizDetail;
  live: QuizPublic;
  offset: number;
}) {
  const q = detail.questions[live.index];
  const next = detail.questions[live.index + 1];
  const rows = (
    live.state === 'finished' ? (live.final ?? []) : (live.leaderboard?.current ?? [])
  ).map((r) => ({ id: r.nickname, name: r.nickname, count: r.score }));

  return (
    <div className="flex flex-col gap-5">
      <dl className="perf flex flex-wrap gap-x-6 gap-y-1 border-b-2 border-rule py-2">
        <div className="flex items-baseline gap-1.5">
          <dt className="order-2 text-sm text-ink-2">players</dt>
          <dd className="tnum order-1 text-2xl font-extrabold">{live.playerCount}</dd>
        </div>
        {live.answered !== undefined && (
          <div className="flex items-baseline gap-1.5">
            <dt className="order-2 text-sm text-ink-2">answered</dt>
            <dd className="tnum order-1 text-2xl font-extrabold">{live.answered}</dd>
          </div>
        )}
        {live.index >= 0 && (
          <div className="flex items-baseline gap-1.5">
            <dt className="order-2 text-sm text-ink-2">of {live.questionCount}</dt>
            <dd className="tnum order-1 text-2xl font-extrabold">Q{live.index + 1}</dd>
          </div>
        )}
      </dl>

      {live.state === 'lobby' &&
        (live.players?.length ? (
          <ul className="flex flex-wrap gap-2" aria-label="Players">
            {live.players.map((n) => (
              <li key={n} className="line-hair px-2 py-0.5 font-bold">
                {n}
              </li>
            ))}
          </ul>
        ) : (
          <p className="line-pending px-4 py-6 text-center text-ink-2">
            Waiting for players to join from their phones.
          </p>
        ))}

      {q && live.question && (live.state === 'question' || live.state === 'reveal') && (
        <div className="flex flex-col gap-3">
          {live.state === 'question' && (
            <Countdown
              key={live.question.endsAt}
              endsAt={live.question.endsAt}
              limitS={q.timeLimitS}
              offset={offset}
              size="panel"
            />
          )}
          <p className="text-xl font-bold">{q.text}</p>
          <ol className="grid gap-2 sm:grid-cols-2">
            {q.options.map((o, i) => (
              <li key={i}>
                <OptionTile
                  index={i}
                  text={o}
                  size="panel"
                  result={i === q.correctIndex ? 'correct' : live.reveal ? 'wrong' : undefined}
                  count={live.reveal?.counts[i]}
                />
              </li>
            ))}
          </ol>
        </div>
      )}

      {(live.state === 'leaderboard' || live.state === 'finished') && (
        <InkBars rows={rows} showRank emptyText="No one played." />
      )}

      {next && live.state !== 'finished' && (
        <p className="text-sm text-ink-2">
          Up next: <span className="font-bold text-ink">{next.text}</span>
        </p>
      )}
    </div>
  );
}

export function HostPanel({
  session,
  detail,
  live,
  offset,
}: {
  session: StaffSession;
  detail: QuizDetail;
  live: QuizPublic;
  offset: number;
}) {
  const a = useAction();
  // Every step swaps the host buttons, so focus moves to the new first one (or the controls box when none are left).
  const { ref: focusRef, arm: armFocus } = useRefocus<HTMLElement>(`${live.state}:${live.index}`);
  const act = (action: QuizAction) => {
    armFocus();
    return a.run(() =>
      api(`/api/quizzes/${detail.id}/control`, { body: { action }, token: session.token }),
    );
  };
  const onPresenter = isOnPresenter(session, 'quiz', detail.id);
  const last = live.index + 1 >= live.questionCount;
  const s = live.state;
  const nextButton = (primary: boolean) =>
    last ? (
      <button
        type="button"
        className={`btn ${primary ? 'btn-pink' : ''}`}
        aria-disabled={a.busy}
        onClick={() => act('finish')}
      >
        <Flag size={18} aria-hidden />
        Finish and show podium
      </button>
    ) : (
      <button
        type="button"
        className={`btn ${primary ? 'btn-pink' : ''}`}
        aria-disabled={a.busy}
        onClick={() => act('next')}
      >
        <SkipForward size={18} aria-hidden />
        Next question
      </button>
    );

  return (
    <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
      <section className="min-w-0" aria-label="Now on screen">
        <NowShowing detail={detail} live={live} offset={offset} />
      </section>
      <aside className="flex min-w-0 flex-col gap-4">
        <section
          className="ticket p-4"
          aria-labelledby="quiz-controls"
          ref={focusRef}
          tabIndex={-1}
        >
          <h3 id="quiz-controls" className="mb-3 text-lg font-bold">
            Host controls
          </h3>
          <div className="flex flex-wrap gap-2">
            {s === 'lobby' && (
              <button
                type="button"
                className="btn btn-pink"
                aria-disabled={a.busy}
                onClick={() => act('next')}
              >
                <Play size={18} aria-hidden />
                Start first question
              </button>
            )}
            {s === 'question' && (
              <button
                type="button"
                className="btn btn-pink"
                aria-disabled={a.busy}
                onClick={() => act('end')}
              >
                <Square size={16} aria-hidden />
                End question now
              </button>
            )}
            {s === 'reveal' && (
              <>
                <button
                  type="button"
                  className="btn btn-pink"
                  aria-disabled={a.busy}
                  onClick={() => act('leaderboard')}
                >
                  <ListOrdered size={18} aria-hidden />
                  Show leaderboard
                </button>
                {nextButton(false)}
              </>
            )}
            {s === 'leaderboard' && nextButton(true)}
          </div>
          <p className="mt-3 text-sm text-ink-2">
            {s === 'lobby'
              ? 'Players join from the audience page with a nickname. Start when the room is ready.'
              : s === 'question'
                ? 'Answers lock when time runs out, then the answer shows on its own.'
                : s === 'reveal'
                  ? 'The room sees the answer and how everyone voted.'
                  : s === 'leaderboard'
                    ? 'The room sees the top of the table.'
                    : 'The podium is on screen. Run it again to clear players and answers.'}
          </p>
          <ErrorText>{a.error}</ErrorText>
        </section>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`btn btn-sm ${onPresenter ? 'bg-yellow text-on-ink' : ''}`}
            aria-disabled={a.busy || onPresenter}
            onClick={() =>
              !onPresenter &&
              void a.run(() => showOnPresenter(session, { module: 'quiz', id: detail.id }))
            }
          >
            <MonitorUp size={16} aria-hidden />
            {onPresenter ? 'On the presenter screen' : 'Show on presenter'}
          </button>
          {s !== 'finished' && (
            <ConfirmButton
              label="Finish now"
              confirm="Press again to finish"
              icon={<Flag size={16} aria-hidden />}
              busy={a.busy}
              onConfirm={() => act('finish')}
            />
          )}
          <ConfirmButton
            label={s === 'finished' ? 'Run again' : 'Back to editing'}
            confirm="Press again: clears players and scores"
            icon={<RotateCcw size={16} aria-hidden />}
            busy={a.busy}
            onConfirm={() => act('reset')}
          />
          {s === 'finished' && <DeleteButton session={session} quizId={detail.id} />}
        </div>
      </aside>
    </div>
  );
}

function DeleteButton({ session, quizId }: { session: StaffSession; quizId: string }) {
  const a = useAction();
  return (
    <>
      <ConfirmButton
        label="Delete quiz"
        confirm="Press again to delete"
        icon={<Trash2 size={16} aria-hidden />}
        busy={a.busy}
        onConfirm={() =>
          a.run(() => api(`/api/quizzes/${quizId}`, { method: 'DELETE', token: session.token }))
        }
      />
      <ErrorText>{a.error}</ErrorText>
    </>
  );
}
