import type { MessageSeries } from '@meetdo/shared';

const hhmm = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * Counts printed in a row, read left to right (same form as the nominations tally strip).
 * Each item is [plural, count] or [plural, count, singular], so a count of 1 reads "1 source", not "1 sources".
 */
export function Counts({ items, label }: { items: [string, number, string?][]; label?: string }) {
  return (
    <dl aria-label={label} className="flex flex-wrap gap-x-6 gap-y-1 border-b-2 border-rule py-2">
      {items.map(([name, n, one]) => (
        <div key={name} className="flex items-baseline gap-1.5">
          <dt className="order-2 text-sm text-ink-2">{n === 1 && one ? one : name}</dt>
          <dd className="tnum order-1 text-2xl font-extrabold">{n}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Messages over time as printed columns on a 2px ink baseline. The peak column carries its count. */
export function ColumnChart({ series }: { series: MessageSeries }) {
  const { start, bucketMinutes, counts } = series;
  if (start == null || !counts.length) return null;
  const peak = Math.max(...counts);
  const peakAt = counts.indexOf(peak);
  const at = (i: number) => start + i * bucketMinutes * 60_000;
  const unit = bucketMinutes === 1 ? 'minute' : `${bucketMinutes} minutes`;
  const edge = peakAt < counts.length * 0.15 ? 'left-0' : peakAt > counts.length * 0.85 ? 'right-0' : 'left-1/2 -translate-x-1/2';

  return (
    <figure className="flex flex-col gap-1">
      <figcaption className="font-bold">Messages per {unit}</figcaption>
      <div aria-hidden className="mt-6 flex h-40 items-end gap-px border-b-2 border-rule">
        {counts.map((c, i) => (
          <div key={i} className="relative max-w-8 flex-1 bg-pink" style={{ height: `${(c / Math.max(1, peak)) * 100}%` }} title={`${hhmm(at(i))}: ${c}`}>
            {i === peakAt && (
              <span className={`tnum absolute bottom-full mb-1 text-sm font-bold whitespace-nowrap text-ink ${edge}`}>
                {c} at {hhmm(at(i))}
              </span>
            )}
          </div>
        ))}
      </div>
      <div aria-hidden className="tnum flex justify-between text-sm text-ink-2">
        <span>{hhmm(at(0))}</span>
        <span>{hhmm(at(counts.length))}</span>
      </div>
      <table className="sr-only">
        <caption>
          Messages per {unit} from {hhmm(at(0))} to {hhmm(at(counts.length))}. Peak {peak} at {hhmm(at(peakAt))}.
        </caption>
        <thead>
          <tr>
            <th scope="col">From</th>
            <th scope="col">Messages</th>
          </tr>
        </thead>
        <tbody>
          {counts.map((c, i) => (
            <tr key={i}>
              <td>{hhmm(at(i))}</td>
              <td>{c}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Horizontal bars from a 2px ink baseline, each labelled directly with its name and count. */
export function BarList({ title, rows, ink = 'bg-pink' }: { title: string; rows: { label: string; value: number }[]; ink?: 'bg-pink' | 'bg-blue' }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="font-bold">{title}</figcaption>
      <ul className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(6rem,10rem)_1fr] items-center gap-3">
            <span className="truncate text-sm">{r.label}</span>
            <span className="flex items-center gap-2 border-l-2 border-rule">
              <span aria-hidden className={`h-5 ${ink}`} style={{ width: `${(r.value / max) * 85}%` }} />
              <span className="tnum text-sm font-bold">{r.value}</span>
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
