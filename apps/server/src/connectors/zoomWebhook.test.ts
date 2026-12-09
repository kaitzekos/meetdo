import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { mapZoomChatEvent, urlValidationResponse, verifyZoomSignature } from './zoomWebhook';

const secret = 'zoom-secret';
const sign = (ts: string, body: string) => `v0=${createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex')}`;

describe('zoom webhook', () => {
  it('verifies signatures and rejects tampering or stale requests', () => {
    const now = 1_765_300_000_000;
    const ts = String(Math.floor(now / 1000));
    const body = '{"event":"webinar.chat_message_sent"}';
    expect(verifyZoomSignature(secret, body, ts, sign(ts, body), now)).toBe(true);
    expect(verifyZoomSignature(secret, body + ' ', ts, sign(ts, body), now)).toBe(false);
    expect(verifyZoomSignature(secret, body, ts, sign(ts, body), now + 10 * 60_000)).toBe(false);
    expect(verifyZoomSignature(secret, body, undefined, undefined, now)).toBe(false);
  });

  it('answers the url validation challenge', () => {
    const r = urlValidationResponse(secret, 'abc');
    expect(r).toEqual({ plainToken: 'abc', encryptedToken: createHmac('sha256', secret).update('abc').digest('hex') });
  });

  it('maps webinar chat events', () => {
    const m = mapZoomChatEvent({
      event: 'webinar.chat_message_sent',
      event_ts: 1,
      payload: {
        object: {
          id: 123,
          uuid: 'u',
          chat_message: {
            message_id: 'msg-1',
            sender_name: 'Jane Doe',
            sender_email: 'jane@example.com',
            sender_session_id: 's1',
            message_content: 'Byron Lazine',
            date_time: '2026-12-09T18:02:11Z',
          },
        },
      },
    });
    expect(m).toMatchObject({
      connector: 'zoom-webhook',
      platformMessageId: 'msg-1',
      senderEmail: 'jane@example.com',
      senderName: 'Jane Doe',
      text: 'Byron Lazine',
      sentAt: Date.parse('2026-12-09T18:02:11Z'),
    });
  });

  it('ignores other events', () => {
    expect(mapZoomChatEvent({ event: 'webinar.started' })).toBeNull();
  });
});
