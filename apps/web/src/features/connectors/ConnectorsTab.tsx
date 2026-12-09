import { Plug, PlugZap, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton';
import { ErrorText } from '../../components/ErrorText';
import { useAnnouncer } from '../../components/LiveRegion';
import { api } from '../../lib/api';
import { ago } from '../../lib/time';
import { useAction } from '../../lib/useAction';
import { useRefocusList } from '../../lib/useRefocus';
import type { AdminTab, StaffSession } from '../../modules/types';
import { useConnectors, useNow, statusText, type ConnectorView } from './hooks';
import {
  CheckResultLine,
  PublicAddressNotice,
  usePublicAddress,
  type CheckResult,
} from './CheckResult';
import { connectorKinds, kindTitle, needText, offeredKinds, type ConnectorKindUi } from './kinds';

/** One line across the top of the dashboard: is chat flowing in? */
export function ConnectorTicker({ session }: { session: StaffSession }) {
  const list = useConnectors(session).filter((c) => c.enabled);
  const now = useNow();
  const news = useAnnouncer();
  // The "last message" times tick silently; only a change of state is read out, like "Zoom: Needs attention".
  // Receiving and Quiet swap whenever chat pauses, so those swaps stay quiet too.
  const statuses = useRef(new Map(list.map((c) => [c.id, c.status])));
  const signature = list.map((c) => `${c.id}=${c.status}`).join(' ');
  useEffect(() => {
    const changed: string[] = [];
    for (const c of list) {
      const before = statuses.current.get(c.id);
      const routine =
        (before === 'receiving' || before === 'quiet') &&
        (c.status === 'receiving' || c.status === 'quiet');
      if (before !== undefined && before !== c.status && !routine)
        changed.push(`${c.label || kindTitle(c.kind)}: ${statusText[c.status] ?? c.status}.`);
    }
    statuses.current = new Map(list.map((c) => [c.id, c.status]));
    if (changed.length) news.say(changed.join(' '));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when a status changes, not on every list copy
  }, [signature]);

  if (!list.length) {
    return (
      <div className="line-pending flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
        <span className="font-bold">No chat source connected.</span>
        <span className="text-ink-2">
          Nominations still work from the audience page and pasted chat logs.
        </span>
        <button
          type="button"
          className="ml-auto font-bold underline"
          onClick={() => session.goTo('connectors')}
        >
          Connect a chat source
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Chat sources">
      {list.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => session.goTo('connectors')}
          className={`flex items-center gap-2 px-3 py-1.5 text-left text-sm ${c.status === 'receiving' || c.status === 'connected' ? 'line-live' : 'line-pending'}`}
        >
          <StatusInk status={c.status} />
          <span className="font-bold">{c.label || kindTitle(c.kind)}</span>
          <span className="text-ink-2">
            {statusText[c.status] ?? c.status} · last message {ago(c.lastMessageAt, now)}
          </span>
        </button>
      ))}
      {news.region}
    </div>
  );
}

function StatusInk({ status }: { status: string }) {
  if (status === 'receiving') return <span aria-hidden className="size-2.5 bg-pink" />;
  if (status === 'error') return <span aria-hidden className="size-2.5 bg-ink" />;
  return <span aria-hidden className="size-2.5 border-2 border-dashed border-rule" />;
}

/** Seconds after which a source that has never received anything gets a nudge. */
const STUCK_MS = 2 * 60_000;

/** Runs a Test connection and keeps its answer; any change to what was tested clears it. */
function useCheck(run: () => Promise<CheckResult>, resetKey: string) {
  const [answer, setAnswer] = useState<{ key: string; result: CheckResult } | null>(null);
  const a = useAction();
  const result = answer?.key === resetKey ? answer.result : null;
  return {
    result,
    busy: a.busy,
    error: a.error,
    test: () => a.run(async () => setAnswer({ key: resetKey, result: await run() })),
  };
}

function TestButton({ check, small }: { check: ReturnType<typeof useCheck>; small?: boolean }) {
  return (
    <button
      type="button"
      className={`btn ${small ? 'btn-sm' : ''}`}
      aria-disabled={check.busy}
      onClick={() => {
        if (!check.busy) void check.test();
      }}
    >
      <PlugZap size={small ? 16 : 18} aria-hidden />
      {check.busy ? 'Testing…' : 'Test connection'}
    </button>
  );
}

