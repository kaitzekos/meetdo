import { optionLetter, type PollAnswer, type PollSummary, type PollsAudienceSnapshot, type PollType } from '@meetdo/shared';
import { useKeyedState } from '../../lib/keyedState';
import { useSocketEvent } from '../../lib/socket';
import type { AudienceSession, StaffSession } from '../../modules/types';

/** Every poll with full results, for the dashboard. */
export function useStaffPolls(session: StaffSession) {
  const initial = (session.hello.modules.polls as { polls?: PollSummary[] } | undefined)?.polls ?? [];
  const [polls, setPolls] = useKeyedState<PollSummary[]>(initial, session.hello.modules);
  useSocketEvent<PollSummary[]>(session.live.socket, 'polls:list', setPolls);
  return polls;
}

/** Visible polls and this device's answers, for the audience page and presenter. */
export function usePublicPolls(session: AudienceSession) {
  const seed = (session.hello.modules.polls as PollsAudienceSnapshot | undefined) ?? { polls: [], mine: {} };
  const [state, setState] = useKeyedState<PollsAudienceSnapshot>(seed, session.hello.modules);
  const socket = session.live.socket;

  useSocketEvent<PollSummary>(socket, 'polls:poll', (poll) =>
    setState((s) => {
      // Opening one poll closes the others; their own updates follow, but never show two open at once.
      const others = s.polls.filter((p) => p.id !== poll.id).map((p) => (poll.state === 'open' && p.state === 'open' ? { ...p, state: 'closed' as const } : p));
      return { ...s, polls: [...others, poll] };
    }),
  );
  useSocketEvent<{ id: string }>(socket, 'polls:removed', ({ id }) => setState((s) => ({ ...s, polls: s.polls.filter((p) => p.id !== id) })));
  useSocketEvent<{ id: string }>(socket, 'polls:reset', ({ id }) =>
    setState((s) => {
      const mine = { ...s.mine };
      delete mine[id];
      return { ...s, mine };
    }),
  );

  const setMine = (pollId: string, answer: PollAnswer) => setState((s) => ({ ...s, mine: { ...s.mine, [pollId]: answer } }));
  return { polls: state.polls, mine: state.mine, setMine };
}

export const typeLabel: Record<PollType, string> = {
  multiple_choice: 'Multiple choice',
  word_cloud: 'Word cloud',
  rating: 'Rating',
  open_text: 'Open text',
};

export const stateLabel = { draft: 'Not started', open: 'Open', closed: 'Closed' } as const;

/** "Type A, B or C in the chat" */
export function chatHint(optionCount: number): string {
  const letters = Array.from({ length: optionCount }, (_, i) => optionLetter(i));
  const list = letters.length > 1 ? `${letters.slice(0, -1).join(', ')} or ${letters[letters.length - 1]}` : letters[0];
  return `Type ${list} in the chat`;
}
