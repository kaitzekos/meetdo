import {
  MAX_WORDS_PER_DEVICE,
  optionLetter,
  type PollAnswer,
  type PollSummary,
} from '@meetdo/shared';
import { Check, Send } from 'lucide-react';
import { useRef, useState, type ReactNode, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { ErrorText } from '../../components/ErrorText';
import { useAnnouncer } from '../../components/LiveRegion';
import type { AudienceSession } from '../../modules/types';
import { usePublicPolls } from './hooks';
import { PollResultsView } from './Results';

type SendFn = (
  body: { choices?: number[]; text?: string; rating?: number },
  after?: () => void,
) => void;

/** Sends one answer over the socket; the stamp key changes on every accepted answer so the stamp prints again. */
function useRespond(session: AudienceSession, pollId: string, onAnswer: (a: PollAnswer) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const send: SendFn = (body, after) => {
    if (busy) return;
    const socket = session.live.socket;
    if (!socket) return setError('Not connected yet. Wait a moment and try again.');
    setBusy(true);
    setError(null);
    socket
      .timeout(8000)
      .emit(
        'polls:respond',
        { pollId, ...body },
        (err: Error | null, res?: { ok: boolean; answer?: PollAnswer; error?: string }) => {
          setBusy(false);
          if (err)
            return setError('No answer from the server. Check your connection and send again.');
          if (!res?.ok || !res.answer)
            return setError(res?.error ?? 'That did not go through. Try again.');
          const answer = res.answer;
          // Commit first, so `after` can move focus to what is on screen now.
          flushSync(() => {
            onAnswer(answer);
            setStamp((k) => k + 1);
          });
          after?.();
        },
      );
  };
  return { busy, error, stamp, send };
}

/** The printed confirmation. Screen readers hear it from the panel's live region instead. */
function Stamp({
  stamp,
  children,
  hint,
  ref,
}: {
  stamp: number;
  children: ReactNode;
  hint?: string;
  ref?: Ref<HTMLParagraphElement>;
}) {
  return (
    <p
      key={stamp}
      ref={ref}
      tabIndex={-1}
      className="ink-stamp line-live bg-wash px-4 py-3 text-lg"
    >
      {children}
      {hint && <span className="mt-1 block text-sm text-ink-2">{hint}</span>}
    </p>
  );
}

function ChoiceButton({
  letter,
  label,
  chosen,
  disabled,
  onClick,
}: {
  letter: string;
  label: string;
  chosen: boolean;
  disabled: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      aria-disabled={disabled}
      onClick={onClick}
      className={`line-live flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left text-xl font-bold transition-colors aria-disabled:cursor-wait ${chosen ? 'bg-pink text-on-ink' : 'bg-paper hover:bg-wash'}`}
    >
      <span
        className="display flex size-10 shrink-0 items-center justify-center border-2 border-current text-2xl"
        style={{ fontStretch: '100%' }}
      >
        {letter}
      </span>
      <span className="min-w-0 flex-1 break-words">{label}</span>
      {chosen && <Check size={26} strokeWidth={2.5} aria-hidden />}
    </button>
  );
}

function MultipleChoice({
  poll,
  mine,
  send,
  busy,
  stamp,
}: {
  poll: PollSummary;
  mine: PollAnswer | undefined;
  send: SendFn;
  busy: boolean;
  stamp: number;
}) {
  const voted = mine?.choices ?? [];
  const [picked, setPicked] = useState<number[]>(voted);
  const summary = voted.map((i) => `${optionLetter(i)} · ${poll.options[i] ?? ''}`).join(', ');

  return (
    <div className="flex flex-col gap-3">
      <p className="text-ink-2">
        {poll.multiSelect ? 'Pick as many as you like, then send.' : 'Tap your answer.'}
      </p>
      <ul className="flex flex-col gap-2">
        {poll.options.map((o, i) => (
          <li key={i}>
            <ChoiceButton
              letter={optionLetter(i)}
              label={o}
              chosen={poll.multiSelect ? picked.includes(i) : voted.includes(i)}
              disabled={busy}
              onClick={() =>
                poll.multiSelect
                  ? setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))
                  : send({ choices: [i] })
              }
            />
          </li>
        ))}
      </ul>
      {poll.multiSelect && (
        <button
          type="button"
          className="btn btn-pink min-h-14 text-lg"
          disabled={!picked.length}
          aria-disabled={busy}
          onClick={() => send({ choices: picked })}
        >
          <Send size={20} aria-hidden />
          {voted.length ? 'Update my votes' : 'Send my votes'}
        </button>
      )}
      {voted.length > 0 && (
        <Stamp
          stamp={stamp}
          hint={
            poll.multiSelect
              ? 'Change your picks and send again to update.'
              : 'Tap another option to change your vote.'
          }
        >
          Vote counted: <strong>{summary}</strong>
        </Stamp>
      )}
    </div>
  );
}

