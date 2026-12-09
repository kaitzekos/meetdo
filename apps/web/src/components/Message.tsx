import type { ReactNode } from 'react';

export function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-6">
      <h1 className="display text-5xl">{title}</h1>
      {children}
    </main>
  );
}
