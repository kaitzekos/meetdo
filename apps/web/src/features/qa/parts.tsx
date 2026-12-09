import type { Question } from '@meetdo/shared';
import { Star } from 'lucide-react';
import type { QaSort } from './hooks';

/** Popular / Recent as a pair of stamped buttons. `touch` makes them full 44px targets for phones. */
export function SortToggle({
  sort,
  onChange,
  touch = false,
}: {
  sort: QaSort;
  onChange(s: QaSort): void;
  touch?: boolean;
}) {
  const options: [QaSort, string][] = [
    ['popular', 'Popular'],
    ['recent', 'Recent'],
  ];
  return (
    <div role="group" aria-label="Sort questions" className="flex">
      {options.map(([value, label], i) => (
        <button
          key={value}
          type="button"
          aria-pressed={sort === value}
          onClick={() => onChange(value)}
          className={`btn btn-sm ${touch ? 'min-h-11' : ''} ${i ? '-ml-0.5' : ''} ${sort === value ? 'btn-yellow' : ''}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function StarMark() {
  return (
    <p className="flex items-center gap-1.5 text-sm font-bold">
      <Star size={15} strokeWidth={2.5} className="fill-yellow text-ink" aria-hidden />
      Starred by the host
    </p>
  );
}

export function HostReply({ q }: { q: Question }) {
  if (!q.reply) return null;
  return (
    <div className="perf mt-3 pt-2">
      <p className="text-sm font-bold text-blue-text">Host reply</p>
      <p className="break-words whitespace-pre-line">{q.reply}</p>
    </div>
  );
}
