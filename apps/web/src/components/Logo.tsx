import { Link } from 'react-router';

/** Two inks meeting: blue and pink discs overprinting into violet where they overlap. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0" style={{ isolation: 'isolate' }}>
      <circle cx="12" cy="16" r="9" fill="var(--blue)" style={{ mixBlendMode: 'var(--blend)' as never }} />
      <circle cx="20" cy="16" r="9" fill="var(--pink)" style={{ mixBlendMode: 'var(--blend)' as never }} />
    </svg>
  );
}

export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2 no-underline" aria-label="meetdo home">
      <LogoMark />
      <span className="display text-2xl" style={{ fontStretch: '125%' }}>
        meetdo
      </span>
    </Link>
  );
}
