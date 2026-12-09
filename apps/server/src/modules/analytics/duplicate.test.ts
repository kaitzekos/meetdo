import { beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createEvent, getEvent, readSettings, roleFor, updateSettings } from '../../events/service';
import { ingestMessages } from '../../ingest/service';
import { testContext } from '../../test/helpers';
import { submissions } from '../../db/schema';
import { registerNominationsRouter } from '../../nominations/router';
import { addAlias, createRound, knownNominees, listRounds, setRoundState, snapshot } from '../../nominations/service';
import { buildApp } from '../../app';
import { openDb } from '../../db';
import { copyTitle, duplicateEvent } from './duplicate';

beforeAll(() => registerNominationsRouter());

function source() {
  const t = testContext();
  const event = createEvent(t.ctx, 'Awards night');
  updateSettings(t.ctx, event.id, { chatToQa: true, audienceNominations: false });
  const first = createRound(t.ctx, event.id, 'Best agent', 'Eric Simon = The Broke Agent, Eric S\nByron Lazine');
  createRound(t.ctx, event.id, 'Rookie of the year', '');
  const eric = knownNominees(t.ctx, first.id).find((n) => n.name === 'Eric Simon')!;
  addAlias(t.ctx, first.id, eric.id, 'Simon, Eric', 'operator');
  setRoundState(t.ctx, first.id, 'open');
  ingestMessages(t.ctx, event.id, [{ connector: 'import', platformMessageId: 'a', senderName: 'Ann', text: 'Byron Lazine', sentAt: t.at() }]);
  setRoundState(t.ctx, first.id, 'locked');
  return { ...t, event, first };
}

describe('duplicateEvent', () => {
  it('copies settings, rounds, nominees and aliases into fresh draft rounds', () => {
    const { ctx, event } = source();
    const copy = duplicateEvent(ctx, event.id)!;

    expect(copy.title).toBe('Awards night (copy)');
    expect(copy.id).not.toBe(event.id);
    expect(copy.code).not.toBe(event.code);
    expect(copy.adminToken).not.toBe(event.adminToken);
    const row = getEvent(ctx, copy.id)!;
    expect(roleFor(row, copy.adminToken)).toBe('admin');
    expect(roleFor(row, copy.operatorToken)).toBe('operator');
    expect(roleFor(row, event.adminToken)).toBeNull();
    expect(readSettings(row)).toEqual(readSettings(getEvent(ctx, event.id)!));
    expect(readSettings(row).chatToQa).toBe(true);

    const rounds = listRounds(ctx, copy.id);
    expect(rounds.map((r) => [r.category, r.state, r.openedAt, r.closedAt])).toEqual([
      ['Best agent', 'draft', null, null],
      ['Rookie of the year', 'draft', null, null],
    ]);
    const people = knownNominees(ctx, rounds[0]!.id);
    expect(people.map((p) => p.name).sort()).toEqual(['Byron Lazine', 'Eric Simon']);
    // Aliases survive exactly, including one with a comma that a text round-trip would split.
    expect(people.find((p) => p.name === 'Eric Simon')!.aliases.sort()).toEqual(['Eric S', 'Simon, Eric', 'The Broke Agent']);
    expect(knownNominees(ctx, rounds[1]!.id)).toEqual([]);

    for (const r of rounds) {
      expect(ctx.db.select().from(submissions).where(eq(submissions.roundId, r.id)).all()).toEqual([]);
      expect(snapshot(ctx, r.id).stats.rawSubmissions).toBe(0);
    }
    // The source is untouched.
    expect(listRounds(ctx, event.id).map((r) => r.state)).toEqual(['locked', 'draft']);
  });

  it('uses a given title and keeps generated titles within the limit', () => {
    const { ctx, event } = source();
    expect(duplicateEvent(ctx, event.id, '  Awards 2027 ')!.title).toBe('Awards 2027');
    expect(copyTitle('x'.repeat(120))).toHaveLength(120);
    expect(duplicateEvent(ctx, 'missing')).toBeNull();
  });
});

describe('analytics routes', () => {
  it('lets staff read analytics and only the admin duplicate', async () => {
    const { app, ctx } = await buildApp({ db: openDb(':memory:'), logger: false });
    try {
      const event = createEvent(ctx, 'Awards night');
      const auth = (token: string) => ({ authorization: `Bearer ${token}` });

      expect((await app.inject({ method: 'GET', url: `/api/events/${event.id}/analytics` })).statusCode).toBe(401);
      const analytics = await app.inject({ method: 'GET', url: `/api/events/${event.id}/analytics`, headers: auth(event.operatorToken) });
      expect(analytics.statusCode).toBe(200);
      expect(analytics.json().chat.messages).toBe(0);

      const summary = await app.inject({ method: 'GET', url: `/api/events/${event.id}/summary`, headers: auth(event.operatorToken) });
      expect(summary.json()).toMatchObject({ title: 'Awards night', pinned: false, createdAt: event.createdAt });

      const csv = await app.inject({ method: 'GET', url: `/api/events/${event.id}/report.csv`, headers: auth(event.operatorToken) });
      expect(csv.headers['content-type']).toContain('text/csv');

      const denied = await app.inject({ method: 'POST', url: `/api/events/${event.id}/duplicate`, headers: auth(event.operatorToken), payload: {} });
      expect(denied.statusCode).toBe(403);
      const dup = await app.inject({ method: 'POST', url: `/api/events/${event.id}/duplicate`, headers: auth(event.adminToken), payload: {} });
      expect(dup.statusCode).toBe(200);
      expect(dup.json()).toMatchObject({ title: 'Awards night (copy)', adminToken: expect.any(String), operatorToken: expect.any(String) });
    } finally {
      await app.close();
    }
  }, 30_000);
});
