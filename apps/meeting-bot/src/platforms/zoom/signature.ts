import { createHmac } from 'node:crypto';

const b64url = (data: string | Buffer) => Buffer.from(data).toString('base64url');

/**
 * Meeting SDK JWT (HS256), per developers.zoom.us/docs/meeting-sdk/auth.
 * appKey is required since SDK v5. The older sdkKey claim is left out: SDK 6 logs a deprecation warning for it.
 * exp/tokenExp must be at least 30 minutes and at most 48 hours after iat.
 */
export function meetingSdkSignature(args: {
  sdkKey: string;
  sdkSecret: string;
  meetingNumber: string;
  /** 0 joins as a participant (attendee or panelist), 1 starts as host. */
  role: 0 | 1;
  nowMs?: number;
  ttlSeconds?: number;
}): string {
  const iat = Math.floor((args.nowMs ?? Date.now()) / 1000) - 30; // tolerate clock skew
  const exp = iat + Math.min(48 * 3600, Math.max(1800, args.ttlSeconds ?? 2 * 3600));
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(
    JSON.stringify({
      appKey: args.sdkKey,
      mn: args.meetingNumber,
      role: args.role,
      iat,
      exp,
      tokenExp: exp,
    }),
  );
  const sig = b64url(createHmac('sha256', args.sdkSecret).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${sig}`;
}