function ConnectorCard({
  c,
  session,
  now,
  address,
  onLeave,
}: {
  c: ConnectorView;
  session: StaffSession;
  now: number;
  address: ReturnType<typeof usePublicAddress>;
  onLeave(): void;
}) {
  const kind = connectorKinds.find((k) => k.kind === c.kind);
  const a = useAction();
  const check = useCheck(
    () =>
      api<CheckResult>(`/api/connectors/${c.id}/check`, {
        body: { origin: window.location.origin },
        token: session.token,
      }),
    c.id,
  );
  const stuck =
    c.enabled && !c.lastMessageAt && c.status === 'idle' && now - c.createdAt > STUCK_MS;
  return (
    <li
      className={`ticket flex flex-col gap-3 p-4 ${c.enabled ? '' : 'opacity-70'}`}
      data-item
      tabIndex={-1}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">{c.label || kindTitle(c.kind)}</h3>
          <p className="text-sm text-ink-2">
            {kindTitle(c.kind)} · {c.enabled ? (statusText[c.status] ?? c.status) : 'Turned off'} ·
            last message {ago(c.lastMessageAt, now)}
          </p>
          {c.statusDetail && <p className="mt-1 text-sm font-bold">{c.statusDetail}</p>}
          {kind?.card && <div className="mt-2">{kind.card(c)}</div>}
          {stuck && !check.result && (
            <p className="mt-1 text-sm text-ink-2">
              Nothing has arrived yet. Press Test connection to see what is missing.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <TestButton check={check} small />
          <button
            type="button"
            className="btn btn-sm"
            aria-disabled={a.busy}
            onClick={() =>
              a.run(() =>
                api(`/api/connectors/${c.id}`, {
                  method: 'PATCH',
                  body: { enabled: !c.enabled },
                  token: session.token,
                }),
              )
            }
          >
            {c.enabled ? (kind?.toggle?.off ?? 'Turn off') : (kind?.toggle?.on ?? 'Turn on')}
          </button>
          <ConfirmButton
            label="Remove"
            confirm="Press again to remove"
            icon={<Trash2 size={16} aria-hidden />}
            armedClassName="btn-pink"
            busy={a.busy}
            onConfirm={() => {
              onLeave();
              void a.run(() =>
                api(`/api/connectors/${c.id}`, { method: 'DELETE', token: session.token }),
              );
            }}
          />
        </div>
      </div>
      <div aria-live="polite">{check.result && <CheckResultLine result={check.result} />}</div>
      <ErrorText>{check.error}</ErrorText>
      {kind?.needs?.includes('public-url') && address.problem && c.enabled && (
        <PublicAddressNotice problem={address.problem} />
      )}
      {kind && (
        <details>
          <summary className="cursor-pointer font-bold">Setup steps</summary>
          <div className="mt-3">
            {kind.setup({
              connectorId: c.id,
              eventId: session.eventId,
              origin: window.location.origin,
            })}
          </div>
        </details>
      )}
      <ErrorText>{a.error}</ErrorText>
    </li>
  );
}

function KindOption({ k }: { k: ConnectorKindUi }) {
  return (
    <span>
      <span className="block font-bold">{k.title}</span>
      <span className="block text-sm text-ink-2">{k.blurb}</span>
      <span className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
        {k.needs?.map((n) => (
          <span key={n} className="line-hair px-1.5 py-0.5">
            {needText[n]}
          </span>
        ))}
        {k.liveTested ? (
          <span className="line-live px-1.5 py-0.5 font-bold">Tested live {k.liveTested}</span>
        ) : (
          <span className="py-0.5 text-ink-2">Not tested live yet</span>
        )}
      </span>
    </span>
  );
}

function AddConnector({
  session,
  address,
}: {
  session: StaffSession;
  address: ReturnType<typeof usePublicAddress>;
}) {
  const offered = offeredKinds();
  const [kind, setKind] = useState(offered[0]!.kind);
  const [label, setLabel] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [created, setCreated] = useState<{ id: string; kind: string; ingestToken: string } | null>(
    null,
  );
  const a = useAction();
  const ui = connectorKinds.find((k) => k.kind === kind)!;
  // The form and the setup steps replace each other; focus follows to the new heading.
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    heading.current?.focus();
  }, [created]);
  const check = useCheck(
    () =>
      api<CheckResult>(`/api/events/${session.eventId}/connectors/check`, {
        body: { kind, config: values, origin: window.location.origin },
        token: session.token,
      }),
    `${kind}\n${JSON.stringify(values)}`,
  );

  if (created) {
    const createdUi = connectorKinds.find((k) => k.kind === created.kind)!;
    return (
      <section className="ticket flex flex-col gap-4 p-5">
        <h3 ref={heading} tabIndex={-1} className="text-xl font-bold">
          Added. Finish setup now
        </h3>
        {createdUi.setup({
          connectorId: created.id,
          eventId: session.eventId,
          ingestToken: created.ingestToken,
          origin: window.location.origin,
        })}
        <button
          type="button"
          className="btn self-start"
          onClick={() => {
            moveFocus.current = true;
            setCreated(null);
          }}
        >
          Done
        </button>
      </section>
    );
  }

  return (
    <form
      className="ticket flex flex-col gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void a.run(async () => {
          const res = await api<{ connector: ConnectorView; ingestToken: string }>(
            `/api/events/${session.eventId}/connectors`,
            {
              body: { kind, label: label.trim(), config: values },
              token: session.token,
            },
          );
          moveFocus.current = true;
          setCreated({ id: res.connector.id, kind, ingestToken: res.ingestToken });
          setLabel('');
          setValues({});
        });
      }}
    >
      <h3 ref={heading} tabIndex={-1} className="text-xl font-bold">
        Add a chat source
      </h3>
      <fieldset className="flex flex-col gap-2">
        <legend className="label">Where does the chat happen?</legend>
        {offered.map((k) => (
          <label
            key={k.kind}
            className={`flex cursor-pointer gap-3 p-3 ${kind === k.kind ? 'line-live bg-wash' : 'line-hair'}`}
          >
            <input
              type="radio"
              name="kind"
              value={k.kind}
              checked={kind === k.kind}
              onChange={() => setKind(k.kind)}
              className="mt-1 accent-[var(--pink-text)]"
            />
            <KindOption k={k} />
          </label>
        ))}
      </fieldset>
      <div>
        <label className="label" htmlFor="c-label">
          Name on the dashboard (optional)
        </label>
        <input
          id="c-label"
          className="field"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={120}
          placeholder={ui.title}
        />
      </div>
      {ui.fields.map((f, i) => (
        <div key={f.key}>
          <label className="label" htmlFor={`c-${f.key}`}>
            {f.label}
          </label>
          <input
            id={`c-${f.key}`}
            className="field"
            type={f.secret ? 'password' : 'text'}
            autoComplete="off"
            required={f.required}
            value={values[f.key] ?? ''}
            onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            aria-describedby={f.hint ? `c-${f.key}-hint` : undefined}
          />
          {f.hint && (
            <p id={`c-${f.key}-hint`} className="mt-1 text-sm text-ink-2">
              {f.hint}
            </p>
          )}
          {/* The preview belongs to the first field, which is the one it reads (the meeting link). */}
          {i === 0 && ui.preview && <div className="mt-1">{ui.preview(values)}</div>}
        </div>
      ))}
      {ui.needs?.includes('public-url') && address.problem && (
        <PublicAddressNotice problem={address.problem} />
      )}
      <div aria-live="polite">{check.result && <CheckResultLine result={check.result} />}</div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-pink" aria-disabled={a.busy}>
          <Plug size={18} aria-hidden />
          {a.busy ? 'Adding…' : 'Add chat source'}
        </button>
        <TestButton check={check} />
      </div>
      <ErrorText>{a.error ?? check.error}</ErrorText>
    </form>
  );
}

