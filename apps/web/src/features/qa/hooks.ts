import type { QaSnapshot, Question } from '@meetdo/shared';
import { useKeyedState } from '../../lib/keyedState';
import { useSocketEvent } from '../../lib/socket';
import type { Hello } from '../../lib/types';
import type { LiveEvent } from '../../lib/socket';

export type QaSort = 'popular' | 'recent';

const fromHello = (hello: Hello) => (hello.modules.qa as QaSnapshot | undefined) ?? { questions: [] };

/**
 * Questions from the snapshot, then live from the server. Keyed on the modules object, which only changes
 * with a fresh snapshot (settings and presenter changes keep it).
 */
function useQuestions(live: LiveEvent, hello: Hello, eventName: 'qa:all' | 'qa:public') {
  const [questions, setQuestions] = useKeyedState<Question[]>(fromHello(hello).questions, hello.modules);
  useSocketEvent<Question[]>(live.socket, eventName, setQuestions);
  return questions;
}

/** Every question, for the staff dashboard. */
export const useAllQuestions = (session: { live: LiveEvent; hello: Hello }) => useQuestions(session.live, session.hello, 'qa:all');

/** Live and answered questions, for the audience page and presenter. */
export const usePublicQuestions = (session: { live: LiveEvent; hello: Hello }) => useQuestions(session.live, session.hello, 'qa:public');

/** Questions this device has upvoted: seeded from the snapshot, updated from each vote's answer. */
export function useVoted(session: { hello: Hello }) {
  return useKeyedState<string[]>(fromHello(session.hello).voted ?? [], session.hello.modules);
}

/** Starred first, then by votes (ties: oldest first) or newest first. */
export function sortQuestions(list: Question[], sort: QaSort): Question[] {
  return [...list].sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) ||
      (sort === 'popular' ? b.votes - a.votes || a.createdAt - b.createdAt : b.createdAt - a.createdAt),
  );
}

export const authorLabel = (q: Question) => q.authorName || 'Anonymous';
export const sourceLabel = (q: Question) => (q.source === 'meetdo' ? null : 'from chat');
