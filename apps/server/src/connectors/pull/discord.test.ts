import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import frames from './__fixtures__/discord-frames.json';
import { fakeDeps, json, recordingSink } from './__fixtures__/fakes';
import { DISCORD_GATEWAY, DISCORD_INTENTS, mapDiscordMessage, runDiscord } from './discord';

const CHANNEL = '700000000000000001';
const cfg = { botToken: 'bot-token', channelId: CHANNEL };
const discordApi = (channel: () => Response = () => json({ id: CHANNEL, name: 'nominations', type: 0 })) => fakeDeps(() => channel());

describe('discord mapping', () => {
  it('maps messages from the chosen channel, preferring the server nickname', () => {
    expect(mapDiscordMessage(frames.messageCreate.d, CHANNEL, 0)).toEqual({
      connector: 'discord',
      platformMessageId: '1200000000000000001',
      senderId: '600000000000000001',
      senderName: 'Jane (host team)',
      text: 'Margaret Hamilton',
      sentAt: Date.parse('2026-12-09T18:05:00.000Z'),
    });
    expect(mapDiscordMessage({ ...frames.messageCreate.d, member: { nick: null } }, CHANNEL, 0)?.senderName).toBe('Jane Doe');
    expect(mapDiscordMessage(frames.botMessage.d, CHANNEL, 0)).toBeNull();
    expect(mapDiscordMessage(frames.otherChannel.d, CHANNEL, 0)).toBeNull();
    expect(mapDiscordMessage({ ...frames.messageCreate.d, type: 7 }, CHANNEL, 0)).toBeNull();
  });
});

describe('discord gateway session', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function ready() {
    const d = discordApi();
    const s = recordingSink();
    const h = runDiscord(cfg, s.sink, d.deps);
    await vi.advanceTimersByTimeAsync(0);
    const ws = d.sockets[0]!;
    ws.emit(frames.hello);
    ws.emit(frames.ready);
    return { ...d, s, ws, h };
  }

  it('identifies with the message intents, heartbeats, and forwards channel messages', async () => {
    const { ws, s, sockets } = await ready();
    expect(ws.url).toBe(DISCORD_GATEWAY);
    expect(ws.sent[0]).toMatchObject({ op: 2, d: { token: 'bot-token', intents: DISCORD_INTENTS } });
    expect(DISCORD_INTENTS).toBe(33280);
    expect(s.last()).toEqual({ status: 'connected', detail: 'Reading Discord channel #nominations.' });

    // First heartbeat after interval * jitter (0.5), carrying the last sequence number.
    await vi.advanceTimersByTimeAsync(41_250 / 2);
    expect(ws.sent[1]).toEqual({ op: 1, d: 1 });
    ws.emit({ op: 11 });

    ws.emit(frames.messageCreate);
    ws.emit(frames.botMessage);
    ws.emit(frames.otherChannel);
    expect(s.messages.map((m) => m.text)).toEqual(['Margaret Hamilton']);

    await vi.advanceTimersByTimeAsync(41_250);
    expect(ws.sent[2]).toEqual({ op: 1, d: 4 });
    expect(sockets).toHaveLength(1);
  });

  it('treats a missing heartbeat ACK as a zombie connection and resumes', async () => {
    const { ws, sockets } = await ready();
    await vi.advanceTimersByTimeAsync(41_250 / 2); // beat 1, never ACKed
    await vi.advanceTimersByTimeAsync(41_250); // beat 2 finds no ACK
    expect(ws.closedWith).toBe(4000);
    await vi.advanceTimersByTimeAsync(1); // zero-delay timers set during a tick fire 1 ms later under fake timers
    const next = sockets[1]!;
    expect(next.url).toBe('wss://gateway-us-east1-b.discord.gg/?v=10&encoding=json');
    next.emit(frames.hello);
    expect(next.sent[0]).toEqual({ op: 6, d: { token: 'bot-token', session_id: 'd2f8a5c1e9b04e7f', seq: 1 } });
  });

  it('identifies again after a non-resumable invalid session', async () => {
    const { ws, sockets } = await ready();
    ws.emit({ op: 9, d: false });
    await vi.advanceTimersByTimeAsync(5_000);
    const next = sockets[1]!;
    expect(next.url).toBe(DISCORD_GATEWAY);
    next.emit(frames.hello);
    expect(next.sent[0]).toMatchObject({ op: 2 });
  });

  it('reconnects with backoff on transient closes', async () => {
    const { ws, s, sockets } = await ready();
    ws.serverClose(4000);
    expect(s.last()).toEqual({ status: 'error', detail: 'Discord connection closed (code 4000); reconnecting in 1s.' });
    await vi.advanceTimersByTimeAsync(750);
    expect(sockets).toHaveLength(2);
  });

  it('stops with operator guidance when the Message Content intent is off', async () => {
    const { ws, s, sockets } = await ready();
    ws.serverClose(4014);
    expect(s.last()).toMatchObject({ status: 'error', detail: expect.stringContaining('Message Content Intent') });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sockets).toHaveLength(1);
  });

  it('checks the channel up front', async () => {
    const d = discordApi(() => json({ message: 'Missing Access', code: 50001 }, 403));
    const s = recordingSink();
    runDiscord(cfg, s.sink, d.deps);
    await vi.advanceTimersByTimeAsync(0);
    expect(d.sockets).toHaveLength(0);
    expect(s.last()?.detail).toContain('cannot see that channel');
    expect((d.calls[0]!.init!.headers as Record<string, string>).Authorization).toBe('Bot bot-token');
  });

  it('stop() closes the socket and timers', async () => {
    const { ws, h, sockets } = await ready();
    h.stop();
    expect(ws.closedWith).toBe(1000);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(sockets).toHaveLength(1);
    expect(ws.sent).toHaveLength(1);
  });
});