function ConnectorsTab({ session }: { session: StaffSession }) {
  const list = useConnectors(session);
  const now = useNow();
  // A removed source leaves the list; focus goes to the card now in its place.
  const { ref, leave } = useRefocusList<HTMLElement>(list.map((c) => c.id));
  const address = usePublicAddress();
  return (
    <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
      <section ref={ref}>
        <h2 className="display mb-4 text-4xl">Chat sources</h2>
        <p className="mb-6 max-w-prose text-ink-2">
          Every message from these sources lands in one stream. Duplicates from reconnects are
          dropped, so it is safe to run two sources for the same chat as a backup.
        </p>
        {list.length ? (
          <ul className="flex flex-col gap-4">
            {list.map((c, i) => (
              <ConnectorCard
                key={c.id}
                c={c}
                session={session}
                now={now}
                address={address}
                onLeave={() => leave(c.id, i)}
              />
            ))}
          </ul>
        ) : (
          <p className="line-pending p-6 text-ink-2" data-fallback tabIndex={-1}>
            No chat sources yet. Add one on the right, or paste a saved chat log from the
            Nominations tab.
          </p>
        )}
      </section>
      <AddConnector session={session} address={address} />
    </div>
  );
}

export const connectorsAdminTab: AdminTab = {
  id: 'connectors',
  label: 'Chat sources',
  icon: Plug,
  order: 80,
  Component: ConnectorsTab,
};
