import { useGSAP } from '@gsap/react';
import type { QuizPublic, QuizRankRow } from '@meetdo/shared';
import gsap from 'gsap';
import { useEffect, useRef, useState } from 'react';
import { InkBars } from '../../components/InkBars';
import { JoinSplash } from '../../components/JoinSplash';
import { Riso } from '../../components/Riso';
import type { AudienceSession } from '../../modules/types';
import { ordinal, useQuiz } from './hooks';
import { Countdown, OptionTile } from './parts';

gsap.registerPlugin(useGSAP);

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const lead = 'text-[clamp(1.1rem,1.6vw,1.75rem)] font-bold';

function Title({ children }: { children: string }) {
  return (
    <h1 className="display max-w-[18ch] text-[clamp(3rem,6.5vw,6rem)]">
      <Riso>{children}</Riso>
    </h1>
  );
}

function Lobby({ quiz }: { quiz: QuizPublic }) {
  const players = quiz.players ?? [];
  return (
    <>
      <div className="stage-head">
        <Title>{quiz.title}</Title>
        <p className={`mt-3 ${lead}`}>Join on your phone and pick a nickname.</p>
      </div>
      <div className="stage-body flex flex-col gap-[3vh]">
        <p className="flex items-baseline gap-3">
          <span
            className="display tnum text-[clamp(3rem,6vw,6rem)]"
            style={{ fontStretch: '100%' }}
          >
            {quiz.playerCount}
          </span>
          <span className={lead}>{quiz.playerCount === 1 ? 'player in' : 'players in'}</span>
        </p>
        <ul
          className="flex min-h-0 flex-1 flex-wrap content-start gap-2 overflow-hidden"
          aria-label="Players"
        >
          {players.map((n) => (
            <li key={n} className="line-live px-3 py-1 text-[clamp(1rem,1.4vw,1.5rem)] font-bold">
              {n}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

/** The question and, once locked, its reveal. One layout so nothing jumps between the two. */
function Question({ quiz, offset }: { quiz: QuizPublic; offset: number }) {
  const ref = useRef<HTMLOListElement>(null);
  const q = quiz.question!;
  const reveal = quiz.reveal;
  const total = reveal ? reveal.counts.reduce((a, b) => a + b, 0) : 0;

  // Options print in once per question; on reveal the correct one is pressed into place.
  useGSAP(
    () => {
      if (still()) return;
      if (!reveal)
        gsap.from('[data-option]', {
          x: 10,
          y: -8,
          opacity: 0,
          duration: 0.6,
          ease: 'expo.out',
          stagger: 0.07,
        });
      else
        gsap.fromTo(
          '[data-correct]',
          { scale: 1.06, rotation: -1.5 },
          { scale: 1, rotation: 0, duration: 0.55, ease: 'expo.out' },
        );
    },
    { scope: ref, dependencies: [quiz.index, Boolean(reveal)] },
  );

  return (
    <>
      <div className="stage-head flex flex-col gap-[2.5vh]">
        <p className={`flex flex-wrap items-baseline gap-x-5 ${lead}`}>
          <span className="tnum">
            Question {quiz.index + 1} of {quiz.questionCount}
          </span>
          {q.multiplier > 1 && <span className="bg-yellow px-2 text-on-ink">Double points</span>}
          <span className="tnum font-normal text-ink-2">
            {quiz.answered ?? 0} of {quiz.playerCount} answered
          </span>
        </p>
        {reveal ? (
          <p className={`${lead} h-[clamp(3rem,6vw,6rem)] content-center`}>
            Time’s up. Here’s the answer.
          </p>
        ) : (
          <Countdown endsAt={q.endsAt} limitS={q.timeLimitS} offset={offset} />
        )}
        <h2 className="display max-w-[26ch] text-[clamp(2.25rem,4.5vw,4.5rem)] leading-[1.02]">
          {q.text}
        </h2>
      </div>
      <ol ref={ref} className="stage-body grid grid-cols-2 content-start gap-[1.5vw]">
        {q.options.map((o, i) => (
          <li key={i} data-option data-correct={reveal?.correctIndex === i ? '' : undefined}>
            <OptionTile
              index={i}
              text={o}
              result={reveal ? (reveal.correctIndex === i ? 'correct' : 'wrong') : undefined}
              count={reveal?.counts[i]}
              share={reveal ? (total ? reveal.counts[i]! / total : 0) : undefined}
            />
          </li>
        ))}
      </ol>
    </>
  );
}

const toRows = (rows: QuizRankRow[]) =>
  rows.slice(0, 8).map((r) => ({ id: r.nickname, name: r.nickname, count: r.score }));

/** Shows the table as it stood, then swaps in the new one so InkBars glides everyone to their new rank. */
function Leaderboard({ quiz }: { quiz: QuizPublic }) {
  const lb = quiz.leaderboard!;
  const [settled, setSettled] = useState(() => !lb.previous.length || still());
  useEffect(() => {
    if (settled) return;
    const t = setTimeout(() => setSettled(true), 900);
    return () => clearTimeout(t);
  }, [settled]);
  return (
    <>
      <div className="stage-head">
        <Title>Leaderboard</Title>
        <p className={`mt-3 ${lead}`}>
          After question {quiz.index + 1} of {quiz.questionCount}
        </p>
      </div>
      <div className="stage-body">
        <InkBars
          rows={toRows(settled ? lb.current : lb.previous)}
          size="room"
          showRank
          emptyText="No one has joined yet."
        />
      </div>
    </>
  );
}

const PLACES = [
  { place: 2, ink: 'var(--yellow)', height: 'min-h-[34vh]', tilt: '-rotate-2' },
  { place: 1, ink: 'var(--pink)', height: 'min-h-[42vh]', tilt: 'rotate-1' },
  { place: 3, ink: 'var(--blue)', height: 'min-h-[28vh]', tilt: 'rotate-3' },
];

/** The final podium: three printed tickets stamped down in turn, third to first. */
function Podium({ quiz }: { quiz: QuizPublic }) {
  const ref = useRef<HTMLDivElement>(null);
  const final = quiz.final ?? [];
  useGSAP(
    () => {
      if (still()) return;
      const tl = gsap.timeline({ delay: 0.3 });
      for (const place of [3, 2, 1])
        tl.from(
          `[data-place="${place}"]`,
          { opacity: 0, scale: 1.5, y: -40, rotation: 8, duration: 0.6, ease: 'expo.out' },
          place === 3 ? 0 : '+=0.4',
        );
    },
    { scope: ref },
  );
  if (!final.length)
    return (
      <div className="flex h-full flex-col gap-[3vh]">
        <Title>{quiz.title}</Title>
        <p className={lead}>No one played this time.</p>
      </div>
    );
  return (
    <>
      <div className="stage-head">
        <Title>Final results</Title>
      </div>
      <div ref={ref} className="stage-body flex flex-col gap-[3vh]">
        <ol className="grid grid-cols-3 items-end gap-[2vw]">
          {PLACES.map(({ place, ink, height, tilt }) => {
            const row = final[place - 1];
            if (!row) return <li key={place} aria-hidden />;
            return (
              <li
                key={place}
                data-place={place}
                className={`ticket flex flex-col text-on-ink ${height} ${tilt}`}
                style={{ background: ink, borderColor: 'var(--on-ink)' }}
              >
                <span
                  className="display px-5 pt-4 text-[clamp(3rem,6vw,6rem)]"
                  style={{ fontStretch: '100%' }}
                >
                  {ordinal(row.rank)}
                </span>
                <span className="perf mt-auto" style={{ borderColor: 'var(--on-ink)' }} />
                <span className="flex flex-col gap-1 px-5 py-4">
                  <span
                    className="display truncate text-[clamp(1.5rem,2.8vw,3rem)]"
                    style={{ fontStretch: '100%', lineHeight: 1.05 }}
                  >
                    {row.nickname}
                  </span>
                  <span className="tnum text-[clamp(1rem,1.5vw,1.5rem)] font-bold">
                    {row.score.toLocaleString()} points
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
        {final.length > 3 && (
          <ol
            className="min-h-0 flex-1 columns-3 gap-[2vw] overflow-hidden text-[clamp(1rem,1.4vw,1.4rem)]"
            aria-label="Full ranking"
          >
            {final.slice(3, 33).map((r) => (
              <li
                key={r.nickname}
                className="flex break-inside-avoid gap-3 border-b border-rule py-1"
              >
                <span className="tnum w-[2.5ch] shrink-0 text-right font-bold">{r.rank}</span>
                <span className="min-w-0 flex-1 truncate font-bold">{r.nickname}</span>
                <span className="tnum shrink-0">{r.score.toLocaleString()}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </>
  );
}

export function QuizPresenter({
  session,
  itemId,
}: {
  session: AudienceSession;
  itemId: string | null;
}) {
  const { quiz, offset } = useQuiz(session, itemId);
  if (!quiz) return <JoinSplash title={session.hello.event.title} />;
  switch (quiz.state) {
    case 'lobby':
      return <Lobby quiz={quiz} />;
    case 'question':
    case 'reveal':
      return quiz.question ? <Question key={quiz.index} quiz={quiz} offset={offset} /> : null;
    case 'leaderboard':
      return <Leaderboard key={quiz.index} quiz={quiz} />;
    case 'finished':
      return <Podium quiz={quiz} />;
    default:
      return (
        <div className="flex h-full flex-col gap-[3vh]">
          <Title>{quiz.title}</Title>
          <p className={lead}>The quiz starts soon. Get your phone ready.</p>
        </div>
      );
  }
}
