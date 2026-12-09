import { Send } from 'lucide-react';
import { useRef, useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { InkBars } from '../../components/InkBars';
import { useAnnouncer } from '../../components/LiveRegion';
import type { AudienceSession } from '../../modules/types';
import { usePublicBoard } from './hooks';

const savedKey = (roundId: string) => `meetdo:nominated:${roundId}`;

export function NominationsAudience({ session }: { session: AudienceSession }) {
  const board = usePublicBoard(session);
  const round = board?.round;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stampKey, setStampKey] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const live = useAnnouncer();

  if (!round) return null;
  const current = localStorage.getItem(savedKey(round.id));
  const canNominate = round.state === 'open' && session.hello.settings.audienceNominations;
  const rows = (board?.leaderboard ?? [])
    .filter((r) => r.count > 0)
    .map((r) => ({ id: r.nomineeId, name: r.name, count: r.count }));

  return (
    <section className="flex flex-col gap-4" aria-labelledby="nom-title">
      <h2 id="nom-title" className="display text-[clamp(2rem,9vw,3rem)]">
        {round.category || 'Nominations'}
      </h2>

      {canNominate ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const value = text.trim();
            if (!value || busy || !session.live.socket) return;
            setBusy(true);
            setError(null);
            session.live.socket
              .timeout(8000)
              .emit(
                'nominations:submit',
                { text: value, name: session.name || undefined },
                (err: Error | null, res?: { ok: boolean; error?: string }) => {
                  setBusy(false);
                  if (err)
                    return setError(
                      'No answer from the server. Check your connection and send again.',
                    );
                  if (!res?.ok)
                    return setError(res?.error ?? 'That did not go through. Try again.');
                  localStorage.setItem(savedKey(round.id), value);
                  setText('');
                  setStampKey((k) => k + 1);
                  live.say(`Sent: ${value}. Only your latest nomination counts.`);
                  // The send button turns off with the box empty; keep focus in the box.
                  field.current?.focus();
                },
              );
          }}
        >
          <label htmlFor="nominee" className="text-lg font-bold">
            Who do you nominate?
          </label>
          <div className="flex gap-2">
            <input
              ref={field}
              id="nominee"
              className="field min-h-14 text-xl"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={200}
              autoComplete="off"
              enterKeyHint="send"
              placeholder="Type a full name"
              aria-invalid={Boolean(error) || undefined}
              aria-describedby={error ? 'nominee-error' : undefined}
            />
            <button
              type="submit"
              className="btn btn-pink min-h-14 px-5"
              disabled={!text.trim()}
              aria-disabled={busy}
              aria-label="Send nomination"
            >
              <Send size={22} strokeWidth={2.25} aria-hidden />
            </button>
          </div>
          <ErrorText id="nominee-error">{error}</ErrorText>
          {current && (
            <p key={stampKey} className="ink-stamp line-live bg-wash px-4 py-3 text-lg">
              Sent: <strong>{current}</strong>
              <span className="mt-1 block text-sm text-ink-2">
                Changed your mind? Send another name. Only your latest one counts.
              </span>
            </p>
          )}
        </form>
      ) : round.state === 'open' ? (
        <p className="line-pending p-4 text-lg">
          Nominations are open in the event chat. Type your nominee’s name there.
        </p>
      ) : round.state === 'paused' ? (
        <p className="line-pending p-4 text-lg">Nominations are paused. Hold on for the host.</p>
      ) : round.state === 'draft' ? null : (
        <>
          <p className="text-lg font-bold">
            {round.state === 'locked' ? 'Final results' : 'Nominations are closed.'}
          </p>
          <InkBars rows={rows} emptyText="No nominations were counted." />
        </>
      )}
      {live.region}
    </section>
  );
}
