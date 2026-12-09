import type { CreatedEvent, EventSettings } from '@meetdo/shared';
import { CopyPlus, Globe, KeyRound, Settings2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ConfirmButton } from '../../components/ConfirmButton';
import { LinkRow } from '../../components/CopyButton';
import { ErrorText } from '../../components/ErrorText';
import { joinUrl } from '../../components/JoinTicket';
import { useAnnouncer } from '../../components/LiveRegion';
import { api } from '../../lib/api';
import { refreshServerAddresses, useJoinAddress } from '../../lib/joinAddress';
import { forgetEvent, saveEvent, savedEvent } from '../../lib/myEvents';
import { useAction } from '../../lib/useAction';
import type { AdminTab, StaffSession } from '../../modules/types';

const toggles: { key: keyof EventSettings; title: string; detail: string }[] = [
  {
    key: 'audienceNominations',
    title: 'Nominations from the audience page',
    detail:
      'People who join with the code can nominate on their phone, as well as in the event chat.',
  },
  {
    key: 'chatToQa',
    title: 'Chat questions go to Q&A',
    detail: 'Chat messages that start with “Q:” or end with a question mark join the Q&A queue.',
  },
  {
    key: 'chatToPolls',
    title: 'Chat letters vote in polls',
    detail: 'A chat reply of just “A”, “B” or “C” votes in the open multiple-choice poll.',
  },
  {
    key: 'qaModeration',
    title: 'Approve questions before they show',
    detail: 'New questions wait for a host to approve them.',
  },
  {
    key: 'requireName',
    title: 'Ask the audience for a name',
    detail: 'People must enter a name before they take part.',
  },
];

/** Same settings and nominations rounds (nominees and other names), in a new event with its own code and links. */
function DuplicateEvent({ session }: { session: StaffSession }) {
  const a = useAction();
  const [title, setTitle] = useState('');
  return (
    <form
      className="perf flex flex-col gap-2 pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        void a.run(async () => {
          const ev = await api<CreatedEvent>(`/api/events/${session.eventId}/duplicate`, {
            body: { title: title.trim() || undefined },
            token: session.token,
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
          // A full load so the dashboard starts fresh with the new event's token.
          window.location.assign(`/admin/${ev.id}`);
        });
      }}
    >
      <label className="label mb-0" htmlFor="dup-title">
        Name for the copy
      </label>
      <input
        id="dup-title"
        className="field"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={120}
        placeholder={`${session.hello.event.title} (copy)`}
        aria-describedby={a.error ? 'dup-hint dup-error' : 'dup-hint'}
        aria-invalid={Boolean(a.error) || undefined}
      />
      <p id="dup-hint" className="text-sm text-ink-2">
        Copies the settings and every nominations round with its nominees and other names, ready to
        open again. Chat sources, messages and results stay here.
      </p>
      <button type="submit" className="btn self-start" aria-disabled={a.busy}>
        <CopyPlus size={16} aria-hidden />
        {a.busy ? 'Printing the copy…' : 'Duplicate this event'}
      </button>
      <ErrorText id="dup-error">{a.error}</ErrorText>
    </form>
  );
}

/** The team's operator link. A new one turns the old one off at once, so it asks for a second press. */
function OperatorLink({ session, origin }: { session: StaffSession; origin: string }) {
  const a = useAction();
  const live = useAnnouncer();
  const [token, setToken] = useState(() => savedEvent(session.eventId)?.operatorToken);
  return (
    <div className="flex flex-col gap-2">
      {token ? (
        <LinkRow
          label="Operator link"
          url={`${origin}/admin/${session.eventId}#t=${token}`}
          secret
          hint="For your team: runs nominations, review and chat sources, but cannot change settings or delete the event."
        />
      ) : (
        <div className="flex flex-col gap-1">
          <span className="label mb-0">Operator link</span>
          <span className="text-sm text-ink-2">
            Make a link for your team. Making a new one turns off the old one.
          </span>
        </div>
      )}
      <ConfirmButton
        className="btn btn-sm self-start"
        label="New operator link"
        confirm="Press again: the old link stops working"
        icon={<KeyRound size={16} aria-hidden />}
        busy={a.busy}
        onConfirm={() =>
          void a.run(async () => {
            const { operatorToken } = await api<{ operatorToken: string }>(
              `/api/events/${session.eventId}/operator-link`,
              { body: {}, token: session.token },
            );
            const ev = session.hello.event;
            saveEvent({
              id: session.eventId,
              code: ev.code,
              title: ev.title,
              role: 'admin',
              token: session.token,
              operatorToken,
            });
            setToken(operatorToken);
            live.say('New operator link ready. The old one no longer works.');
          })
        }
      />
      <ErrorText>{a.error}</ErrorText>
      {live.region}
    </div>
  );
}

