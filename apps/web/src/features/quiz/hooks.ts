import type { QuizDetail, QuizMe, QuizPublic, QuizSummary, QuizSync } from '@meetdo/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useKeyedState } from '../../lib/keyedState';
import { useSocketEvent } from '../../lib/socket';
import type { AudienceSession, StaffSession } from '../../modules/types';

export const LETTERS = 'ABCDEF';

/** Option inks in order; the letter carries the meaning too, so colour is never the only cue. */
export const INKS = [
  'bg-pink text-on-ink',
  'bg-blue text-on-ink',
  'bg-yellow text-on-ink',
  'bg-ink text-paper',
  'bg-pink text-on-ink',
  'bg-blue text-on-ink',
];

const phase = (q: QuizPublic | null) => (q ? `${q.id}:${q.state}:${q.index}` : '');

/** Server clock offset (server minus local) from a quiz payload's send time. */
const offsetOf = (q: QuizPublic | null) => (q ? q.now - Date.now() : 0);

interface LiveQuiz extends QuizSync {
  offset: number;
}

/**
 * The quiz the room sees, plus this device's own player view.
 * Starts from the hello snapshot, re-syncs on every reconnect, and follows `quiz:state` pushes.
 * Pass `quizId` to follow one quiz (the presenter's active item).
 */
export function useQuiz(session: AudienceSession, quizId: string | null = null) {
  const socket = session.live.socket;
  const [live, setLive] = useState<LiveQuiz>(() => {
    const seed = session.hello.modules.quiz as QuizSync | undefined;
    const quiz = seed?.quiz && (!quizId || seed.quiz.id === quizId) ? seed.quiz : null;
    return { quiz, me: quiz ? (seed?.me ?? null) : null, offset: offsetOf(quiz) };
  });

  const resync = useCallback(() => {
    socket
      ?.timeout(8000)
      .emit('quiz:sync', { quizId: quizId ?? undefined }, (err: Error | null, s?: QuizSync) => {
        if (!err && s) setLive({ ...s, offset: offsetOf(s.quiz) });
      });
  }, [socket, quizId]);

  // A fresh hello means a reconnect or a new active item: ask for the true state again.
  useEffect(() => resync(), [resync, session.hello]);

  useSocketEvent<QuizPublic>(socket, 'quiz:state', (q) => {
    if (quizId && q.id !== quizId) return;
    const moved = phase(q) !== phase(live.quiz);
    // A new question starts with no answer, so the last one's "locked in" never carries over.
    setLive((s) => ({
      quiz: q,
      me:
        s.quiz?.id !== q.id
          ? null
          : s.me && s.quiz.index !== q.index
            ? { ...s.me, answer: null }
            : s.me,
      offset: offsetOf(q),
    }));
    // Scores, ranks and own results change only between phases; players fetch theirs then.
    if (moved && live.me) resync();
  });

  const setMe = (me: QuizMe | null) => setLive((s) => ({ ...s, me }));
  // Until the re-sync lands, never show another quiz than the one asked for.
  const stale = Boolean(quizId && live.quiz && live.quiz.id !== quizId);
  return { quiz: stale ? null : live.quiz, me: stale ? null : live.me, offset: live.offset, setMe };
}

/** Milliseconds left until `endsAt` on the server clock, ticking a few times a second. Null without a deadline. */
export function useTimeLeft(endsAt: number | undefined, offset: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 200);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [endsAt]);
  return endsAt ? Math.max(0, endsAt - (now + offset)) : null;
}

/** Quizzes for the staff dashboard, live. */
export function useQuizzes(session: StaffSession) {
  const initial =
    (session.hello.modules.quiz as { quizzes?: QuizSummary[] } | undefined)?.quizzes ?? [];
  const [quizzes, setQuizzes] = useKeyedState<QuizSummary[]>(initial, session.hello.modules);
  useSocketEvent<QuizSummary[]>(session.live.socket, 'quiz:list', setQuizzes);
  return quizzes;
}

/** One quiz for the host: the full detail (correct answers included) and the live room state. */
export function useQuizHost(session: StaffSession, quizId: string) {
  const [data, setData] = useState<{ detail: QuizDetail; live: QuizPublic; offset: number } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    api<{ detail: QuizDetail; live: QuizPublic }>(`/api/quizzes/${quizId}`, {
      token: session.token,
    })
      .then((d) => {
        setData({ ...d, offset: offsetOf(d.live) });
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [quizId, session.token]);

  useEffect(() => {
    refresh();
  }, [refresh, session.hello]);

  useSocketEvent<QuizPublic>(session.live.socket, 'quiz:state', (q) => {
    if (q.id !== quizId) return;
    setData((d) =>
      d ? { detail: { ...d.detail, state: q.state }, live: q, offset: offsetOf(q) } : d,
    );
  });

  const setDetail = (detail: QuizDetail) => setData((d) => (d ? { ...d, detail } : d));
  return { data: data?.detail.id === quizId ? data : null, error, refresh, setDetail };
}

export const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${s}`;
};
