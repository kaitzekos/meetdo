import type { RoundSummary } from '@meetdo/shared';
import { Copy, Download, FileText, MonitorUp, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton';
import { LinkRow } from '../../components/CopyButton';
import { ErrorText } from '../../components/ErrorText';
import { api, downloadFile } from '../../lib/api';
import { useAction } from '../../lib/useAction';
import type { StaffSession } from '../../modules/types';

function PasteChat({ session }: { session: StaffSession }) {
  const a = useAction();
  const [text, setText] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setResult(null);
        void a.run(async () => {
          const r = await api<{ accepted: number; duplicates: number; parsed: number }>(
            `/api/events/${session.eventId}/import`,
            {
              body: { text },
              token: session.token,
            },
          );
          setResult(
            r.parsed === 0
              ? 'No chat lines found. Paste the saved chat exactly as exported.'
              : `Read ${r.parsed} messages: ${r.accepted} new, ${r.duplicates} already seen.`,
          );
          if (r.parsed) {
            setText('');
            // The import button turns off with the box empty; keep focus nearby.
            field.current?.focus();
          }
        });
      }}
    >
      <label className="label mb-0" htmlFor="paste-chat">
        Paste a saved chat log
      </label>
      <p id="paste-chat-hint" className="text-sm text-ink-2">
        Zoom “Save chat” files and “Name: message” lines both work. Messages already counted are
        skipped.
      </p>
      <textarea
        ref={field}
        id="paste-chat"
        className="field min-h-32 font-mono text-sm"
        value={text}
        onChange={(e) => setText(e.target.value)}
        spellCheck={false}
        aria-describedby={a.error ? 'paste-chat-hint paste-chat-error' : 'paste-chat-hint'}
        aria-invalid={Boolean(a.error) || undefined}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn" disabled={!text.trim()} aria-disabled={a.busy}>
          <Upload size={16} aria-hidden />
          {a.busy ? 'Reading…' : 'Import chat'}
        </button>
        <label className="btn btn-sm cursor-pointer has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-blue-text">
          <FileText size={16} aria-hidden />
          Choose a .txt file
          <input
            type="file"
            accept=".txt,.csv,text/plain"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) setText(await file.text());
              e.target.value = '';
            }}
          />
        </label>
      </div>
      <p className="text-sm font-bold empty:sr-only" role="status">
        {result}
      </p>
      <ErrorText id="paste-chat-error">{a.error}</ErrorText>
    </form>
  );
}

function LoadNominees({ session, round }: { session: StaffSession; round: RoundSummary }) {
  const a = useAction();
  const [text, setText] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void a.run(async () => {
          const r = await api<{ imported: number }>(`/api/rounds/${round.id}/nominees/import`, {
            body: { text },
            token: session.token,
          });
          setResult(`Added or updated ${r.imported} nominees.`);
          setText('');
          field.current?.focus();
        });
      }}
    >
      <label className="label mb-0" htmlFor="load-nominees">
        Add nominees and aliases
      </label>
      <p id="load-nominees-hint" className="text-sm text-ink-2">
        One per line. Put other names after an equals sign: “Eric Simon = The Broke Agent, Eric S”.
      </p>
      <textarea
        ref={field}
        id="load-nominees"
        className="field min-h-24 text-sm"
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-describedby={a.error ? 'load-nominees-hint load-nominees-error' : 'load-nominees-hint'}
        aria-invalid={Boolean(a.error) || undefined}
      />
      <button
        type="submit"
        className="btn self-start"
        disabled={!text.trim()}
        aria-disabled={a.busy}
      >
        Add to this round
      </button>
      <p className="text-sm font-bold empty:sr-only" role="status">
        {result}
      </p>
      <ErrorText id="load-nominees-error">{a.error}</ErrorText>
    </form>
  );
}

export function RoundTools({
  session,
  round,
  code,
  onDeleted,
}: {
  session: StaffSession;
  round: RoundSummary;
  code: string;
  onDeleted(): void;
}) {
  const a = useAction();
  const locked = round.state === 'locked';
  const overlayUrl = `${window.location.origin}/e/${code}/overlay/${round.id}`;
  const canDelete = !locked || session.role === 'admin';

  return (
    <div className="flex flex-col gap-3">
      <details className="ticket p-4" open={!locked && round.state === 'draft'}>
        <summary className="cursor-pointer text-lg font-bold">Nominees and chat logs</summary>
        <div className="mt-4 flex flex-col gap-6">
          {!locked && <LoadNominees session={session} round={round} />}
          <PasteChat session={session} />
        </div>
      </details>

      <details className="ticket p-4">
        <summary className="cursor-pointer text-lg font-bold">Show it on stream</summary>
        <div className="mt-4 flex flex-col gap-3">
          <LinkRow
            label="Broadcast overlay"
            url={overlayUrl}
            hint="Add as a browser source in OBS or StreamYard. The background is transparent. Add ?top=5 to show only the top five."
          />
          <button
            type="button"
            className="btn btn-sm self-start"
            aria-disabled={a.busy}
            onClick={() =>
              a.run(() =>
                api(`/api/events/${session.eventId}/active`, {
                  method: 'PUT',
                  body: { module: 'nominations', id: round.id },
                  token: session.token,
                }),
              )
            }
          >
            <MonitorUp size={16} aria-hidden />
            Show this round on the presenter screen
          </button>
        </div>
      </details>

      <details className="ticket p-4">
        <summary className="cursor-pointer text-lg font-bold">Results and records</summary>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              a.run(() =>
                downloadFile(`/api/rounds/${round.id}/results.csv`, session.token, 'results.csv'),
              )
            }
          >
            <Download size={16} aria-hidden />
            Results CSV
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              a.run(() =>
                downloadFile(`/api/rounds/${round.id}/audit.csv`, session.token, 'audit.csv'),
              )
            }
          >
            <Download size={16} aria-hidden />
            Full audit CSV
          </button>
          <button
            type="button"
            className="btn btn-sm"
            aria-disabled={a.busy}
            onClick={() =>
              a.run(() =>
                api(`/api/rounds/${round.id}/duplicate`, { body: {}, token: session.token }),
              )
            }
          >
            <Copy size={16} aria-hidden />
            Duplicate round
          </button>
          {canDelete && (
            <ConfirmButton
              label="Delete round"
              confirm="Press again to delete"
              icon={<Trash2 size={16} aria-hidden />}
              armedClassName="btn-pink"
              busy={a.busy}
              onConfirm={() =>
                void a.run(async () => {
                  await api(`/api/rounds/${round.id}`, { method: 'DELETE', token: session.token });
                  onDeleted();
                })
              }
            />
          )}
        </div>
        <p className="mt-3 text-sm text-ink-2">
          The audit CSV lists every message with sender, time and what was decided, for checking
          results later.
        </p>
      </details>
      <ErrorText>{a.error}</ErrorText>
    </div>
  );
}