const SHARE_GUIDE =
  'https://github.com/kaitzekos/meetdo/blob/main/docs/deploy/cloudflare-tunnel.md';

/**
 * Who can open the links below, and the "Share publicly" button that gives this server a free public address
 * (a Cloudflare quick tunnel) so people anywhere can join. Hidden when the server already has a PUBLIC_URL.
 */
function ReachPanel({ session, isAdmin }: { session: StaffSession; isAdmin: boolean }) {
  const address = useJoinAddress();
  const a = useAction();
  const share = address.share;
  if (!address.ready) return null;

  const send = (action: 'start' | 'stop') =>
    void a.run(async () => {
      try {
        await api(`/api/events/${session.eventId}/share`, {
          body: { action },
          token: session.token,
        });
      } finally {
        await refreshServerAddresses();
      }
    });

  if (share?.status === 'on' && share.url) {
    return (
      <div className="line-live flex flex-col gap-2 p-3 text-sm">
        <p className="font-bold">Anyone, anywhere can join.</p>
        <p>
          meetdo is shared through Cloudflare at <strong>{new URL(share.url).host}</strong>. The
          address works while meetdo keeps running on this computer, and it changes each time you
          share.
        </p>
        {isAdmin && (
          <button
            type="button"
            className="btn btn-sm self-start"
            aria-disabled={a.busy}
            onClick={() => send('stop')}
          >
            <Globe size={16} aria-hidden /> Stop sharing
          </button>
        )}
        <ErrorText>{a.error}</ErrorText>
      </div>
    );
  }
  if (address.reach === 'public') return null;

  const starting = a.busy || share?.status === 'starting';
  const host = new URL(address.origin).host;
  return (
    <div className="line-pending flex flex-col gap-2 p-3 text-sm">
      <p className="font-bold">
        {address.reach === 'this-computer'
          ? 'Only this computer can open these links.'
          : 'These links only work on the same Wi-Fi as this computer.'}
      </p>
      {share ? (
        <>
          <p>
            {address.reach === 'this-computer'
              ? `${host} does not work on anyone else's phone. `
              : 'People joining from somewhere else, such as a Zoom call, cannot open them. '}
            Share meetdo publicly to get a free https address that works for everyone, anywhere.
          </p>
          {isAdmin ? (
            <button
              type="button"
              className="btn btn-sm self-start"
              aria-disabled={starting}
              onClick={() => send('start')}
            >
              <Globe size={16} aria-hidden />{' '}
              {starting ? 'Getting a public address…' : 'Share publicly'}
            </button>
          ) : (
            <p className="text-ink-2">Ask the event admin to share it publicly.</p>
          )}
          {starting && (
            <p className="text-ink-2" role="status">
              The first time, meetdo downloads Cloudflare&apos;s free tunnel program. This can take
              a minute.
            </p>
          )}
          {share.status === 'error' && share.error && !a.busy && (
            <ErrorText>{share.error}</ErrorText>
          )}
          <ErrorText>{a.error}</ErrorText>
        </>
      ) : (
        <p>
          For people joining from somewhere else, give meetdo a public address with a free{' '}
          <a className="underline" href={SHARE_GUIDE} target="_blank" rel="noreferrer">
            Cloudflare Tunnel
          </a>{' '}
          or put it on a server.
        </p>
      )}
    </div>
  );
}

