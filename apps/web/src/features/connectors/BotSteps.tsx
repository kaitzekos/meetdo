import { meetingPlatformName, parseMeetingLink } from '@meetdo/shared';
import type { ConnectorView } from './hooks';

const STEPS = ['Sending', 'Joining', 'Waiting to be let in', 'Reading chat'] as const;

/** Which step a bot's status stands for, or null when no bot is on its way. */
const stepOf: Record<string, number> = {
  starting: 0,
  joining: 1,
  waiting: 2,
  connected: 3,
  receiving: 3,
  quiet: 3,
};

/**
 * Where the meeting bot is, as a row of print marks: a filled square for a step done, a solid outline
 * for the step it is on (pressed in fresh each time it moves), dashed for steps still ahead.
 */
export function BotSteps({ c }: { c: ConnectorView }) {
  const at = c.enabled ? stepOf[c.status] : undefined;
  if (at === undefined) return null;
  return (
    <ol className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm" aria-label="Meeting bot steps">
      {STEPS.map((label, i) => {
        const state = i < at ? 'done' : i === at ? 'now' : 'ahead';
        return (
          <li
            key={label}
            className={`flex items-center gap-1.5 ${state === 'ahead' ? 'text-ink-2' : 'font-bold'}`}
            aria-current={state === 'now' ? 'step' : undefined}
          >
            <span
              aria-hidden
              // Keyed on the step, so the mark is stamped again whenever the bot moves on.
              key={state === 'now' ? `now-${at}` : state}
              className={`size-2.5 ${state === 'done' ? 'bg-pink' : state === 'now' ? 'ink-stamp border-2 border-rule' : 'border-2 border-dashed border-rule'}`}
            />
            {label}
            <span className="sr-only">
              {state === 'done' ? ' (done)' : state === 'now' ? ' (now)' : ''}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Under the link field: which meeting the bot would join, as you type. */
export function MeetingLinkPreview({ url }: { url: string }) {
  if (!url.trim()) return null;
  const link = parseMeetingLink(url);
  return (
    <p className={`text-sm ${link ? 'font-bold' : 'text-ink-2'}`} aria-live="polite">
      {link
        ? `${meetingPlatformName[link.platform]} meeting${link.meetingNumber ? ` ${link.meetingNumber}` : ''}`
        : 'Not a Google Meet, Teams or Zoom meeting link yet.'}
    </p>
  );
}
