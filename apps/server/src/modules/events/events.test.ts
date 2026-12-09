import { describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import { config } from '../../config';
import { openDb } from '../../db';

describe('POST /api/events with CREATE_PASSWORD', () => {
  it('creates events only with the right password', async () => {
    const { app } = await buildApp({
      db: openDb(':memory:'),
      logger: false,
      config: { ...config, createPassword: 'right horse', shareEnabled: false },
    });
    const create = (password?: string) =>
      app.inject({ method: 'POST', url: '/api/events', payload: { title: 'Town hall', password } });
    expect((await create()).statusCode).toBe(401);
    expect((await create('right hors')).statusCode).toBe(401);
    expect((await create('right horse!')).statusCode).toBe(401);
    expect((await create('right horse')).statusCode).toBe(200);
    await app.close();
  });
});