function SettingsTab({ session }: { session: StaffSession }) {
  const navigate = useNavigate();
  const a = useAction();
  const isAdmin = session.role === 'admin';
  const settings = session.hello.settings;
  const [pinned, setPinned] = useState<boolean | null>(null);
  const address = useJoinAddress();
  const origin = address.origin;
  const code = session.hello.event.code;

  useEffect(() => {
    api<{ pinned: boolean }>(`/api/events/${session.eventId}/session`, { token: session.token })
      .then((s) => setPinned(s.pinned))
      .catch(() => {});
  }, [session.eventId, session.token]);

  return (
    <div className="grid gap-10 lg:grid-cols-2">
      <section className="flex flex-col gap-5" aria-labelledby="links-title">
        <h2 id="links-title" className="display text-4xl">
          Links
        </h2>
        <ReachPanel session={session} isAdmin={isAdmin} />
        <LinkRow
          label="Audience"
          url={joinUrl(origin, code)}
          hint={`Or go to ${new URL(origin).host} and enter ${code}.`}
        />
        <LinkRow
          label="Presenter screen"
          url={`${origin}/e/${code}/present`}
          hint="Open on the projector or share this window in your meeting."
        />
        {isAdmin && <OperatorLink session={session} origin={origin} />}
        {isAdmin && (
          <LinkRow
            label="Admin link"
            url={`${origin}/admin/${session.eventId}#t=${session.token}`}
            secret
            hint="Full control. Keep it to yourself; anyone with it can delete the event."
          />
        )}
      </section>

      <section className="flex flex-col gap-5" aria-labelledby="settings-title">
        <h2 id="settings-title" className="display text-4xl">
          Event settings
        </h2>
        {!isAdmin && (
          <p className="line-pending p-3 text-sm">Only the event admin can change these.</p>
        )}
        <ul className="flex flex-col gap-2">
          {toggles.map((t) => (
            <li key={t.key}>
              <label
                className={`flex gap-3 p-3 ${settings[t.key] ? 'line-live' : 'line-hair'} ${isAdmin ? 'cursor-pointer' : ''}`}
              >
                <input
                  type="checkbox"
                  className="mt-1 size-5 accent-[var(--pink-text)]"
                  checked={settings[t.key]}
                  disabled={!isAdmin}
                  aria-disabled={a.busy}
                  onChange={(e) =>
                    a.run(() =>
                      api(`/api/events/${session.eventId}/settings`, {
                        method: 'PATCH',
                        body: { [t.key]: e.target.checked },
                        token: session.token,
                      }),
                    )
                  }
                />
                <span>
                  <span className="block font-bold">{t.title}</span>
                  <span className="block text-sm text-ink-2">{t.detail}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>

        {isAdmin && (
          <div className="ticket flex flex-col gap-4 p-4">
            <label className="flex cursor-pointer gap-3">
              <input
                type="checkbox"
                className="mt-1 size-5 accent-[var(--pink-text)]"
                checked={pinned ?? false}
                disabled={pinned === null}
                aria-disabled={a.busy}
                onChange={(e) => {
                  const next = e.target.checked;
                  void a.run(async () => {
                    await api(`/api/events/${session.eventId}`, {
                      method: 'PATCH',
                      body: { pinned: next },
                      token: session.token,
                    });
                    setPinned(next);
                  });
                }}
              />
              <span>
                <span className="block font-bold">Keep this event</span>
                <span className="block text-sm text-ink-2">
                  Events are deleted after 30 days without activity unless kept, so results stay
                  available for history.
                </span>
              </span>
            </label>
            <DuplicateEvent session={session} />
            <div className="perf pt-4">
              <ConfirmButton
                className="btn"
                armedClassName="btn-pink"
                label="Delete event"
                confirm="Press again to delete everything"
                busy={a.busy}
                onConfirm={() =>
                  void a.run(async () => {
                    await api(`/api/events/${session.eventId}`, {
                      method: 'DELETE',
                      token: session.token,
                    });
                    forgetEvent(session.eventId);
                    navigate('/');
                  })
                }
              />
              <p className="mt-2 text-sm text-ink-2">
                Deletes every round, message and result. This cannot be undone.
              </p>
            </div>
          </div>
        )}
        <ErrorText>{a.error}</ErrorText>
      </section>
    </div>
  );
}

export const settingsAdminTab: AdminTab = {
  id: 'settings',
  label: 'Links and settings',
  icon: Settings2,
  order: 90,
  Component: SettingsTab,
};
