import type { CreatedEvent, EventSummary } from '@meetdo/shared';
import { ArrowRight, Pin, Ticket } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ErrorText } from '../components/ErrorText';
import { Logo } from '../components/Logo';
import { Riso } from '../components/Riso';
import { ThemeToggle } from '../components/ThemeToggle';
import { api } from '../lib/api';
import { forgetEvent, saveEvent, savedEvents, type SavedEvent } from '../lib/myEvents';
import { useAction } from '../lib/useAction';
import { useTitle } from '../lib/useTitle';

function JoinForm() {
  const navigate = useNavigate();
  const a = useAction();
  const [code, setCode] = useState('');
  const digits = code.replace(/\D/g, '').slice(0, 6);

  return (
    <form
      className="flex w-full max-w-xl flex-col items-center gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (digits.length !== 6) return a.setError('Event codes have 6 digits.');
        void a.run(async () => {
          await api(`/api/events/by-code/${digits}`);
          navigate(`/e/${digits}`);
        });
      }}
    >
      <h1 className="display text-center text-[clamp(3rem,11vw,6rem)]">
        <label htmlFor="code">
          <Riso>Got a code?</Riso>
        </label>
      </h1>
      <div className="relative w-full">
        <span aria-hidden className="halftone absolute inset-0 translate-x-3 translate-y-3" />
        <input
          id="code"
          className="display tnum relative w-full border-[3px] border-rule bg-paper px-4 py-4 text-center text-[clamp(3rem,12vw,5.5rem)] tracking-[0.08em]"
          style={{ fontStretch: '100%' }}
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9 ]*"
          placeholder="000 000"
          value={digits.length > 3 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : digits}
          onChange={(e) => {
            setCode(e.target.value);
            a.setError(null);
          }}
          aria-describedby="code-help"
        />
      </div>
      <p id="code-help" className="text-center text-ink-2">
        The 6-digit code is on the presenter’s screen.
      </p>
      <button
        type="submit"
        className="btn btn-pink min-h-14 w-full max-w-xs text-xl"
        disabled={a.busy}
      >
        {a.busy ? 'Finding it…' : 'Join'}
        <ArrowRight size={22} strokeWidth={2.5} aria-hidden />
      </button>
      <ErrorText>{a.error}</ErrorText>
    </form>
  );
}

function HostTicket() {
  const navigate = useNavigate();
  const a = useAction();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<{ createPasswordRequired: boolean }>('/api/server')
      .then((s) => setNeedsPassword(s.createPasswordRequired))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (open) titleRef.current?.focus();
  }, [open]);

  return (
    <section className="ticket w-full max-w-xl rotate-[0.6deg]" aria-labelledby="host-title">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
        aria-expanded={open}
        aria-controls="host-form"
        onClick={() => setOpen((v) => !v)}
      >
        <span>
          <span id="host-title" className="display block text-3xl" style={{ fontStretch: '100%' }}>
            Host an event
          </span>
          <span className="block text-ink-2">
            Live nominations, Q&amp;A, polls and quizzes. Free, no account needed.
          </span>
        </span>
        <Ticket size={32} strokeWidth={2} aria-hidden className="shrink-0" />
      </button>
      {open && (
        <form
          id="host-form"
          className="perf flex flex-col gap-4 px-5 pt-4 pb-5"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              const ev = await api<CreatedEvent>('/api/events', {
                body: { title: title.trim(), password: password || undefined },
              });
              saveEvent({
                id: ev.id,
                code: ev.code,
                title: ev.title,
                role: 'admin',
                token: ev.adminToken,
                operatorToken: ev.operatorToken,
                createdAt: ev.createdAt,
              });
              navigate(`/admin/${ev.id}`);
            });
          }}
        >
          <div>
            <label className="label" htmlFor="ev-title">
              Event name
            </label>
            <input
              id="ev-title"
              ref={titleRef}
              className="field"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              required
              placeholder="Awards Night 2026"
            />
          </div>
          {needsPassword && (
            <div>
              <label className="label" htmlFor="ev-pass">
                Server password
              </label>
              <input
                id="ev-pass"
                type="password"
                className="field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
              <p className="mt-1 text-sm text-ink-2">
                Whoever runs this server set a password for creating events.
              </p>
            </div>
          )}
          <button
            type="submit"
            className="btn btn-yellow self-start"
            disabled={a.busy || !title.trim()}
          >
            {a.busy ? 'Printing your event…' : 'Create event'}
          </button>
          <ErrorText>{a.error}</ErrorText>
        </form>
      )}
    </section>
  );
}

const createdLabel = (ts: number) =>
  new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

function MyEvents() {
  const [list, setList] = useState<SavedEvent[]>(() => savedEvents());
  // Fresh title, created date and "kept" flag from the server, when the event still exists.
  const [summaries, setSummaries] = useState<Record<string, EventSummary>>({});
  useEffect(() => {
    for (const e of savedEvents())
      api<EventSummary>(`/api/events/${e.id}/summary`, { token: e.token })
        .then((s) => setSummaries((m) => ({ ...m, [e.id]: s })))
        .catch(() => {});
  }, []);
  if (!list.length) return null;
  return (
    <section className="w-full max-w-xl" aria-labelledby="mine-title">
      <h2 id="mine-title" className="mb-3 text-lg font-bold">
        Your events on this device
      </h2>
      <ul className="flex flex-col gap-2">
        {list.map((e) => {
          const s = summaries[e.id];
          const createdAt = s?.createdAt ?? e.createdAt;
          return (
            <li key={e.id} className="line-hair flex items-center gap-3 px-3 py-2">
              <Link to={`/admin/${e.id}`} className="min-w-0 flex-1 font-bold">
                <span className="flex items-center gap-1.5">
                  <span className="truncate">{s?.title ?? e.title}</span>
                  {s?.pinned && (
                    <span className="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-pink-text">
                      <Pin size={14} strokeWidth={2.5} aria-hidden />
                      Kept
                    </span>
                  )}
                </span>
                <span className="tnum block text-sm font-normal text-ink-2">
                  {e.code} · {e.role === 'admin' ? 'Admin' : 'Operator'}
                  {createdAt ? ` · Created ${createdLabel(createdAt)}` : ''}
                </span>
              </Link>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  forgetEvent(e.id);
                  setList(savedEvents());
                }}
                aria-label={`Forget ${e.title} on this device`}
              >
                Forget
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Home() {
  useTitle('meetdo · live Q&A, polls and nominations');
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between px-5 py-4">
        <Logo />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 flex-col items-center gap-12 px-5 pt-[6vh] pb-16">
        <JoinForm />
        <HostTicket />
        <MyEvents />
      </main>
      <footer className="perf px-5 py-4 text-center text-sm text-ink-2">
        meetdo is open source for non-commercial use.{' '}
        <a href="https://github.com/kaitzekos/meetdo" className="font-bold text-ink underline">
          Source and license
        </a>
      </footer>
    </div>
  );
}