function Rating({
  poll,
  mine,
  send,
  busy,
  stamp,
}: {
  poll: PollSummary;
  mine: PollAnswer | undefined;
  send: SendFn;
  busy: boolean;
  stamp: number;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-ink-2">Tap a score from 1 to {poll.scale}.</p>
      <ul className="grid grid-cols-5 gap-2">
        {Array.from({ length: poll.scale }, (_, i) => i + 1).map((n) => (
          <li key={n}>
            <button
              type="button"
              aria-pressed={mine?.rating === n}
              aria-label={`${n} out of ${poll.scale}`}
              aria-disabled={busy}
              onClick={() => send({ rating: n })}
              className={`line-live display tnum flex min-h-16 w-full items-center justify-center text-3xl aria-disabled:cursor-wait ${mine?.rating === n ? 'bg-pink text-on-ink' : 'bg-paper hover:bg-wash'}`}
              style={{ fontStretch: '100%' }}
            >
              {n}
            </button>
          </li>
        ))}
      </ul>
      {mine?.rating !== undefined && (
        <Stamp stamp={stamp} hint="Tap another score to change it.">
          You rated it{' '}
          <strong className="tnum">
            {mine.rating} out of {poll.scale}
          </strong>
        </Stamp>
      )}
    </div>
  );
}

function TextAnswer({
  poll,
  mine,
  send,
  busy,
  stamp,
  error,
}: {
  poll: PollSummary;
  mine: PollAnswer | undefined;
  send: SendFn;
  busy: boolean;
  stamp: number;
  error: string | null;
}) {
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const stampRef = useRef<HTMLParagraphElement>(null);
  const invalid = {
    'aria-invalid': Boolean(error) || undefined,
    'aria-describedby': error ? `poll-error-${poll.id}` : undefined,
  };
  const words = mine?.words ?? [];
  const isCloud = poll.type === 'word_cloud';
  const left = MAX_WORDS_PER_DEVICE - words.length;
  const done = isCloud && left <= 0;

  return (
    <div className="flex flex-col gap-3">
      {!done && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim())
              send({ text: text.trim() }, () => {
                setText('');
                // The send button turns off with the box empty. Stay in the box, or go to the stamp once all words are in.
                (field.current ?? stampRef.current)?.focus();
              });
          }}
        >
          <label htmlFor={`answer-${poll.id}`} className="text-ink-2">
            {isCloud
              ? `Send up to ${MAX_WORDS_PER_DEVICE} short words, one at a time.`
              : mine?.text
                ? 'Send again to replace your answer.'
                : 'Write your answer.'}
          </label>
          {isCloud ? (
            <div className="flex gap-2">
              <input
                ref={field}
                id={`answer-${poll.id}`}
                className="field min-h-14 text-xl"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={40}
                autoComplete="off"
                enterKeyHint="send"
                placeholder="One word"
                {...invalid}
              />
              <button
                type="submit"
                className="btn btn-pink min-h-14 px-5"
                disabled={!text.trim()}
                aria-disabled={busy}
                aria-label="Send word"
              >
                <Send size={22} strokeWidth={2.25} aria-hidden />
              </button>
            </div>
          ) : (
            <>
              <textarea
                ref={field}
                id={`answer-${poll.id}`}
                className="field min-h-28 text-lg"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={500}
                {...invalid}
              />
              <button
                type="submit"
                className="btn btn-pink min-h-14 self-start px-5 text-lg"
                disabled={!text.trim()}
                aria-disabled={busy}
              >
                <Send size={20} aria-hidden />
                {mine?.text ? 'Replace my answer' : 'Send answer'}
              </button>
            </>
          )}
        </form>
      )}
      {isCloud && words.length > 0 && (
        <Stamp
          stamp={stamp}
          ref={stampRef}
          hint={
            done
              ? 'That is all three. Watch the screen.'
              : `${left} more ${left === 1 ? 'word' : 'words'} left.`
          }
        >
          Your words: <strong>{words.join(', ')}</strong>
        </Stamp>
      )}
      {!isCloud && mine?.text && (
        <Stamp stamp={stamp}>
          Sent: <strong className="break-words">{mine.text}</strong>
        </Stamp>
      )}
    </div>
  );
}

