import { installChatReader } from '../chatReader.ts';
import { BotRefused, clickIfShown, firstVisible, isShown, waitUntilGone } from './steps.ts';
import type { BotContext, Platform } from './types.ts';

// Microsoft Teams on the web as an anonymous guest: continue in the browser, type a name, join,
// wait in the lobby. Teams tags its UI with data-tid for its own tests; those are tried first,
// with accessible names as the fallback. Best guess until tested against a live meeting.
const deniedText =
  /you.ve been denied|denied entry|sorry, but you were denied|no one responded|removed you from the meeting/i;
const refusedText =
  /anonymous users can.t join|this meeting is for people in the organization|you can.t join this meeting|browser isn.t supported/i;

function ui(ctx: BotContext) {
  const p = ctx.page;
  return {
    inBrowser: p.getByRole('button', {
      name: /continue on this browser|join on the web instead|use the web app instead/i,
    }),
    name: p
      .locator('[data-tid="prejoin-display-name-input"]')
      .or(p.getByPlaceholder(/type your name|enter your name/i)),
    refused: p.getByText(refusedText),
    denied: p.getByText(deniedText),
    join: p
      .locator('[data-tid="prejoin-join-button"]')
      .or(p.getByRole('button', { name: /^join now$/i })),
    leave: p
      .locator('[data-tid="hangup-main-btn"], #hangup-button, [data-tid="call-hangup"]')
      .or(p.getByRole('button', { name: /^(leave|hang up)$/i })),
    chat: p
      .locator('#chat-button, [data-tid="chat-button"]')
      .or(p.getByRole('button', { name: /^chat$/i })),
    chatPanel: p.locator(
      '[data-tid="message-pane-list-viewport"], [data-tid="chat-pane-list"], [data-tid="message-pane-list-runway"]',
    ),
    ended: p.getByText(
      /you.ve been removed|the meeting has ended|you left the meeting|call ended/i,
    ),
  };
}

async function openChat(ctx: BotContext) {
  const u = ui(ctx);
  if (await isShown(u.chatPanel)) return;
  await clickIfShown(u.chat, 5_000);
}

export const teams: Platform = {
  async join(ctx) {
    const u = ui(ctx);
    await installChatReader(ctx.page, 'teams', (messages) =>
      ctx.chat(messages.map((m) => ({ connector: 'meeting-bot', ...m }))),
    );
    await ctx.page.goto(ctx.job.url, { waitUntil: 'domcontentloaded' });
    await clickIfShown(u.inBrowser, 20_000);
    const first = await firstVisible({ name: u.name, refused: u.refused }, 90_000, ctx.signal);
    if (first === 'refused')
      throw new BotRefused(
        'Teams does not let guests join this meeting. The organizer can allow anonymous users in the meeting options.',
      );
    await clickIfShown(
      ctx.page.getByRole('button', { name: /continue without audio or video/i }),
      2_000,
    );
    await u.name.first().fill(ctx.job.botName);
    // Camera and mic: switch off whichever is on.
    for (const name of [/camera|video/i, /microphone|mic/i]) {
      const toggle = ctx.page
        .getByRole('switch', { name })
        .or(ctx.page.getByRole('checkbox', { name }));
      if (
        (await toggle
          .first()
          .getAttribute('aria-checked', { timeout: 1_500 })
          .catch(() => null)) === 'true'
      )
        await toggle
          .first()
          .click({ timeout: 2_000 })
          .catch(() => {});
    }
    await u.join.first().click({ timeout: 15_000 });
    await ctx.report('waiting', 'Waiting in the lobby for someone to let the bot in');
    const outcome = await firstVisible(
      { in: u.leave, denied: u.denied, refused: u.refused },
      ctx.admitTimeoutMs,
      ctx.signal,
    ).catch((err) => {
      if (ctx.signal.aborted) throw err;
      throw new BotRefused('Nobody let the bot in. Send it again and admit it from the lobby.');
    });
    if (outcome !== 'in') throw new BotRefused('The organizer did not let the bot in.');
    await openChat(ctx);
  },
  stay: (ctx) => {
    const u = ui(ctx);
    return waitUntilGone(ctx.page, u.leave, u.ended, ctx.signal, () => openChat(ctx));
  },
};
