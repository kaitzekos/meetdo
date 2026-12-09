import { Check } from 'lucide-react';
import { INKS, LETTERS, useTimeLeft } from './hooks';

type Size = 'room' | 'phone' | 'panel';

/** Seconds left as a big number over a draining ink bar. The server's `endsAt` is the truth. */
export function Countdown({
  endsAt,
  limitS,
  offset,
  size = 'room',
}: {
  endsAt: number;
  limitS: number;
  offset: number;
  size?: Size;
}) {
  const left = useTimeLeft(endsAt, offset) ?? 0;
  const secs = Math.ceil(left / 1000);
  const frac = Math.min(1, left / (limitS * 1000));
  const num =
    size === 'room'
      ? 'text-[clamp(3rem,6vw,6rem)] min-w-[2ch]'
      : size === 'phone'
        ? 'text-4xl min-w-[2ch]'
        : 'text-2xl min-w-[2ch]';
  return (
    <div
      className="flex items-center gap-4"
      role="timer"
      aria-live="off"
      aria-label={`${secs} seconds left`}
    >
      <span
        className={`display tnum shrink-0 text-right ${num} ${secs <= 5 ? 'text-pink-text' : ''}`}
        style={{ fontStretch: '100%' }}
      >
        {secs}
      </span>
      <div
        className={`line-live relative flex-1 overflow-hidden ${size === 'room' ? 'h-4' : 'h-3'}`}
        aria-hidden
      >
        <div
          className="absolute inset-0 origin-left bg-pink transition-transform duration-200 ease-linear"
          style={{ transform: `scaleX(${frac})` }}
        />
      </div>
    </div>
  );
}

const tile: Record<Size, { letter: string; text: string }> = {
  room: {
    letter: 'w-[1.5em] text-[clamp(2.25rem,4vw,4rem)]',
    text: 'px-5 py-4 text-[clamp(1.4rem,2.4vw,2.5rem)]',
  },
  phone: { letter: 'w-14 text-4xl', text: 'px-4 py-3 text-xl' },
  panel: { letter: 'w-9 text-xl', text: 'px-3 py-2 text-base' },
};

/**
 * One answer option: an inked letter block and the option text on paper.
 * After the reveal the correct one is ruled heavy with a check; the others are struck through.
 */
export function OptionTile({
  index,
  text,
  size = 'room',
  result,
  count,
  share,
}: {
  index: number;
  text: string;
  size?: Size;
  result?: 'correct' | 'wrong';
  count?: number;
  /** 0..1 of all answers, drawn as a thin ink bar under the text. */
  share?: number;
}) {
  const t = tile[size];
  return (
    <span
      className={`flex h-full items-stretch bg-paper ${result === 'correct' ? 'border-4 border-rule' : result === 'wrong' ? 'line-pending' : 'line-live'}`}
    >
      <span
        className={`display grid shrink-0 place-items-center ${INKS[index]} ${t.letter}`}
        style={{ fontStretch: '100%' }}
        aria-hidden
      >
        {LETTERS[index]}
      </span>
      <span className={`flex min-w-0 flex-1 flex-col justify-center gap-2 ${t.text}`}>
        <span className="flex items-center justify-between gap-3">
          <span className={`min-w-0 font-bold ${result === 'wrong' ? 'struck text-ink-2' : ''}`}>
            <span className="sr-only">{LETTERS[index]}: </span>
            {text}
            {result === 'correct' && <span className="sr-only"> (correct answer)</span>}
          </span>
          {result === 'correct' && (
            <Check
              className="shrink-0"
              size={size === 'room' ? 44 : 24}
              strokeWidth={3}
              aria-hidden
            />
          )}
          {count !== undefined && <span className="tnum shrink-0 font-extrabold">{count}</span>}
        </span>
        {share !== undefined && (
          <span className="block h-2 w-full" aria-hidden>
            <span
              className={`block h-full ${INKS[index]}`}
              style={{ width: `${Math.round(share * 100)}%` }}
            />
          </span>
        )}
      </span>
    </span>
  );
}
