import type { CreatedEvent, EventSettings } from '@meetdo/shared';
import { CopyPlus, Settings2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { LinkRow } from '../../components/CopyButton';
import { ErrorText } from '../../components/ErrorText';
import { joinUrl } from '../../components/JoinTicket';
import { api } from '../../lib/api';
import { forgetEvent, saveEvent, savedEvent } from '../../lib/myEvents';
import { useAction } from '../../lib/useAction';
import type { AdminTab, StaffSession } from '../../modules/types';

const toggles: { key: keyof EventSettings; title: string; detail: string }[] = [
  { key: 'audienceNominations', title: 'Nominations from the audience page', detail: 'People who join with the code can nominate on their phone, as well as in the event chat.' },
  { key: 'chatToQa', title: 'Chat questions go to Q&A', detail: 'Chat messages that start with “Q:” or end with a question mark join the Q&A queue.' },
  { key: 'chatToPolls', title: 'Chat letters vote in polls', detail: 'A chat reply of just “A”, “B” or “C” votes in the open multiple-choice poll.' },
  { key: 'qaModeration', title: 'Approve questions before they show', detail: 'New questions wait for a host to approve them.' },
  { key: 'requireName', title: 'Ask the audience for a name', detail: 'People must enter a name before they take part.' },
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
          const ev = await api<CreatedEvent>(`/api/events/${session.eventId}/duplicate`, { body: { title: title.trim() || undefined }, token: session.token });
          saveEvent({ id: ev.id, code: ev.code, title: ev.title, role: 'admin', token: ev.adminToken, operatorToken: ev.operatorToken, createdAt: ev.createdAt });
          // A full load so the dashboard starts fresh with the new event's token.
          window.location.assign(`/admin/${ev.id}`);
        });
      }}
    >
      <label className="label mb-0" htmlFor="dup-title">
        Name for the copy
      </label>
      <input id="dup-title" className="field" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={`${session.hello.event.title} (copy)`} />
      <p className="text-sm text-ink-2">Copies the settings and every nominations round with its nominees and other names, ready to open again. Chat sources, messages and results stay here.</p>
      <button type="submit" className="btn self-start" disabled={a.busy}>
        <CopyPlus size={16} aria-hidden />
        {a.busy ? 'Printing the copy…' : 'Duplicate this event'}
      </button>
      <ErrorText>{a.error}</ErrorText>
    </form>
  );
}

function SettingsTab({ session }: { session: StaffSession }) {
  const navigate = useNavigate();
  const a = useAction();
  const isAdmin = session.role === 'admin';
  const settings = session.hello.settings;
  const [pinned, setPinned] = useState<boolean | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const saved = savedEvent(session.eventId);
  const origin = window.location.origin;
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
        <LinkRow label="Audience" url={joinUrl(code)} hint={`Or go to ${window.location.host} and enter ${code}.`} />
        <LinkRow label="Presenter screen" url={`${origin}/e/${code}/present`} hint="Open on the projector or share this window in your meeting." />
        {isAdmin && saved?.operatorToken && (
          <LinkRow
            label="Operator link"
            url={`${origin}/admin/${session.eventId}#t=${saved.operatorToken}`}
            secret
            hint="For your team: runs nominations, review and chat sources, but cannot change settings or delete the event."
          />
        )}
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
        {!isAdmin && <p className="line-pending p-3 text-sm">Only the event admin can change these.</p>}
        <ul className="flex flex-col gap-2">
          {toggles.map((t) => (
            <li key={t.key}>
              <label className={`flex gap-3 p-3 ${settings[t.key] ? 'line-live' : 'line-hair'} ${isAdmin ? 'cursor-pointer' : ''}`}>
                <input
                  type="checkbox"
                  className="mt-1 size-5 accent-[var(--pink-text)]"
                  checked={settings[t.key]}
                  disabled={!isAdmin || a.busy}
                  onChange={(e) =>
                    a.run(() => api(`/api/events/${session.eventId}/settings`, { method: 'PATCH', body: { [t.key]: e.target.checked }, token: session.token }))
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
                disabled={pinned === null || a.busy}
                onChange={(e) => {
                  const next = e.target.checked;
                  void a.run(async () => {
                    await api(`/api/events/${session.eventId}`, { method: 'PATCH', body: { pinned: next }, token: session.token });
                    setPinned(next);
                  });
                }}
              />
              <span>
                <span className="block font-bold">Keep this event</span>
                <span className="block text-sm text-ink-2">Events are deleted after 30 days without activity unless kept, so results stay available for history.</span>
              </span>
            </label>
            <DuplicateEvent session={session} />
            <div className="perf pt-4">
              <button
                type="button"
                className={`btn ${confirmDelete ? 'btn-pink' : ''}`}
                disabled={a.busy}
                onClick={() => {
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    setTimeout(() => setConfirmDelete(false), 5000);
                    return;
                  }
                  void a.run(async () => {
                    await api(`/api/events/${session.eventId}`, { method: 'DELETE', token: session.token });
                    forgetEvent(session.eventId);
                    navigate('/');
                  });
                }}
              >
                {confirmDelete ? 'Press again to delete everything' : 'Delete event'}
              </button>
              <p className="mt-2 text-sm text-ink-2">Deletes every round, message and result. This cannot be undone.</p>
            </div>
          </div>
        )}
        <ErrorText>{a.error}</ErrorText>
      </section>
    </div>
  );
}

export const settingsAdminTab: AdminTab = { id: 'settings', label: 'Links and settings', icon: Settings2, order: 90, Component: SettingsTab };
