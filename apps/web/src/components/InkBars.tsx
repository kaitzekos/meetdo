import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { useRef, type CSSProperties, type ReactNode } from 'react';

gsap.registerPlugin(useGSAP);

export interface InkRow {
  id: string;
  name: string;
  count: number;
}

type Size = 'room' | 'panel' | 'overlay';

const rowClass: Record<Size, string> = {
  room: 'h-full min-h-[3.25rem] px-[1.5vw]',
  panel: 'min-h-12 px-3 text-base',
  overlay: 'min-h-14 px-4 text-2xl',
};

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Results as ink bars with the name and count printed on the bar.
 * Room and overlay bars are solid pink; the leader keeps a blue plate printed out of register, and a new vote presses
 * the plate in and leaves a fading halo. Panel bars are calm: a halftone wash, solid pink only for the row that just changed.
 * Rows glide to their new rank.
 */
export function InkBars({
  rows,
  size = 'panel',
  showRank = false,
  total,
  lead,
  value,
  actions,
  below,
  emptyText = 'No nominations yet.',
}: {
  rows: InkRow[];
  size?: Size;
  showRank?: boolean;
  /**
   * Measure each bar against this total (a poll's respondents), so a 46% option fills 46%.
   * Without it bars measure against the leader with headroom, so the leader stops near 83% and every count prints on paper.
   */
  total?: number;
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
  const passes = useRef(new WeakMap<Element, gsap.core.Timeline>());
  const max = Math.max(0, ...rows.map((r) => r.count));
  const of = total !== undefined ? Math.max(1, total) : Math.max(1, max) * 1.2;
  const calm = size === 'panel';
  const room = size === 'room';

  useGSAP(
    () => {
      const list = listRef.current;
      if (!list) {
        prev.current = new Map();
        return;
      }
      const still = reducedMotion();
      const seen = new Map<string, { count: number; top: number; w: number }>();
      for (const li of Array.from(list.querySelectorAll<HTMLElement>('[data-row]'))) {
        const id = li.dataset.row!;
        const count = Number(li.dataset.count);
        const w = Math.min(100, (count / of) * 100);
        const bar = li.querySelector<HTMLElement>('.ink-row')!;
        const top = li.offsetTop;
        const before = prev.current.get(id);
        seen.set(id, { count, top, w });

        if (!before || still) {
          gsap.set(bar, { '--w': w });
          continue;
        }
        if (before.w !== w)
          gsap.to(bar, { '--w': w, duration: 0.7, ease: 'expo.out', overwrite: 'auto' });
        if (before.top !== top) {
          const currentY = Number(gsap.getProperty(li, 'y')) || 0;
          gsap.fromTo(
            li,
            { y: before.top - top + currentY },
            { y: 0, duration: 0.65, ease: 'expo.out', overwrite: 'auto' },
          );
        }
        if (count > before.count) {
          const pass = li.querySelector<HTMLElement>('.ink-pass')!;
          passes.current.get(pass)?.kill();
          let tl: gsap.core.Timeline;
          if (calm) {
            // The changed row prints solid pink with its label on ink, holds, then settles back to the wash.
            tl = gsap
              .timeline()
              .call(() => bar.classList.add('is-hot'))
              .fromTo(pass, { opacity: 0 }, { opacity: 1, duration: 0.15, ease: 'power1.out' })
              .call(() => bar.classList.remove('is-hot'), undefined, '+=1.2')
              .to(pass, { opacity: 0, duration: 0.4, ease: 'power2.out' }, '<')
              .set(pass, { clearProps: 'opacity' });
          } else {
            // A second ink pass: the blue plate slides in further out of register and presses down onto its mark.
            // The leader keeps its plate; any other row lets it lift off again.
            tl = gsap
              .timeline()
              .fromTo(
                pass,
                { x: 14, y: -7, opacity: 0.5 },
                { x: 0, y: 0, opacity: 1, duration: 0.45, ease: 'expo.out' },
              );
            if (li.dataset.lead === undefined)
              tl.to(pass, { opacity: 0, duration: 0.9, ease: 'power2.out' }, '+=0.15');
            tl.set(pass, { clearProps: 'transform,opacity' });
            gsap.fromTo(
              li.querySelector('[data-halo]'),
              { opacity: 1, scale: 1 },
              { opacity: 0, scale: 1.025, duration: 1.4, ease: 'expo.out' },
            );
          }
          passes.current.set(pass, tl);
        }
      }
      prev.current = seen;
      // Reverting the context clears every --w it set, so forget what was measured and set them afresh next run.
      return () => {
        prev.current = new Map();
      };
    },
    { scope: listRef, dependencies: [rows, of] },
  );

  if (!rows.length)
    return <p className="line-pending px-4 py-6 text-center text-ink-2">{emptyText}</p>;

  return (
    <ol
      ref={listRef}
      className={room ? 'ink-room flex h-full flex-col gap-[1.4vh]' : 'flex flex-col gap-2'}
      style={room ? ({ '--rows': rows.length } as CSSProperties) : undefined}
    >
      {rows.map((row, i) => {
        const extra = below?.(row);
        const isLead = !calm && max > 0 && row.count === max;
        const label = (
          <>
            <span className="flex min-w-0 items-baseline gap-3">
              {showRank && (
                <span className="tnum min-w-[1.2em] shrink-0 text-right text-[0.8em] font-bold">
                  {i + 1}
                </span>
              )}
              {lead && <span className="shrink-0">{lead(row)}</span>}
              <span
                className={`truncate ${calm ? 'font-bold' : 'display'}`}
                style={calm ? undefined : { fontStretch: '100%', lineHeight: 1.05 }}
              >
                {row.name}
              </span>
            </span>
            <span
              className={`tnum shrink-0 ${calm ? 'font-bold' : 'display'}`}
              style={calm ? undefined : { fontStretch: '100%' }}
            >
              {value ? value(row) : row.count}
            </span>
          </>
        );
        return (
          <li
            key={row.id}
            data-row={row.id}
            data-count={row.count}
            data-lead={isLead ? '' : undefined}
            className={
              room
                ? 'max-h-[18vh] flex-auto'
                : actions
                  ? 'grid grid-cols-[1fr_auto] items-center gap-2'
                  : ''
            }
          >
            <div className={room ? 'relative h-full' : 'relative'}>
              {!calm && (
                <span
                  data-halo
                  aria-hidden
                  className="pointer-events-none absolute -inset-1 opacity-0"
                  style={{ boxShadow: '0 0 0 4px var(--yellow)' }}
                />
              )}
              <div
                className={`ink-row${calm ? ' ink-calm' : ''}${isLead ? ' is-lead' : ''}${room ? ' h-full' : ''}`}
              >
                <span className="ink-fill" aria-hidden />
                <span className="ink-pass" aria-hidden />
                <div className={`ink-label ink-label-off ${rowClass[size]}`}>{label}</div>
                <div className={`ink-label ink-label-on ${rowClass[size]}`} aria-hidden>
                  {label}
                </div>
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
