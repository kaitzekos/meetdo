import type { EventPublic } from '@meetdo/shared';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { LinkBadge } from '../components/LinkBadge';
import { LogoMark } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { ApiError, api } from '../lib/api';
import { useLiveEvent } from '../lib/socket';
import { useTitle } from '../lib/useTitle';
import { audiencePanels } from '../modules';
import type { AudienceSession } from '../modules/types';

const NAME_KEY = 'meetdo:name';

/** Resolve a 6-digit code to an event id, with a clear message when it does not exist. */
export function useEventByCode(code: string | undefined) {
  const [event, setEvent] = useState<EventPublic | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  useEffect(() => {
    if (!code) return;
    api<{ event: EventPublic }>(`/api/events/by-code/${code}`)
      .then((r) => setEvent(r.event))
      .catch((e: Error) => {
        setNotFound(e instanceof ApiError && e.status === 404);
        setError(e.message);
      });
  }, [code]);
  return { event, error, errorTitle: notFound ? 'Event not found' : 'Can’t open this event' };
}

export function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-6">
      <h1 className="display text-5xl">{title}</h1>
      {children}
    </main>
  );
}

/** "Posting as …" in one line; tap to change. When the host requires a name and none is set, it opens and stays open until one is given. */
function PostingAs({
  name,
  setName,
  required,
}: {
  name: string;
  setName(v: string): void;
  required: boolean;
}) {
  const missing = required && !name.trim();
  const [open, setOpen] = useState(missing);
  const [focus, setFocus] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open && focus) inputRef.current?.focus();
  }, [open, focus]);

  if (!open && !missing)
    return (
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 break-words">
          <span className="text-ink-2">Posting as </span>
          <span className="font-bold">{name.trim() || 'Anonymous'}</span>
        </p>
        <button
          type="button"
          className="btn btn-sm shrink-0"
          aria-expanded={false}
          onClick={() => {
            setOpen(true);
            setFocus(true);
          }}
        >
          {name.trim() ? 'Change' : 'Add your name'}
        </button>
      </div>
    );
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!missing) setOpen(false);
      }}
    >
      <div className="min-w-0 flex-1">
        <label htmlFor="your-name" className="label">
          {required ? 'Your name (the host asks for one)' : 'Your name (optional)'}
        </label>
        <input
          id="your-name"
          ref={inputRef}
          className="field"
          value={name}
          maxLength={80}
          autoComplete="name"
          enterKeyHint="done"
          onChange={(e) => {
            setName(e.target.value);
            localStorage.setItem(NAME_KEY, e.target.value);
          }}
          placeholder="Shown with what you send"
        />
      </div>
      <button type="submit" className="btn shrink-0" disabled={missing}>
        Done
      </button>
    </form>
  );
}

const PANEL_LABEL: Record<string, string> = {
  polls: 'Poll',
  quiz: 'Quiz',
  nominations: 'Nominate',
  qa: 'Questions',
};

/**
 * The activity the host has on the presenter leads; anything else running sits behind a compact switch below it.
 * Every panel stays mounted (drafts and votes survive switching); a panel that renders nothing is left out.
 */
function Activities({ session }: { session: AudienceSession }) {
  const ref = useRef<HTMLDivElement>(null);
  const [running, setRunning] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);

  useLayoutEffect(() => {
    const slots = Array.from(
      ref.current?.querySelectorAll<HTMLElement>(':scope > [data-panel]') ?? [],
    );
    const measure = () => {
      const ids = slots.filter((el) => el.childElementCount > 0).map((el) => el.dataset.panel!);
      setRunning((prev) => (prev.join() === ids.join() ? prev : ids));
    };
    measure();
    const mo = new MutationObserver(measure);
    for (const el of slots) mo.observe(el, { childList: true });
    return () => mo.disconnect();
  }, []);

  const onScreen = session.hello.activeItem?.module;
  const leadId = onScreen && running.includes(onScreen) ? onScreen : running[0];
  const others = running.filter((id) => id !== leadId);
  const shown = picked && others.includes(picked) ? picked : others[0];

  return (
    <div ref={ref} className="flex flex-col gap-8">
      {audiencePanels.map((p) => (
        <div
          key={p.id}
          id={`panel-${p.id}`}
          data-panel={p.id}
          hidden={p.id !== leadId && p.id !== shown}
          style={{ order: p.id === leadId ? 0 : 2 }}
        >
          <p.Component session={session} />
        </div>
      ))}
      {others.length > 0 && (
        <nav
          aria-label="Also running"
          className="perf flex flex-col gap-3 pt-5"
          style={{ order: 1 }}
        >
          <p className="font-bold">Also running</p>
          {others.length > 1 && (
            <div role="group" aria-label="Show" className="flex">
              {others.map((id, i) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={id === shown}
                  aria-controls={`panel-${id}`}
                  onClick={() => setPicked(id)}
                  className={`btn min-w-0 flex-1 px-2 ${i ? '-ml-0.5' : ''} ${id === shown ? 'btn-yellow' : ''}`}
                >
                  {PANEL_LABEL[id] ?? id}
                </button>
              ))}
            </div>
          )}
        </nav>
      )}
      {!running.length && (
        <p className="line-pending p-4 text-ink-2">
          Nothing is running yet. What the host starts will show up here.
        </p>
      )}
    </div>
  );
}

export function Audience() {
  const { code } = useParams();
  const { event, error, errorTitle } = useEventByCode(code);
  const live = useLiveEvent(event?.id);
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const title = live.hello?.event.title ?? event?.title;
  useTitle(title ? `${title} · meetdo` : 'Join · meetdo');

  if (error)
    return (
      <Message title={errorTitle}>
        <p className="text-lg">{error}</p>
        <Link to="/" className="btn self-start">
          Try another code
        </Link>
      </Message>
    );
  if (live.error)
    return <Message title="Can’t join">{<p className="text-lg">{live.error}</p>}</Message>;
  if (!live.hello) return <Message title="Joining…" />;

  const session: AudienceSession = { code: code!, live, hello: live.hello, name: name.trim() };
  const needName = live.hello.settings.requireName && !name.trim();

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <header className="flex items-start gap-3 px-5 pt-4 pb-3">
        <Link to="/" aria-label="meetdo home" className="shrink-0 pt-0.5">
          <LogoMark size={26} />
        </Link>
        <h1 className="min-w-0 flex-1 pt-0.5 leading-snug font-bold break-words">
          {live.hello.event.title}
        </h1>
        <LinkBadge status={live.status} />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 flex-col gap-8 px-5 pt-2 pb-12">
        <PostingAs name={name} setName={setName} required={live.hello.settings.requireName} />
        {needName ? (
          <p className="line-pending p-4">The host asks for your name before you take part.</p>
        ) : (
          <Activities session={session} />
        )}
      </main>
      <footer className="perf px-5 py-3 text-sm text-ink-2">
        Event code <span className="tnum font-bold text-ink">{code}</span>
      </footer>
    </div>
  );
}
