import type { EventPublic } from '@meetdo/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { LinkBadge } from '../components/LinkBadge';
import { LogoMark } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { api } from '../lib/api';
import { useLiveEvent } from '../lib/socket';
import { audiencePanels } from '../modules';
import type { AudienceSession } from '../modules/types';

const NAME_KEY = 'meetdo:name';

/** Resolve a 6-digit code to an event id, with a clear message when it does not exist. */
export function useEventByCode(code: string | undefined) {
  const [event, setEvent] = useState<EventPublic | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!code) return;
    api<{ event: EventPublic }>(`/api/events/by-code/${code}`)
      .then((r) => setEvent(r.event))
      .catch((e: Error) => setError(e.message));
  }, [code]);
  return { event, error };
}

export function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-6">
      <h1 className="display text-5xl">{title}</h1>
      {children}
    </main>
  );
}

function NameField({ name, setName, required }: { name: string; setName(v: string): void; required: boolean }) {
  return (
    <div>
      <label htmlFor="your-name" className="label">
        Your name {required ? '' : '(optional)'}
      </label>
      <input
        id="your-name"
        className="field"
        value={name}
        maxLength={80}
        autoComplete="name"
        onChange={(e) => {
          setName(e.target.value);
          localStorage.setItem(NAME_KEY, e.target.value);
        }}
        placeholder="Shown with what you send"
      />
    </div>
  );
}

export function Audience() {
  const { code } = useParams();
  const { event, error } = useEventByCode(code);
  const live = useLiveEvent(event?.id);
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');

  if (error)
    return (
      <Message title="Event not found">
        <p className="text-lg">{error}</p>
        <Link to="/" className="btn self-start">
          Try another code
        </Link>
      </Message>
    );
  if (live.error) return <Message title="Can’t join">{<p className="text-lg">{live.error}</p>}</Message>;
  if (!live.hello) return <Message title="Joining…" />;

  const session: AudienceSession = { code: code!, live, hello: live.hello, name: name.trim() };
  const needName = live.hello.settings.requireName && !name.trim();

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <header className="flex items-center gap-3 px-5 pt-4 pb-3">
        <Link to="/" aria-label="meetdo home">
          <LogoMark size={26} />
        </Link>
        <p className="min-w-0 flex-1 truncate font-bold">{live.hello.event.title}</p>
        <LinkBadge status={live.status} />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 flex-col gap-10 px-5 pt-4 pb-12">
        <NameField name={name} setName={setName} required={live.hello.settings.requireName} />
        {needName ? (
          <p className="line-pending p-4">The host asks for your name before you take part.</p>
        ) : (
          audiencePanels.map((p) => <p.Component key={p.id} session={session} />)
        )}
      </main>
      <footer className="perf px-5 py-3 text-sm text-ink-2">
        Event code <span className="tnum font-bold text-ink">{code}</span>
      </footer>
    </div>
  );
}
