import type {
  LeaderboardRow,
  NominationsSnapshot,
  RoundState,
  RoundSummary,
  SubmissionLogItem,
} from '@meetdo/shared';
import { useCallback, useEffect, useState } from 'react';
import { useKeyedState } from '../../lib/keyedState';
import { api } from '../../lib/api';
import { useSocketEvent } from '../../lib/socket';
import type { AudienceSession, StaffSession } from '../../modules/types';

export interface PublicBoard {
  round: { id: string; category: string; state: RoundState } | null;
  leaderboard: LeaderboardRow[];
}

/** Rounds for the staff dashboard, live. */
export function useRounds(session: StaffSession) {
  const initial =
    (session.hello.modules.nominations as { rounds?: RoundSummary[] } | undefined)?.rounds ?? [];
  const [rounds, setRounds] = useKeyedState<RoundSummary[]>(initial, session.hello.modules);
  useSocketEvent<RoundSummary[]>(session.live.socket, 'nominations:rounds', setRounds);
  return rounds;
}

/** Full snapshot of one round for the operator: leaderboard, stats and review queue. */
export function useRoundSnapshot(session: StaffSession, roundId: string | null) {
  const [snap, setSnap] = useState<NominationsSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    if (!roundId) return;
    api<NominationsSnapshot>(`/api/rounds/${roundId}`, { token: session.token })
      .then((s) => {
        setSnap(s);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [roundId, session.token]);

  // Refetch on round change and after every reconnect (a new hello).
  useEffect(() => {
    refresh();
  }, [refresh, session.hello.modules]);

  useSocketEvent<NominationsSnapshot>(session.live.socket, 'nominations:snapshot', (s) => {
    if (s.round.id === roundId) setSnap(s);
  });
  // A snapshot of the previously selected round is never shown for this one.
  return { snap: snap?.round.id === roundId ? snap : null, error, refresh };
}

/** Recent submissions for the audit list; refreshed whenever the round snapshot changes. */
export function useSubmissionLog(session: StaffSession, roundId: string | null, version: unknown) {
  const [log, setLog] = useState<{ roundId: string; items: SubmissionLogItem[] } | null>(null);
  useEffect(() => {
    if (!roundId) return;
    const t = setTimeout(() => {
      api<SubmissionLogItem[]>(`/api/rounds/${roundId}/submissions`, { token: session.token })
        .then((items) => setLog({ roundId, items }))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [roundId, session.token, version]);
  return log && log.roundId === roundId ? log.items : [];
}

/** The public board (open round, else the latest finished one) for audience, presenter and overlay. */
export function usePublicBoard(session: AudienceSession, pinnedRoundId?: string | null) {
  const fromHello =
    (session.hello.modules.nominations as { board?: PublicBoard } | undefined)?.board ?? null;
  // Unpinned boards start from each fresh snapshot; pinned boards are fetched for their round.
  const [board, setBoard] = useKeyedState<PublicBoard | null>(
    pinnedRoundId ? null : fromHello,
    pinnedRoundId ? `pin:${pinnedRoundId}` : session.hello.modules,
  );

  useEffect(() => {
    if (!pinnedRoundId) return;
    api<PublicBoard>(`/api/public/${session.code}/board?round=${encodeURIComponent(pinnedRoundId)}`)
      .then(setBoard)
      .catch(() => setBoard({ round: null, leaderboard: [] }));
  }, [session.hello.modules, pinnedRoundId, session.code, setBoard]);

  useSocketEvent<PublicBoard>(session.live.socket, 'nominations:board', (b) => {
    if (!pinnedRoundId || b.round?.id === pinnedRoundId) setBoard(b);
  });
  return board;
}

export const stateLabel: Record<RoundState, string> = {
  draft: 'Not started',
  open: 'Open',
  paused: 'Paused',
  closed: 'Closed',
  locked: 'Locked',
};
