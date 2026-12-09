import type { QuizMe, QuizPublic } from '@meetdo/shared';
import { Check, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { useAnnouncer } from '../../components/LiveRegion';
import { fellToPage } from '../../lib/useRefocus';
import type { AudienceSession } from '../../modules/types';
import { LETTERS, ordinal, useQuiz, useTimeLeft } from './hooks';
import { Countdown, OptionTile } from './parts';

type Reply = { ok: boolean; error?: string; me?: QuizMe };
const offline = 'No answer from the server. Check your connection and try again.';

function JoinForm({
  session,
  quiz,
  onJoined,
}: {
  session: AudienceSession;
  quiz: QuizPublic;
  onJoined(me: QuizMe): void;
}) {
  const [nickname, setNickname] = useState(session.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const value = nickname.trim();
        if (!value || busy || !session.live.socket) return;
        setBusy(true);
        setError(null);
        session.live.socket
          .timeout(8000)
          .emit(
            'quiz:join',
            { quizId: quiz.id, nickname: value },
            (err: Error | null, res?: Reply) => {
              setBusy(false);
              if (err) return setError(offline);
              if (!res?.ok || !res.me)
                return setError(res?.error ?? 'That did not go through. Try again.');
              onJoined(res.me);
            },
          );
      }}
    >
      <label htmlFor="quiz-nickname" className="text-lg font-bold">
        Pick a nickname to play
      </label>
      <div className="flex gap-2">
        <input
          id="quiz-nickname"
          className="field min-h-14 text-xl"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          maxLength={24}
          autoComplete="nickname"
          enterKeyHint="go"
          aria-describedby={error ? 'quiz-nickname-hint quiz-nickname-error' : 'quiz-nickname-hint'}
          aria-invalid={Boolean(error) || undefined}
        />
        <button
          type="submit"
          className="btn btn-pink min-h-14 shrink-0 px-5"
          disabled={!nickname.trim()}
          aria-disabled={busy}
        >
          {busy ? 'Joining…' : 'Join'}
        </button>
      </div>
      <p id="quiz-nickname-hint" className="text-sm text-ink-2">
        It shows on the big screen if you make the leaderboard.
      </p>
      <ErrorText id="quiz-nickname-error">{error}</ErrorText>
    </form>
  );
}

/** Which spoken time warning is due: 10 and 5 seconds left, then time's up. Null before that, or once answered. */
const warningAt = (left: number | null, answered: boolean) => {
  if (left === null || answered) return null;
  const secs = Math.ceil(left / 1000);
  return secs <= 0 ? 0 : secs <= 5 ? 5 : secs <= 10 ? 10 : null;
};

