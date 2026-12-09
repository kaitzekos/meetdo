import { describe, expect, it } from 'vitest';
import { testContext } from '../test/helpers';
import { createEvent, getEvent, resetOperatorToken, roleFor } from './service';

describe('operator link reset', () => {
  it('revokes the old operator link, keeps the admin link and drops staff connections', () => {
    const { ctx } = testContext();
    const dropped: string[] = [];
    ctx.bus.disconnectStaff = (id) => dropped.push(id);
    const ev = createEvent(ctx, 'Awards night');
    const fresh = resetOperatorToken(ctx, ev.id);
    const row = getEvent(ctx, ev.id)!;
    expect(roleFor(row, ev.operatorToken)).toBeNull();
    expect(roleFor(row, fresh)).toBe('operator');
    expect(roleFor(row, ev.adminToken)).toBe('admin');
    expect(dropped).toEqual([ev.id]);
  });
});
