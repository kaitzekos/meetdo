import { useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { InkBars } from '../components/InkBars';
import { usePublicBoard } from '../features/nominations';
import { useLiveEvent } from '../lib/socket';
import type { AudienceSession } from '../modules/types';
import { useEventByCode } from '../lib/useEventByCode';

/** Transparent leaderboard for OBS or StreamYard browser sources. Names and counts only. */
export function Overlay() {
  const { code, roundId } = useParams();
  const [params] = useSearchParams();
  const top = Math.min(20, Math.max(1, Number(params.get('top')) || 8));
  const { event } = useEventByCode(code);
  const live = useLiveEvent(event?.id);

  useEffect(() => {
    const root = document.documentElement;
    const prev = root.style.background;
    root.style.background = 'transparent';
    document.body.style.background = 'transparent';
    return () => {
      root.style.background = prev;
      document.body.style.background = '';
    };
  }, []);

  if (!live.hello) return null;
  return <OverlayBoard session={{ code: code!, live, hello: live.hello, name: '' }} roundId={roundId ?? null} top={top} />;
}

function OverlayBoard({ session, roundId, top }: { session: AudienceSession; roundId: string | null; top: number }) {
  const board = usePublicBoard(session, roundId);
  if (!board?.round) return null;
  const rows = board.leaderboard
    .filter((r) => r.count > 0)
    .slice(0, top)
    .map((r) => ({ id: r.nomineeId, name: r.name, count: r.count }));
  return (
    <div className="flex w-full max-w-3xl flex-col gap-3 p-6">
      <h1 className="display self-start bg-paper px-3 py-1 text-4xl" style={{ fontStretch: '100%' }}>
        {board.round.category}
      </h1>
      <InkBars rows={rows} size="overlay" emptyText="Waiting for nominations" />
    </div>
  );
}
