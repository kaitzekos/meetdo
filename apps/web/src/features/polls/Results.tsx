import { optionLetter, type PollSummary } from '@meetdo/shared';
import { Eye, EyeOff } from 'lucide-react';
import { InkBars, type InkRow } from '../../components/InkBars';

type Size = 'panel' | 'room';

const inks = ['text-ink', 'text-pink-text', 'text-blue-text'];
const inkFor = (word: string) =>
  inks[[...word.toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % inks.length];

const percent = (count: number, of: number) => (of ? Math.round((count / of) * 100) : 0);

/** Words printed in the inks, sized by how many people sent them. Alphabetical so the layout stays put as counts change. */
function WordCloud({ words, size }: { words: { word: string; count: number }[]; size: Size }) {
  if (!words.length)
    return (
      <p className="line-pending px-4 py-6 text-center text-ink-2">
        Words will print here as they come in.
      </p>
    );
  const max = Math.max(...words.map((w) => w.count));
  const min = Math.min(...words.map((w) => w.count));
  const [lo, hi] = size === 'room' ? [1, 4.5] : [1, 2.5];
  return (
    <ul
      aria-label="Word cloud"
      className={`flex flex-wrap items-baseline justify-center gap-x-[0.7em] gap-y-2 ${size === 'room' ? 'text-[clamp(1.25rem,2vw,2.25rem)]' : 'text-base'}`}
    >
      {[...words]
        .sort((a, b) => a.word.localeCompare(b.word))
        .map((w) => {
          const t = max === min ? 1 : (w.count - min) / (max - min);
          return (
            <li
              key={w.word.toLowerCase()}
              className={`ink-stamp display ${inkFor(w.word)}`}
              style={{
                fontSize: `${lo + (hi - lo) * Math.sqrt(t)}em`,
                fontStretch: '100%',
                lineHeight: 1,
              }}
            >
              {w.word}
              {size === 'panel' ? (
                <sup className="tnum ml-0.5 font-sans text-[0.45em] font-bold text-ink-2">
                  {w.count}
                </sup>
              ) : (
                <span className="sr-only">, {w.count}</span>
              )}
            </li>
          );
        })}
    </ul>
  );
}

function Letter({ i, size }: { i: number; size: Size }) {
  return (
    <span
      className={`inline-block min-w-[1.25em] text-center ${size === 'room' ? 'display' : 'font-extrabold'}`}
      style={size === 'room' ? { fontStretch: '100%' } : undefined}
    >
      {optionLetter(i)}
    </span>
  );
}

/**
 * Results printed for any poll type. Staff pass `onHide` to hide or show open-text answers.
 * When results are hidden, multiple choice still prints its lettered options so people know what to pick.
 */
export function PollResultsView({
  poll,
  size,
  onHide,
}: {
  poll: PollSummary;
  size: Size;
  onHide?: (responseId: string, hidden: boolean) => void;
}) {
  const r = poll.results;
  const barSize = size === 'panel' ? 'panel' : 'room';

  if (!r) {
    const hiddenNote = (
      <p className="line-pending px-4 py-3 text-ink-2">Results show when voting closes.</p>
    );
    if (poll.type !== 'multiple_choice') return hiddenNote;
    const rows: InkRow[] = poll.options.map((o, i) => ({ id: String(i), name: o, count: 0 }));
    return (
      <div className={`flex flex-col gap-3 ${size === 'room' ? 'h-full' : ''}`}>
        <div className="min-h-0 flex-1">
          <InkBars
            rows={rows}
            size={barSize}
            lead={(row) => <Letter i={Number(row.id)} size={size} />}
            value={() => null}
          />
        </div>
        {hiddenNote}
      </div>
    );
  }

  switch (r.type) {
    case 'multiple_choice': {
      const rows: InkRow[] = poll.options.map((o, i) => ({
        id: String(i),
        name: o,
        count: r.counts[i] ?? 0,
      }));
      return (
        <InkBars
          rows={rows}
          size={barSize}
          total={poll.respondents}
          lead={(row) => <Letter i={Number(row.id)} size={size} />}
          value={(row) => (
            <>
              {row.count}
              <span className="ml-2 text-[0.7em] font-bold">
                {percent(row.count, poll.respondents)}%
              </span>
            </>
          )}
        />
      );
    }
    case 'rating': {
      const rows: InkRow[] = r.counts
        .map((count, i) => ({ id: String(i + 1), name: String(i + 1), count }))
        .reverse();
      const total = r.counts.reduce((a, b) => a + b, 0);
      return (
        <div className={`flex gap-6 ${size === 'room' ? 'h-full items-start' : 'flex-col'}`}>
          <p className="shrink-0">
            <span
              className={`display tnum block ${size === 'room' ? 'text-[clamp(5rem,11vw,10rem)]' : 'text-6xl'}`}
            >
              {r.average === null ? '–' : r.average.toFixed(1)}
            </span>
            <span
              className={`block font-bold ${size === 'room' ? 'mt-2 text-[clamp(1rem,1.5vw,1.5rem)]' : 'mt-1 text-sm'}`}
            >
              average out of {poll.scale}
            </span>
          </p>
          <div className="min-w-0 flex-1 self-stretch">
            <InkBars
              rows={rows}
              size={barSize}
              total={total}
              value={(row) => (
                <>
                  {row.count}
                  <span className="ml-2 text-[0.7em] font-bold">{percent(row.count, total)}%</span>
                </>
              )}
            />
          </div>
        </div>
      );
    }
    case 'word_cloud':
      return <WordCloud words={r.words} size={size} />;
    case 'open_text': {
      const shown = size === 'room' ? r.responses.slice(0, 8) : r.responses;
      if (!shown.length)
        return (
          <p className="line-pending px-4 py-6 text-center text-ink-2">
            Answers will print here as they come in.
          </p>
        );
      return (
        <ul
          className={`flex flex-col ${size === 'room' ? 'gap-3 text-[clamp(1.25rem,2.2vw,2.25rem)] font-bold' : 'gap-2'}`}
        >
          {shown.map((a) => (
            <li
              key={a.id}
              className={`ink-stamp flex items-start gap-3 px-4 py-2 ${a.hidden ? 'line-pending text-ink-2' : 'line-live'}`}
            >
              <span className={`min-w-0 flex-1 break-words ${a.hidden ? 'struck' : ''}`}>
                {a.text}
              </span>
              {onHide && (
                <button
                  type="button"
                  className="btn btn-sm shrink-0"
                  onClick={() => onHide(a.id, !a.hidden)}
                >
                  {a.hidden ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
                  {a.hidden ? 'Show' : 'Hide'}
                </button>
              )}
            </li>
          ))}
        </ul>
      );
    }
  }
}
