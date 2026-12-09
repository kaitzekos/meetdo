import type { PollSummary } from '@meetdo/shared';
import { JoinSplash } from '../../components/JoinSplash';
import { Riso } from '../../components/Riso';
import type { AudienceSession } from '../../modules/types';
import { chatHint, usePublicPolls } from './hooks';
import { PollResultsView } from './Results';

const prompt: Record<PollSummary['type'], string> = {
  multiple_choice: 'Vote on your phone.',
  word_cloud: 'Send a word from your phone.',
  rating: 'Rate it on your phone.',
  open_text: 'Answer on your phone.',
};

export function PollsPresenter({
  session,
  itemId,
}: {
  session: AudienceSession;
  itemId: string | null;
}) {
  const { polls } = usePublicPolls(session);
  const poll = polls.find((p) => p.id === itemId);
  if (!poll) return <JoinSplash title={session.hello.event.title} />;
  const chatVotes =
    poll.state === 'open' && poll.type === 'multiple_choice' && session.hello.settings.chatToPolls;

  return (
    <>
      <div className="stage-head">
        <h1 className="display max-w-[65%] text-[clamp(2.75rem,5.5vw,5.5rem)]">
          <Riso>{poll.title}</Riso>
        </h1>
        <p className="mt-3 text-[clamp(1.1rem,1.6vw,1.75rem)] font-bold">
          {poll.state === 'open' ? prompt[poll.type] : 'Voting is closed.'}
          <span className="tnum ml-3 font-normal text-ink-2">{poll.respondents} answered</span>
        </p>
        {chatVotes && (
          <p className="line-live mt-3 inline-block bg-yellow px-3 py-1 text-[clamp(1.1rem,1.6vw,1.75rem)] font-extrabold text-on-ink">
            {chatHint(poll.options.length)}
          </p>
        )}
      </div>
      <div className="stage-body">
        <PollResultsView poll={poll} size="room" />
      </div>
    </>
  );
}
