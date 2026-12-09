import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BotRefused } from '../steps.ts';
import type { BotContext, Platform } from '../types.ts';
import { mapSdkChat, type SdkChatPayload } from './chat.ts';
import { renderPage } from './page.ts';
import { meetingSdkSignature } from './signature.ts';

export interface ZoomKeys {
  sdkKey?: string;
  sdkSecret?: string;
  sdkVersion: string;
}

/**
 * Zoom through the Meeting SDK for web. Zoom only lets an SDK app join meetings on its own account
 * (other accounts need Zoom's review and a token from someone in the meeting), so this is for your
 * own meetings. For anyone else's, use the Zoom RTMS source.
 */
export function zoomPlatform(keys: ZoomKeys): Platform {
  // One run per context: join() sets these up and stay() waits on them.
  const runs = new WeakMap<BotContext, { server: Server; closed: Promise<string> }>();

  return {
    async join(ctx) {
      if (!keys.sdkKey || !keys.sdkSecret)
        throw new BotRefused(
          'This server has no Zoom Meeting SDK keys. Set ZOOM_SDK_KEY and ZOOM_SDK_SECRET on the bot worker, or use the Zoom RTMS source.',
        );
      const { job, page } = ctx;
      let selfUserId: number | undefined;
      let joined!: () => void;
      let failed!: (err: Error) => void;
      let closed!: (why: string) => void;
      const inMeeting = new Promise<void>((res, rej) => ((joined = res), (failed = rej)));
      const closedP = new Promise<string>((res) => (closed = res));

      await page.exposeFunction('meetdoChat', (payload: SdkChatPayload) => {
        const msg = mapSdkChat(payload, { selfUserId, meetingNumber: job.meetingNumber! });
        if (msg) ctx.chat([msg]);
      });
      await page.exposeFunction('meetdoStatus', (kind: string, detail: string) => {
        if (kind === 'joined') {
          selfUserId = (JSON.parse(detail) as { userId?: number }).userId ?? undefined;
          joined();
        } else if (kind === 'join-failed') {
          failed(
            new BotRefused(
              `Zoom refused the join (${detail.slice(0, 200)}). The SDK app must belong to the meeting host’s own account.`,
            ),
          );
        } else if (kind === 'fatal') {
          failed(new Error(detail));
        } else if (kind === 'connection') {
          ctx.log(`zoom connection: ${detail}`);
          if (/waiting/i.test(detail))
            void ctx.report('waiting', 'In the waiting room until the host lets the bot in');
          if (detail === 'Closed') closed('The meeting ended or the bot was removed.');
        } else ctx.log(`zoom ${kind}: ${detail}`);
      });

      // Served from localhost: a secure context, which the SDK's media stack needs.
      const html = renderPage({
        sdkVersion: keys.sdkVersion,
        signature: meetingSdkSignature({
          sdkKey: keys.sdkKey,
          sdkSecret: keys.sdkSecret,
          meetingNumber: job.meetingNumber!,
          role: 0,
        }),
        meetingNumber: job.meetingNumber!,
        password: job.passcode ?? '',
        userName: job.botName,
      });
      const server = createServer((_req, res) => {
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(html);
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      runs.set(ctx, { server, closed: closedP });
      page.once('close', () => server.close());
      await page.goto(`http://localhost:${(server.address() as AddressInfo).port}/`);

      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          inMeeting,
          new Promise((_, rej) => {
            timer = setTimeout(
              () =>
                rej(
                  new BotRefused(
                    'Not in the meeting after the admit time. Has it started, and was the bot let in?',
                  ),
                ),
              ctx.admitTimeoutMs,
            );
            ctx.signal.addEventListener('abort', () => rej(ctx.signal.reason), { once: true });
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    async stay(ctx) {
      const run = runs.get(ctx);
      if (!run) return 'Not in a meeting.';
      const aborted = new Promise<string>((r) =>
        ctx.signal.addEventListener('abort', () => r('Removed from meetdo.'), { once: true }),
      );
      const why = await Promise.race([run.closed, aborted]);
      run.server.close();
      return why;
    },
  };
}
