import type { EventAnalytics, RoundAnalytics } from '@meetdo/shared';
import { ChartColumn, Download, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { InkBars } from '../../components/InkBars';
import { api, downloadFile } from '../../lib/api';
import { clock } from '../../lib/time';
import { useAction } from '../../lib/useAction';
import type { AdminTab, StaffSession } from '../../modules/types';
import { connectorKinds } from '../connectors';
import { StateStamp } from '../nominations/RoundControls';
import { BarList, ColumnChart, Counts } from './Charts';

const connectorName = (kind: string) => (kind === 'meetdo' ? 'Audience page' : (connectorKinds.find((k) => k.kind === kind)?.title ?? kind));

function Round({ round }: { round: RoundAnalytics }) {
  const d = round.decidedBy;
  return (
    <li className="line-hair flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xl font-extrabold">{round.category || 'Untitled round'}</h3>
        <StateStamp state={round.state} />
      </div>
      <Counts
        label={`${round.category} counts`}
        items={[
          ['messages', round.rawSubmissions, 'message'],
          ['people', round.uniqueParticipants, 'person'],
          ['counted', round.validNominations],
        ]}
      />
      <p className="tnum text-sm">
        <span className="font-bold">Decided by</span> rules {d.rule} · AI {d.ai} · operator {d.operator}
        {d.none > 0 && ` · waiting ${d.none}`}
      </p>
      <InkBars rows={round.top.map((t) => ({ id: t.nomineeId, name: t.name, count: t.count }))} showRank emptyText="No counted nominations." />
    </li>
  );
}

function AnalyticsTab({ session }: { session: StaffSession }) {
  const a = useAction();
  const [data, setData] = useState<EventAnalytics | null>(null);
  const [version, setVersion] = useState(0);
  const { setError } = a;

  // Refetch on demand and after every reconnect (a new hello).
  useEffect(() => {
    api<EventAnalytics>(`/api/events/${session.eventId}/analytics`, { token: session.token })
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [session.eventId, session.token, session.hello, version, setError]);

  if (!data) return a.error ? <ErrorText>{a.error}</ErrorText> : <p className="line-pending px-4 py-6 text-ink-2">Adding it all up…</p>;

  const { chat, rounds, qa, polls, quiz } = data;
  const empty = !chat.messages && !rounds.length && !qa && !polls && !quiz;

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="display text-4xl">Event report</h2>
          <p className="tnum mt-1 text-sm text-ink-2">Counted at {clock(data.generatedAt)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm" onClick={() => setVersion((v) => v + 1)}>
            <RefreshCw size={16} aria-hidden />
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={a.busy}
            onClick={() => a.run(() => downloadFile(`/api/events/${session.eventId}/report.csv`, session.token, 'event-report.csv'))}
          >
            <Download size={16} aria-hidden />
            Event report (CSV)
          </button>
        </div>
      </div>
      <ErrorText>{a.error}</ErrorText>

      {empty && <p className="line-pending px-4 py-6 text-ink-2">Nothing to report yet. Chat messages, nominations and audience activity show up here as they come in.</p>}

      {chat.messages > 0 && (
        <section className="flex flex-col gap-5" aria-labelledby="an-chat">
          <h2 id="an-chat" className="display text-3xl">
            Chat intake
          </h2>
          <Counts
            label="Chat counts"
            items={[
              ['messages', chat.messages, 'message'],
              ['people', chat.uniqueSenders, 'person'],
              ['sources', chat.byConnector.length, 'source'],
            ]}
          />
          <ColumnChart series={chat.series} />
          <div className="grid gap-8 md:grid-cols-2">
            <BarList title="Messages by source" rows={chat.byConnector.map((c) => ({ label: connectorName(c.connector), value: c.messages }))} />
            <BarList
              title="People told apart by"
              ink="bg-blue"
              rows={[
                { label: 'User ID', value: chat.identity.id },
                { label: 'Email', value: chat.identity.email },
                { label: 'Name only', value: chat.identity.name },
              ]}
            />
          </div>
        </section>
      )}

      {rounds.length > 0 && (
        <section className="flex flex-col gap-5" aria-labelledby="an-rounds">
          <h2 id="an-rounds" className="display text-3xl">
            Nominations
          </h2>
          <ul className="grid gap-4 lg:grid-cols-2">
            {rounds.map((r) => (
              <Round key={r.id} round={r} />
            ))}
          </ul>
        </section>
      )}

      {(qa || polls || quiz) && (
        <section className="flex flex-col gap-5" aria-labelledby="an-more">
          <h2 id="an-more" className="display text-3xl">
            Q&amp;A, polls and quiz
          </h2>
          {qa && (
            <Counts
              label="Q&A"
              items={[
                ['questions', qa.questions, 'question'],
                ['votes', qa.votes, 'vote'],
                ['answered', qa.answered],
              ]}
            />
          )}
          {polls && (
            <Counts
              label="Polls"
              items={[
                ['polls', polls.polls, 'poll'],
                ['responses', polls.responses, 'response'],
              ]}
            />
          )}
          {quiz && (
            <Counts
              label="Quiz"
              items={[
                ['quizzes', quiz.quizzes, 'quiz'],
                ['players', quiz.players, 'player'],
              ]}
            />
          )}
        </section>
      )}
    </div>
  );
}

export const analyticsAdminTab: AdminTab = { id: 'analytics', label: 'Analytics', icon: ChartColumn, order: 85, Component: AnalyticsTab };
