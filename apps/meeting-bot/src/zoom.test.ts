import { createHmac } from 'node:crypto';
import { normalizedChatMessageSchema } from '@meetdo/shared';
import { describe, expect, it } from 'vitest';
import { mapSdkChat } from './platforms/zoom/chat.ts';
import { renderPage } from './platforms/zoom/page.ts';
import { meetingSdkSignature } from './platforms/zoom/signature.ts';

describe('meeting sdk signature', () => {
  it('builds an HS256 JWT with the claims Zoom requires', () => {
    const now = 1_765_300_000_000;
    const jwt = meetingSdkSignature({
      sdkKey: 'key',
      sdkSecret: 'secret',
      meetingNumber: '81234567890',
      role: 0,
      nowMs: now,
    });
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(Buffer.from(h!, 'base64url').toString())).toEqual({
      alg: 'HS256',
      typ: 'JWT',
    });
    const iat = Math.floor(now / 1000) - 30;
    expect(JSON.parse(Buffer.from(p!, 'base64url').toString())).toEqual({
      appKey: 'key',
      mn: '81234567890',
      role: 0,
      iat,
      exp: iat + 7200,
      tokenExp: iat + 7200,
    });
    expect(s).toBe(createHmac('sha256', 'secret').update(`${h}.${p}`).digest('base64url'));
  });

  it('keeps the lifetime between 30 minutes and 48 hours', () => {
    const exp = (ttlSeconds: number) => {
      const payload = JSON.parse(
        Buffer.from(
          meetingSdkSignature({
            sdkKey: 'k',
            sdkSecret: 's',
            meetingNumber: '1',
            role: 0,
            nowMs: 0,
            ttlSeconds,
          }).split('.')[1]!,
          'base64url',
        ).toString(),
      );
      return payload.exp - payload.iat;
    };
    expect(exp(60)).toBe(1800);
    expect(exp(10 * 86400)).toBe(48 * 3600);
  });
});

describe('sdk chat mapping', () => {
  const payload = {
    id: 'm1',
    message: 'Byron Lazine',
    sender: { name: 'Jane Doe', userId: 16778240 },
    receiver: { name: 'Everyone', userId: 0 },
    timestamp: 1765300000123,
  };

  it('maps a received message to the ingest shape', () => {
    const m = mapSdkChat(payload, { meetingNumber: '81234567890', selfUserId: 1 });
    expect(m).toEqual({
      connector: 'meeting-bot',
      platformMessageId: 'm1',
      senderId: '16778240',
      senderName: 'Jane Doe',
      text: 'Byron Lazine',
      sentAt: 1765300000123,
    });
    expect(normalizedChatMessageSchema.parse(m)).toEqual(m);
  });

  it('skips the bot itself and file-only messages, joins multi-part text, derives ids', () => {
    expect(mapSdkChat(payload, { meetingNumber: '1', selfUserId: 16778240 })).toBeNull();
    expect(
      mapSdkChat(
        { ...payload, message: undefined, file: { name: 'a.pdf', type: 'pdf' } },
        { meetingNumber: '1' },
      ),
    ).toBeNull();
    const m = mapSdkChat(
      { message: ['Jane', 'Doe'], sender: { name: 'X', userId: 5 }, timestamp: 1765300000 },
      { meetingNumber: '9' },
    );
    expect(m).toMatchObject({
      text: 'Jane\nDoe',
      sentAt: 1765300000000,
      platformMessageId: '9:5:1765300000000:Jane\nDoe',
    });
  });
});

describe('page', () => {
  it('escapes injected values and loads the pinned SDK', () => {
    const html = renderPage({
      sdkVersion: '6.10.5',
      signature: 's',
      meetingNumber: '1',
      password: '',
      userName: '</script><b>x',
    });
    expect(html).toContain('https://source.zoom.us/6.10.5/zoom-meeting-embedded-6.10.5.min.js');
    expect(html).not.toContain('</script><b>');
  });
});
