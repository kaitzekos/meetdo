import { installChatReader } from '../chatReader.ts';
import { BotRefused, clickIfShown, firstVisible, isShown, waitUntilGone } from './steps.ts';
import type { BotContext, Platform } from './types.ts';

// Google Meet as a signed-out guest: type a name, ask to join, wait for the host.
// Meet's markup changes often, so these lean on accessible names (what a screen reader hears) rather
// than class names. Best guess until tested against a live call; update here when Meet changes.
const refusedText =
  /you can.t join this (video )?call|you can.t create a meeting yourself|no one can join a meeting unless invited/i;
const deniedText =
  /someone in the call denied your request|you.ve been removed|your request to join was denied|no one responded to your request/i;

const noSuchMeeting =
  /check your meeting code|invalid video call name|this meeting code (is invalid|doesn.t exist)/i;

function ui(ctx: BotContext) {
  const p = ctx.page;
  return {
    name: p
      .getByRole('textbox', { name: /your name/i })
      .or(p.locator('input[placeholder="Your name"]')),
    refused: p.getByText(refusedText),
    noSuchMeeting: p.getByText(noSuchMeeting),
    denied: p.getByText(deniedText),
    join: p.getByRole('button', { name: /^(ask to join|join now|join anyway)$/i }),
    leave: p.getByRole('button', { name: /^leave call$/i }),
    chat: p.getByRole('button', { name: /^chat with everyone$|^chat$/i }),
    chatPanel: p.locator('[aria-label="Chat messages"], textarea[aria-label*="Send a message" i]'),
    ended: p.getByText(
      /you left the meeting|you.ve been removed|the call has ended|meeting has ended/i,
    ),
  };
}

async function openChat(ctx: BotContext) {
  const u = ui(ctx);
  if (await isShown(u.chatPanel)) return;
  await clickIfShown(u.chat, 5_000);
}

export const meet: Platform = {
  async join(ctx) {
    const u = ui(ctx);
    await installChatReader(ctx.page, 'meet', (messages) =>
      ctx.chat(messages.map((m) => ({ connector: 'meeting-bot', ...m }))),
    );
    await ctx.page.goto(ctx.job.url, { waitUntil: 'domcontentloaded' });
    // Shown when Meet cannot see a camera or mic; harmless when it does not show.
    await clickIfShown(
      ctx.page.getByRole('button', { name: /continue without (microphone|mic)( and camera)?/i }),
      4_000,
    );
    const first = await firstVisible(
      { name: u.name, refused: u.refused, noSuchMeeting: u.noSuchMeeting },
      60_000,
      ctx.signal,
    );
    if (first === 'noSuchMeeting')
      throw new BotRefused('Google Meet says this meeting doesn’t exist. Check the link.');
    if (first === 'refused')
      throw new BotRefused(
        'Google Meet would not let the bot ask to join. Check the link; the meeting may also only allow accounts from its organization. Meet refuses headless browsers, so the worker must run with BOT_HEADLESS=false.',
      );
    await u.name.first().fill(ctx.job.botName);
    for (const off of [/turn off microphone/i, /turn off camera/i])
      await clickIfShown(ctx.page.getByRole('button', { name: off }), 1_500);
    await u.join.first().click({ timeout: 15_000 });
    await ctx.report('waiting', 'Waiting for the host to let the bot in');
    const outcome = await firstVisible(
      { in: u.leave, denied: u.denied, refused: u.refused },
      ctx.admitTimeoutMs,
      ctx.signal,
    ).catch((err) => {
      if (ctx.signal.aborted) throw err;
      throw new BotRefused('Nobody let the bot in. Send it again and admit it from the call.');
    });
    if (outcome !== 'in') throw new BotRefused('The host did not let the bot in.');
    await openChat(ctx);
  },
  stay: (ctx) => {
    const u = ui(ctx);
    return waitUntilGone(ctx.page, u.leave, u.ended, ctx.signal, () => openChat(ctx));
  },
};
