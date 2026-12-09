import type { QuizMe, QuizPublic } from '@meetdo/shared';
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import type { AudienceSession } from '../../modules/types';
import { LETTERS, ordinal, useQuiz, useTimeLeft } from './hooks';
import { Countdown, OptionTile } from './parts';

type Reply = { ok: boolean; error?: string; me?: QuizMe };
const offline = 'No answer from the server. Check your connection and try again.';

function JoinForm({ session, quiz, onJoined }: { session: AudienceSession; quiz: QuizPublic; onJoined(me: QuizMe): void }) {
  const [nickname, setNickname] = useState(session.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const value = nickname.trim();
        if (!value || !session.live.socket) return;
        setBusy(true);
        setError(null);
        session.live.socket.timeout(8000).emit('quiz:join', { quizId: quiz.id, nickname: value }, (err: Error | null, res?: Reply) => {
          setBusy(false);
          if (err) return setError(offline);
          if (!res?.ok || !res.me) return setError(res?.error ?? 'That did not go through. Try again.');
          onJoined(res.me);
        });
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
        />
        <button type="submit" className="btn btn-pink min-h-14 shrink-0 px-5" disabled={busy || !nickname.trim()}>
          {busy ? 'Joining…' : 'Join'}
        </button>
      </div>
      <p className="text-sm text-ink-2">It shows on the big screen if you make the leaderboard.</p>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}

function Answering({ session, quiz, me, offset, setMe }: { session: AudienceSession; quiz: QuizPublic; me: QuizMe; offset: number; setMe(me: QuizMe): void }) {
  const q = quiz.question!;
  const left = useTimeLeft(q.endsAt, offset);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timeUp = left === 0;

  const send = (option: number) => {
    if (!session.live.socket) return;
    setBusy(true);
    setError(null);
    session.live.socket.timeout(5000).emit('quiz:answer', { quizId: quiz.id, index: quiz.index, option }, (err: Error | null, res?: Reply) => {
      setBusy(false);
      if (err) return setError(offline);
      if (!res?.ok) return setError(res?.error ?? 'That did not go through.');
      setMe({ ...me, answer: { option, points: null, correct: null } });
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <Countdown endsAt={q.endsAt} limitS={q.timeLimitS} offset={offset} size="phone" />
      <p className="text-2xl font-bold">{q.text}</p>
      {me.answer ? (
        <p className="ink-stamp line-live bg-wash px-4 py-3 text-lg" role="status">
          Answer locked in: <strong>{LETTERS[me.answer.option]}</strong> {q.options[me.answer.option]}
          <span className="mt-1 block text-sm text-ink-2">Results show when time is up.</span>
        </p>
      ) : timeUp ? (
        <p className="line-pending p-4 text-lg" role="status">
          Time’s up.
        </p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Answers">
          {q.options.map((o, i) => (
            <li key={i}>
              <button type="button" className="block w-full text-left disabled:opacity-60" disabled={busy} onClick={() => send(i)}>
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
        <p className="line-pending px-4 py-3 text-lg" role="status">
          Checking your answer…
        </p>
      ) : a?.correct ? (
        <p className="ink-stamp line-live flex items-center gap-3 bg-yellow px-4 py-3 text-on-ink" role="status">
          <Check size={32} strokeWidth={3} aria-hidden />
          <span className="flex flex-col">
            <span className="display text-3xl">Correct</span>
            <span className="tnum text-lg font-bold">+{a.points ?? 0} points</span>
          </span>
        </p>
      ) : (
        <p className="ink-stamp line-pending flex items-center gap-3 px-4 py-3" role="status">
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
        You’re <strong className="tnum">{ordinal(me.rank)}</strong> of <span className="tnum">{quiz.playerCount}</span>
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

export function QuizAudience({ session }: { session: AudienceSession }) {
  const { quiz, me, offset, setMe } = useQuiz(session);
  if (!quiz || quiz.state === 'draft') return null;

  let body;
  if (quiz.state === 'finished') {
    body = (
      <>
        {me ? (
          <p className="ink-stamp line-live px-4 py-3" role="status">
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
      <p className="ink-stamp line-live bg-wash px-4 py-3 text-lg" role="status">
        You’re in as <strong>{me.nickname}</strong>.<span className="mt-1 block text-sm text-ink-2">Waiting for the host to start.</span>
      </p>
    );
  else if (quiz.state === 'question' && quiz.question)
    body = <Answering key={quiz.index} session={session} quiz={quiz} me={me} offset={offset} setMe={setMe} />;
  else if (quiz.question) body = <Result quiz={quiz} me={me} />;

  return (
    <section className="flex flex-col gap-4" aria-labelledby="quiz-title">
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
    </section>
  );
}