/** What the stamp says, as one sentence for the live region. */
function confirmation(poll: PollSummary, a: PollAnswer) {
  if (a.choices?.length)
    return `Vote counted: ${a.choices.map((i) => `${optionLetter(i)}, ${poll.options[i] ?? ''}`).join('; ')}.`;
  if (a.rating !== undefined) return `You rated it ${a.rating} out of ${poll.scale}.`;
  if (a.words?.length) {
    const left = MAX_WORDS_PER_DEVICE - a.words.length;
    return `Your words: ${a.words.join(', ')}. ${left > 0 ? `${left} more ${left === 1 ? 'word' : 'words'} left.` : 'That is all three.'}`;
  }
  return a.text ? `Sent: ${a.text}` : 'Sent.';
}

function PollCard({
  session,
  poll,
  mine,
  onAnswer,
}: {
  session: AudienceSession;
  poll: PollSummary;
  mine: PollAnswer | undefined;
  onAnswer(a: PollAnswer): void;
}) {
  const live = useAnnouncer();
  const { busy, error, stamp, send } = useRespond(session, poll.id, (a) => {
    onAnswer(a);
    live.say(confirmation(poll, a));
  });
  const answered = Boolean(mine && Object.keys(mine).length);
  const props = { poll, mine, send, busy, stamp };

  return (
    <section className="flex flex-col gap-4" aria-labelledby={`poll-${poll.id}`}>
      <h2 id={`poll-${poll.id}`} className="display text-[clamp(2rem,9vw,3rem)]">
        {poll.title}
      </h2>
      {poll.state === 'open' ? (
        <>
          {poll.type === 'multiple_choice' ? (
            <MultipleChoice {...props} />
          ) : poll.type === 'rating' ? (
            <Rating {...props} />
          ) : (
            <TextAnswer {...props} error={error} />
          )}
          <ErrorText id={`poll-error-${poll.id}`}>{error}</ErrorText>
        </>
      ) : (
        <p className="text-lg font-bold">Voting is closed.</p>
      )}
      {(answered || poll.state === 'closed') && (poll.results || poll.hideResults) && (
        <div className="flex flex-col gap-2">
          <h3 className="font-bold">
            Results{' '}
            <span className="tnum font-normal text-ink-2">· {poll.respondents} answered</span>
          </h3>
          {poll.results ? (
            <PollResultsView poll={poll} size="panel" />
          ) : (
            <p className="line-pending px-4 py-3 text-ink-2">Results show when voting closes.</p>
          )}
        </div>
      )}
      {live.region}
    </section>
  );
}

/** The open poll, or the closed poll the presenter is showing. */
export function PollsAudience({ session }: { session: AudienceSession }) {
  const { polls, mine, setMine } = usePublicPolls(session);
  const active = session.hello.activeItem;
  const poll =
    polls.find((p) => p.state === 'open') ??
    (active?.module === 'polls' ? polls.find((p) => p.id === active.id) : undefined);
  if (!poll) return null;
  return (
    <PollCard
      key={poll.id}
      session={session}
      poll={poll}
      mine={mine[poll.id]}
      onAnswer={(a) => setMine(poll.id, a)}
    />
  );
}
