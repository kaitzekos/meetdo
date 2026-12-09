import type { Question } from '@meetdo/shared';
import { ThumbsUp } from 'lucide-react';
import { Riso } from '../../components/Riso';
import type { AudienceSession } from '../../modules/types';
import { authorLabel, sortQuestions, usePublicQuestions } from './hooks';

/** Long questions step down a size so they still fit the room screen. */
const sizeFor = (text: string) =>
  text.length > 220 ? 'text-[clamp(2rem,3.6vw,3.75rem)]' : text.length > 110 ? 'text-[clamp(2.5rem,4.8vw,5rem)]' : 'text-[clamp(3rem,6.5vw,7rem)]';

const votesText = (n: number) => `${n} ${n === 1 ? 'vote' : 'votes'}`;

function OneQuestion({ q }: { q: Question }) {
  return (
    <div className="flex h-full flex-col justify-center gap-[4vh]">
      <h1 className={`display max-w-[22ch] break-words ${sizeFor(q.text)}`} style={{ lineHeight: 1 }}>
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

function TopQuestions({ questions }: { questions: Question[] }) {
  const top = sortQuestions(
    questions.filter((q) => q.status === 'live'),
    'popular',
  ).slice(0, 5);
  return (
    <div className="flex h-full flex-col gap-[3vh]">
      <div>
        <h1 className="display text-[clamp(3rem,6.5vw,6rem)]">
          <Riso>Top questions</Riso>
        </h1>
        <p className="mt-3 text-[clamp(1.1rem,1.6vw,1.75rem)] font-bold">Ask and vote on your phone with the code.</p>
      </div>
      {top.length ? (
        <ol className="flex min-h-0 flex-1 flex-col gap-3">
          {top.map((q, i) => (
            <li key={q.id} className={`grid grid-cols-[auto_1fr_auto] items-baseline gap-5 px-5 py-3 ${q.pinned ? 'line-live bg-wash' : 'line-live'}`}>
              <span className="tnum text-[clamp(1.25rem,2vw,2rem)] font-bold text-ink-2">{i + 1}</span>
              <span className="min-w-0">
                <span className="line-clamp-2 text-[clamp(1.4rem,2.3vw,2.6rem)] leading-tight font-bold break-words">{q.text}</span>
                <span className="mt-1 block text-[clamp(1rem,1.3vw,1.4rem)] text-ink-2">{authorLabel(q)}</span>
              </span>
              <span className="display tnum text-[clamp(1.75rem,3vw,3.25rem)]" style={{ fontStretch: '100%' }}>
                {q.votes}
                <span className="sr-only"> {q.votes === 1 ? 'vote' : 'votes'}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="line-pending px-5 py-8 text-[clamp(1.25rem,2vw,2rem)] text-ink-2">The first question will print here.</p>
      )}
    </div>
  );
}

/** Active item { module: 'qa', id }: one question huge, or 'top' for the five most voted. */
export function QaPresenter({ session, itemId }: { session: AudienceSession; itemId: string | null }) {
  const questions = usePublicQuestions(session);
  const one = itemId && itemId !== 'top' ? questions.find((q) => q.id === itemId) : undefined;
  // A question that was dismissed after it went up falls back to the list rather than an empty screen.
  return one ? <OneQuestion q={one} /> : <TopQuestions questions={questions} />;
}
