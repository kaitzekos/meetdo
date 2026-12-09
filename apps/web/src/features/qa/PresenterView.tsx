import type { Question } from '@meetdo/shared';
import { ThumbsUp } from 'lucide-react';
import { Riso } from '../../components/Riso';
import type { AudienceSession } from '../../modules/types';
import { authorLabel, sortQuestions, usePublicQuestions } from './hooks';

/** Long questions step down a size so they still fit the room screen. */
const sizeFor = (text: string) =>
  text.length > 220
    ? 'text-[clamp(2rem,3.6vw,3.75rem)]'
    : text.length > 110
      ? 'text-[clamp(2.5rem,4.8vw,5rem)]'
      : 'text-[clamp(3rem,6.5vw,7rem)]';

const votesText = (n: number) => `${n} ${n === 1 ? 'vote' : 'votes'}`;

function OneQuestion({ q }: { q: Question }) {
  return (
    <div className="flex h-full flex-col justify-center gap-[4vh]">
      <h1
        className={`display max-w-[22ch] break-words ${sizeFor(q.text)}`}
        style={{ lineHeight: 1 }}
      >
        {q.text}
      </h1>
      <p className="flex flex-wrap items-baseline gap-x-6 text-[clamp(1.25rem,2vw,2.25rem)] font-bold">
        <span>{authorLabel(q)}</span>
        <span className="tnum inline-flex items-center gap-2 text-ink-2">
          <ThumbsUp className="size-[0.9em]" strokeWidth={2.25} aria-hidden />
          {votesText(q.votes)}
        </span>
      </p>
      {q.reply && (
        <div className="perf max-w-[48ch] pt-3 text-[clamp(1.1rem,1.6vw,1.75rem)]">
          <span className="font-bold text-blue-text">Host reply </span>
          {q.reply}
        </div>
      )}
    </div>
  );
}

/** The most voted question set huge as the one dominant element; the next four print smaller below it. */
function TopQuestions({ questions }: { questions: Question[] }) {
  const top = sortQuestions(
    questions.filter((q) => q.status === 'live'),
    'popular',
  ).slice(0, 5);
  const [first, ...rest] = top;
  if (!first)
    return (
      <>
        <div className="stage-head">
          <h1 className="display text-[clamp(3rem,6.5vw,6rem)]">
            <Riso>Top questions</Riso>
          </h1>
          <p className="mt-3 text-[clamp(1.1rem,1.6vw,1.75rem)] font-bold">
            Ask and vote on your phone with the code.
          </p>
        </div>
        <div className="stage-body">
          <p className="line-pending px-5 py-8 text-[clamp(1.25rem,2vw,2rem)] text-ink-2">
            The first question will print here.
          </p>
        </div>
      </>
    );
  return (
    <>
      <div className="stage-head flex flex-col gap-[2.5vh]">
        <h1
          className={`display max-w-[24ch] break-words ${sizeFor(first.text)}`}
          style={{ lineHeight: 1 }}
        >
          {first.text}
        </h1>
        <p className="flex flex-wrap items-baseline gap-x-6 text-[clamp(1.25rem,2vw,2.25rem)] font-bold">
          <span>{authorLabel(first)}</span>
          <span className="tnum inline-flex items-center gap-2 text-ink-2">
            <ThumbsUp className="size-[0.9em]" strokeWidth={2.25} aria-hidden />
            {votesText(first.votes)}
          </span>
          <span className="font-normal text-ink-2">Ask and vote on your phone with the code.</span>
        </p>
      </div>
      {rest.length > 0 && (
        <div className="stage-body">
          <h2 className="sr-only">More top questions</h2>
          <ol className="flex h-full flex-col gap-[1.4vh]" start={2}>
            {rest.map((q, i) => (
              <li
                key={q.id}
                className={`grid max-h-[17vh] flex-1 grid-cols-[auto_1fr_auto] items-center gap-[1.5vw] px-[1.5vw] py-2 ${q.pinned ? 'line-live bg-wash' : 'line-live'}`}
              >
                <span className="tnum text-[clamp(1.25rem,3.2vh,2.25rem)] font-bold text-ink-2">
                  {i + 2}
                </span>
                <span className="min-w-0">
                  <span className="line-clamp-2 text-[clamp(1.4rem,4vh,3rem)] leading-tight font-bold break-words">
                    {q.text}
                  </span>
                  <span className="block text-[clamp(1rem,2.2vh,1.6rem)] text-ink-2">
                    {authorLabel(q)}
                  </span>
                </span>
                <span
                  className="display tnum text-[clamp(1.75rem,5vh,3.75rem)]"
                  style={{ fontStretch: '100%' }}
                >
                  {q.votes}
                  <span className="sr-only"> {q.votes === 1 ? 'vote' : 'votes'}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}

/** Active item { module: 'qa', id }: one question huge, or 'top' for the five most voted. */
export function QaPresenter({
  session,
  itemId,
}: {
  session: AudienceSession;
  itemId: string | null;
}) {
  const questions = usePublicQuestions(session);
  const one = itemId && itemId !== 'top' ? questions.find((q) => q.id === itemId) : undefined;
  // A question that was dismissed after it went up falls back to the list rather than an empty screen.
  return one ? <OneQuestion q={one} /> : <TopQuestions questions={questions} />;
}
