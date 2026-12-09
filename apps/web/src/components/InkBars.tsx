import gsap from 'gsap';
import { useLayoutEffect, useRef, type ReactNode } from 'react';

export interface InkRow {
  id: string;
  name: string;
  count: number;
}

type Size = 'room' | 'panel' | 'overlay';

const rowClass: Record<Size, string> = {
  room: 'min-h-[4.75rem] px-5 text-[clamp(1.5rem,2.6vw,2.75rem)]',
  panel: 'min-h-12 px-3 text-base',
  overlay: 'min-h-14 px-4 text-2xl',
};

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Results as fat ink bars with the name and count printed on the bar.
 * When a count rises the bar takes a second ink pass and a halo fades; rows glide to their new rank.
 */
export function InkBars({
  rows,
  size = 'panel',
  showRank = false,
  lead,
  value,
  actions,
  below,
  emptyText = 'No nominations yet.',
}: {
  rows: InkRow[];
  size?: Size;
  showRank?: boolean;
  /** Short tag printed before the name, such as an option letter. */
  lead?: (row: InkRow) => ReactNode;
  /** What to print at the end of the bar instead of the bare count. */
  value?: (row: InkRow) => ReactNode;
  actions?: (row: InkRow) => ReactNode;
  /** Full-width content under a row, such as an inline editor. */
  below?: (row: InkRow) => ReactNode;
  emptyText?: string;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const prev = useRef(new Map<string, { count: number; top: number; w: number }>());
  const max = Math.max(1, ...rows.map((r) => r.count));

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const still = reducedMotion();
    const seen = new Map<string, { count: number; top: number; w: number }>();
    for (const li of Array.from(list.querySelectorAll<HTMLElement>('[data-row]'))) {
      const id = li.dataset.row!;
      const count = Number(li.dataset.count);
      const w = (count / max) * 100;
      const bar = li.querySelector<HTMLElement>('.ink-row')!;
      const top = li.offsetTop;
      const before = prev.current.get(id);
      seen.set(id, { count, top, w });

      if (!before || still) {
        gsap.set(bar, { '--w': w });
        continue;
      }
      if (before.w !== w) gsap.to(bar, { '--w': w, duration: 0.7, ease: 'expo.out', overwrite: 'auto' });
      if (before.top !== top) {
        const currentY = Number(gsap.getProperty(li, 'y')) || 0;
        gsap.fromTo(li, { y: before.top - top + currentY }, { y: 0, duration: 0.65, ease: 'expo.out', overwrite: 'auto' });
      }
      if (count > before.count) {
        const pass = li.querySelector<HTMLElement>('.ink-pass');
        const halo = li.querySelector<HTMLElement>('[data-halo]');
        gsap
          .timeline()
          .fromTo(pass, { x: 14, y: -7, opacity: 0.9 }, { x: 0, y: 0, duration: 0.45, ease: 'expo.out' })
          .to(pass, { opacity: 0, duration: 0.9, ease: 'power2.out' }, '+=0.15');
        gsap.fromTo(halo, { opacity: 1, scale: 1 }, { opacity: 0, scale: 1.025, duration: 1.4, ease: 'expo.out' });
      }
    }
    prev.current = seen;
  }, [rows, max]);

  if (!rows.length) return <p className="line-pending px-4 py-6 text-center text-ink-2">{emptyText}</p>;

  return (
    <ol ref={listRef} className={`flex flex-col ${size === 'room' ? 'gap-3' : 'gap-2'}`}>
      {rows.map((row, i) => {
        const extra = below?.(row);
        const label = (
          <>
            <span className="flex min-w-0 items-baseline gap-3">
              {showRank && <span className="tnum w-6 shrink-0 text-right text-[0.8em] font-bold opacity-80">{i + 1}</span>}
              {lead && <span className="shrink-0">{lead(row)}</span>}
              <span className={`truncate ${size === 'panel' ? 'font-bold' : 'display'}`} style={size === 'panel' ? undefined : { fontStretch: '100%', lineHeight: 1.05 }}>
                {row.name}
              </span>
            </span>
            <span className={`tnum shrink-0 ${size === 'panel' ? 'font-bold' : 'display'}`} style={size === 'panel' ? undefined : { fontStretch: '100%' }}>
              {value ? value(row) : row.count}
            </span>
          </>
        );
        return (
          <li key={row.id} data-row={row.id} data-count={row.count} className={actions ? 'grid grid-cols-[1fr_auto] items-center gap-2' : ''}>
            <div className="relative">
              <span data-halo aria-hidden className="pointer-events-none absolute -inset-1 opacity-0" style={{ boxShadow: '0 0 0 4px var(--yellow)' }} />
              <div className={`ink-row ink-label ${rowClass[size]}`}>
                <span className="ink-fill" aria-hidden />
                <span className="ink-pass" aria-hidden />
                {label}
                <span className={`ink-label ink-label-on ${rowClass[size]}`} aria-hidden>
                  {label}
                </span>
              </div>
            </div>
            {actions?.(row)}
            {extra ? <div className="col-span-2">{extra}</div> : null}
          </li>
        );
      })}
    </ol>
  );
}