function Answering({
  session,
  quiz,
  me,
  offset,
  setMe,
  say,
}: {
  session: AudienceSession;
  quiz: QuizPublic;
  me: QuizMe;
  offset: number;
  setMe(me: QuizMe): void;
  say(text: string): void;
}) {
  const q = quiz.question!;
  const left = useTimeLeft(q.endsAt, offset);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timeUp = left === 0;
  const status = useRef<HTMLParagraphElement>(null);

  // The countdown stays silent; only these few moments are read out. Nothing for a mark already passed on arrival.
  const warning = warningAt(left, Boolean(me.answer));
  const lastWarning = useRef(warning);
  useEffect(() => {
    if (warning === lastWarning.current) return;
    lastWarning.current = warning;
    if (warning === 0) say('Time’s up.');
    else if (warning !== null && q.timeLimitS > warning) say(`${warning} seconds left.`);
  }, [warning, q.timeLimitS, say]);

  // Answering or running out of time replaces the options; keep focus on the message that took their place.
  const answered = Boolean(me.answer);
  useEffect(() => {
    if ((answered || timeUp) && fellToPage()) status.current?.focus();
  }, [answered, timeUp]);

  const send = (option: number) => {
    if (busy || !session.live.socket) return;
    setBusy(true);
    setError(null);
    session.live.socket
      .timeout(5000)
      .emit(
        'quiz:answer',
        { quizId: quiz.id, index: quiz.index, option },
        (err: Error | null, res?: Reply) => {
          setBusy(false);
          if (err) return setError(offline);
          if (!res?.ok) return setError(res?.error ?? 'That did not go through.');
          setMe({ ...me, answer: { option, points: null, correct: null } });
          say(
            `Answer locked in: ${LETTERS[option]}, ${q.options[option]}. Results show when time is up.`,
          );
        },
      );
  };

  return (
    <div className="flex flex-col gap-4">
      <Countdown endsAt={q.endsAt} limitS={q.timeLimitS} offset={offset} size="phone" />
      <h3 className="text-2xl font-bold" tabIndex={-1} data-quiz-focus>
        {q.text}
      </h3>
      {me.answer ? (
        <p ref={status} tabIndex={-1} className="ink-stamp line-live bg-wash px-4 py-3 text-lg">
          Answer locked in: <strong>{LETTERS[me.answer.option]}</strong>{' '}
          {q.options[me.answer.option]}
          <span className="mt-1 block text-sm text-ink-2">Results show when time is up.</span>
        </p>
      ) : timeUp ? (
        <p ref={status} tabIndex={-1} className="line-pending p-4 text-lg">
          Time’s up.
        </p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Answers">
          {q.options.map((o, i) => (
            <li key={i}>
              <button
                type="button"
                className="block w-full text-left aria-disabled:opacity-60"
                aria-disabled={busy}
                onClick={() => send(i)}
              >
                <OptionTile index={i} text={o} size="phone" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

function Result({ quiz, me }: { quiz: QuizPublic; me: QuizMe }) {
  const q = quiz.question!;
  const correct = quiz.reveal?.correctIndex ?? 0;
  const a = me.answer;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xl font-bold">{q.text}</p>
      {a && a.correct === null ? (
        <p className="line-pending px-4 py-3 text-lg" tabIndex={-1} data-quiz-focus>
          Checking your answer…
        </p>
      ) : a?.correct ? (
        <p
          className="ink-stamp line-live flex items-center gap-3 bg-yellow px-4 py-3 text-on-ink"
          tabIndex={-1}
          data-quiz-focus
        >
          <Check size={32} strokeWidth={3} aria-hidden />
          <span className="flex flex-col">
            <span className="display text-3xl">Correct</span>
            <span className="tnum text-lg font-bold">+{a.points ?? 0} points</span>
          </span>
        </p>
      ) : (
        <p
          className="ink-stamp line-pending flex items-center gap-3 px-4 py-3"
          tabIndex={-1}
          data-quiz-focus
        >
          <X size={32} strokeWidth={3} aria-hidden />
          <span className="flex flex-col">
            <span className="display text-3xl">{a ? 'Not this time' : 'No answer'}</span>
            <span className="text-lg">
              The answer was <strong>{LETTERS[correct]}</strong> {q.options[correct]}
            </span>
          </span>
        </p>
      )}
      <Standing quiz={quiz} me={me} />
    </div>
  );
}

function Standing({ quiz, me }: { quiz: QuizPublic; me: QuizMe }) {
  return (
    <p className="perf flex items-baseline justify-between gap-3 pt-3 text-lg">
      <span>
        You’re <strong className="tnum">{ordinal(me.rank)}</strong> of{' '}
        <span className="tnum">{quiz.playerCount}</span>
      </span>
      <span className="tnum font-bold">{me.score.toLocaleString()} points</span>
    </p>
  );
}

function Top3({ quiz }: { quiz: QuizPublic }) {
  const top = (quiz.final ?? []).slice(0, 3);
  if (!top.length) return null;
  return (
    <ol className="flex flex-col gap-1" aria-label="Top three">
      {top.map((r) => (
        <li key={r.nickname} className="line-hair flex gap-3 px-3 py-2">
          <span className="tnum w-8 font-bold">{ordinal(r.rank)}</span>
          <span className="min-w-0 flex-1 truncate font-bold">{r.nickname}</span>
          <span className="tnum">{r.score.toLocaleString()}</span>
        </li>
      ))}
    </ol>
  );
}

/** One sentence for the panel's live region about where the player is now. Empty when there is nothing to say. */
function phaseNews(quiz: QuizPublic | null, me: QuizMe | null) {
  const q = quiz?.question;
  if (!quiz || !me) return '';
  if (quiz.state === 'lobby') return `You’re in as ${me.nickname}. Waiting for the host to start.`;
  if (quiz.state === 'finished')
    return `You finished ${ordinal(me.rank)} of ${quiz.playerCount} with ${me.score.toLocaleString()} points.`;
  if (!q) return '';
  if (quiz.state === 'question')
    return `Question ${quiz.index + 1} of ${quiz.questionCount}: ${q.text}${/[.?!]$/.test(q.text) ? '' : '.'} ${q.timeLimitS} seconds.${q.multiplier > 1 ? ' Double points.' : ''}`;
  const a = me.answer;
  const correct = quiz.reveal?.correctIndex ?? 0;
  if (a?.correct === null) return '';
  if (a?.correct) return `Correct. Plus ${a.points ?? 0} points.`;
  return `${a ? 'Not this time' : 'No answer'}. The answer was ${LETTERS[correct]}, ${q.options[correct]}.`;
}

export function QuizAudience({ session }: { session: AudienceSession }) {
  const { quiz, me, offset, setMe } = useQuiz(session);
  const { region, say } = useAnnouncer();
  const panel = useRef<HTMLElement>(null);

  const news = phaseNews(quiz, me);
  useEffect(() => {
    if (news) say(news);
  }, [news, say]);

  // A new question takes focus to its heading (unless someone is typing elsewhere). Other phase changes only
  // pick focus up when the control that had it went away. Nothing moves on first load.
  const phase = quiz
    ? `${quiz.id}:${quiz.state}:${quiz.index}:${me ? 'in' : 'out'}:${me?.answer?.correct ?? ''}`
    : '';
  const lastPhase = useRef(phase);
  useEffect(() => {
    if (phase === lastPhase.current) return;
    lastPhase.current = phase;
    const target = panel.current?.querySelector<HTMLElement>('[data-quiz-focus]');
    const typing = document.activeElement?.matches('input, textarea') ?? false;
    if (target && (quiz?.state === 'question' ? !typing : fellToPage())) target.focus();
  }, [phase, quiz?.state]);

  if (!quiz || quiz.state === 'draft') return null;

  let body;
  if (quiz.state === 'finished') {
    body = (
      <>
        {me ? (
          <p className="ink-stamp line-live px-4 py-3" tabIndex={-1} data-quiz-focus>
            <span className="display block text-3xl">You finished {ordinal(me.rank)}</span>
            <span className="tnum text-lg">
              of {quiz.playerCount} with {me.score.toLocaleString()} points
            </span>
          </p>
        ) : (
          <p className="text-lg font-bold">The quiz is over.</p>
        )}
        <Top3 quiz={quiz} />
      </>
    );
  } else if (!me) body = <JoinForm session={session} quiz={quiz} onJoined={setMe} />;
  else if (quiz.state === 'lobby')
    body = (
      <p className="ink-stamp line-live bg-wash px-4 py-3 text-lg" tabIndex={-1} data-quiz-focus>
        You’re in as <strong>{me.nickname}</strong>.
        <span className="mt-1 block text-sm text-ink-2">Waiting for the host to start.</span>
      </p>
    );
  else if (quiz.state === 'question' && quiz.question)
    body = (
      <Answering
        key={quiz.index}
        session={session}
        quiz={quiz}
        me={me}
        offset={offset}
        setMe={setMe}
        say={say}
      />
    );
  else if (quiz.question) body = <Result quiz={quiz} me={me} />;

  return (
    <section className="flex flex-col gap-4" aria-labelledby="quiz-title" ref={panel}>
      <h2 id="quiz-title" className="display text-[clamp(2rem,9vw,3rem)]">
        {quiz.title}
      </h2>
      {quiz.state !== 'lobby' && quiz.state !== 'finished' && (
        <p className="tnum -mt-2 font-bold text-ink-2">
          Question {quiz.index + 1} of {quiz.questionCount}
          {quiz.question && quiz.question.multiplier > 1 ? ' · double points' : ''}
        </p>
      )}
      {body}
      {region}
    </section>
  );
}
