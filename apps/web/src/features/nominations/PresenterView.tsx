import { InkBars } from '../../components/InkBars';
import { JoinSplash } from '../../components/JoinSplash';
import { Riso } from '../../components/Riso';
import type { AudienceSession } from '../../modules/types';
import { usePublicBoard } from './hooks';

export function NominationsPresenter({
  session,
  itemId,
}: {
  session: AudienceSession;
  itemId: string | null;
}) {
  const board = usePublicBoard(session, itemId);
  const round = board?.round;
  if (!round) return <JoinSplash title={session.hello.event.title} />;
  const rows = (board?.leaderboard ?? [])
    .filter((r) => r.count > 0)
    .slice(0, 8)
    .map((r) => ({ id: r.nomineeId, name: r.name, count: r.count }));
  const total = (board?.leaderboard ?? []).reduce((n, r) => n + r.count, 0);
  // Match the audience page: with page nominations on, people send names from their phones; otherwise only the chat counts.
  const openText = session.hello.settings.audienceNominations
    ? 'Scan the code and type your nominee’s full name.'
    : 'Type your nominee’s full name in the chat.';

  return (
    <>
      <div className="stage-head">
        <h1 className="display max-w-[16ch] text-[clamp(3rem,6.5vw,6rem)]">
          <Riso>{round.category || 'Nominations'}</Riso>
        </h1>
        <p className="mt-3 text-[clamp(1.1rem,1.6vw,1.75rem)] font-bold">
          {round.state === 'open'
            ? openText
            : round.state === 'paused'
              ? 'Nominations are paused.'
              : round.state === 'locked'
                ? 'Final results.'
                : round.state === 'closed'
                  ? 'Nominations are closed.'
                  : 'Nominations open soon.'}
          <span className="tnum ml-3 font-normal text-ink-2">{total} counted</span>
        </p>
      </div>
      <div className="stage-body">
        <InkBars rows={rows} size="room" emptyText="The first nomination will print here." />
      </div>
    </>
  );
}
