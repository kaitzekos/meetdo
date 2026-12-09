import type { ElementType, ReactNode } from 'react';

/** Display type printed in two plates: ink on top, a pink plate slightly out of register beneath. */
export function Riso({ as: Tag = 'span', children, className = '' }: { as?: ElementType; children: ReactNode; className?: string }) {
  return (
    <Tag className={`riso ${className}`}>
      <span className="riso-ghost" aria-hidden="true">
        {children}
      </span>
      {children}
    </Tag>
  );
}
