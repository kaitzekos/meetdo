import { MonitorPlay, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { prettyCode } from '../components/JoinTicket';
import { LinkBadge } from '../components/LinkBadge';
import { Logo } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { api } from '../lib/api';
import { saveEvent, savedEvent } from '../lib/myEvents';
import { useLiveEvent, useSocketEvent } from '../lib/socket';
import { useTitle } from '../lib/useTitle';
import type { Role } from '../lib/types';
import { adminTabs } from '../modules/admin';
import type { StaffSession } from '../modules/types';
import { Message } from '../components/Message';

const hashToken = () => new URLSearchParams(window.location.hash.slice(1)).get('t');

/** The staff token comes from the link's #t= fragment, or from this device if the link was opened before. */
function useStaffToken(eventId: string | undefined) {
  const [token] = useState(() =>
    eventId ? (hashToken() ?? savedEvent(eventId)?.token ?? null) : null,
  );
  return token;
}

export function Admin() {
  const { eventId } = useParams();
  const token = useStaffToken(eventId);
  const [role, setRole] = useState<Role | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const live = useLiveEvent(role ? eventId : null, token);
  const [params, setParams] = useSearchParams();
  const [presence, setPresence] = useState<number | null>(null);
  useSocketEvent<{ connected: number }>(live.socket, 'presence', (p) => setPresence(p.connected));

  const tabs = adminTabs.filter((t) => !t.adminOnly || role === 'admin');
  const active = tabs.find((t) => t.id === params.get('tab')) ?? tabs[0]!;
  // New nominations, questions, votes and quiz answers since each tab was last open.
  const [unread, setUnread] = useState<Record<string, number>>({});
  useSocketEvent<{ module: string; count: number }>(
    live.socket,
    'activity',
    ({ module, count }) => {
      if (module !== active.id) setUnread((u) => ({ ...u, [module]: (u[module] ?? 0) + count }));
    },
  );
  if (unread[active.id]) setUnread((u) => ({ ...u, [active.id]: 0 }));

  useEffect(() => {
    if (!eventId || !token) return;
    api<{ event: { id: string; code: string; title: string }; role: Role }>(
      `/api/events/${eventId}/session`,
      { token },
    )
      .then((s) => {
        saveEvent({
          id: s.event.id,
          code: s.event.code,
          title: s.event.title,
          role: s.role,
          token,
        });
        // Saved on this device now, so take the secret out of the address bar and history.
        if (hashToken())
          history.replaceState(null, '', window.location.pathname + window.location.search);
        setRole(s.role);
      })
      .catch((e: Error) => setAuthError(e.message));
  }, [eventId, token]);
  useTitle(live.hello ? `Dashboard · ${live.hello.event.title} · meetdo` : 'Dashboard · meetdo');

  if (!token)
    return (
      <Message title="This dashboard needs its link">
        <p className="text-lg">
          Open the admin or operator link the host shared. It ends with a long code after “#t=”.
        </p>
        <Link to="/" className="btn self-start">
          Go to the start page
        </Link>
      </Message>
    );
  if (authError)
    return (
      <Message title="Can’t open this dashboard">
        <p className="text-lg">{authError}</p>
        <Link to="/" className="btn self-start">
          Go to the start page
        </Link>
      </Message>
    );
  if (live.error)
    return <Message title="Can’t connect">{<p className="text-lg">{live.error}</p>}</Message>;
  if (!live.hello || !role || !eventId) return <Message title="Opening the dashboard…" />;

  const session: StaffSession = {
    eventId,
    token,
    role,
    live,
    hello: live.hello,
    goTo: (tab) => setParams({ tab }),
  };
  const code = live.hello.event.code;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b-2 border-rule">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-3">
          <Logo />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-extrabold">{live.hello.event.title}</h1>
            <p className="text-sm text-ink-2">
              Code <span className="tnum font-bold text-ink">{prettyCode(code)}</span> ·{' '}
              {role === 'admin' ? 'Admin' : 'Operator'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {presence !== null && (
              <span
                className="inline-flex items-center gap-1.5 text-sm font-bold"
                title="People on the meetdo page right now"
              >
                <Users size={16} aria-hidden />
                <span className="tnum">{presence}</span>
                <span className="sr-only">people connected</span>
              </span>
            )}
            <LinkBadge status={live.status} />
            <a className="btn btn-sm" href={`/e/${code}/present`} target="_blank" rel="noreferrer">
              <MonitorPlay size={16} aria-hidden />
              Presenter screen
            </a>
            <ThemeToggle />
          </div>
        </div>
        <nav aria-label="Dashboard" className="flex gap-1 overflow-x-auto px-5 pt-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            const current = t.id === active.id;
            const fresh = current ? 0 : (unread[t.id] ?? 0);
            return (
              <button
                key={t.id}
                type="button"
                aria-current={current ? 'page' : undefined}
                onClick={() => setParams({ tab: t.id })}
                className={`-mb-0.5 flex shrink-0 items-center gap-2 border-2 px-4 py-2 font-bold focus-visible:outline-offset-[-5px] ${current ? 'border-rule border-b-paper bg-paper' : fresh ? 'tab-alert' : 'border-transparent text-ink-2 hover:text-ink'}`}
              >
                <Icon size={18} aria-hidden />
                {t.label}
                {fresh > 0 && (
                  // Keyed by the count so each new arrival pops the badge again.
                  <span key={fresh} className="count-badge tnum">
                    {fresh > 99 ? '99+' : fresh}
                    <span className="sr-only"> new</span>
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>
      <main className="flex-1 px-5 py-6">
        <active.Component session={session} />
      </main>
    </div>
  );
}
