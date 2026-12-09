// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import '../src/dom.js';
import '../platforms/zoom.js';
import '../platforms/teams.js';
import '../src/capture.js';

const { createCapture, createDeduper } = globalThis.meetdo;
const platform = (id) => globalThis.meetdo.platforms.find((p) => p.id === id);
const settle = () => new Promise((r) => setTimeout(r, 250)); // MutationObserver + the 150ms debounce

function load(name) {
  document.body.innerHTML = readFileSync(
    join(import.meta.dirname, 'fixtures', `${name}.html`),
    'utf8',
  );
}

describe('createDeduper', () => {
  const t = Date.UTC(2025, 11, 9, 9, 0, 30);

  it('knows a message with a platform id by that id', () => {
    const d = createDeduper();
    expect(d.check('teams', { id: '1', senderName: 'Ann', text: 'hi' }, t)).toBe('teams:1');
    expect(d.check('teams', { id: '1', senderName: 'Ann', text: 'edited' }, t)).toBeNull();
    expect(d.check('teams', { id: '2', senderName: 'Ann', text: 'hi' }, t)).toBe('teams:2');
  });

  it('knows a message without an id by sender, text and minute', () => {
    const d = createDeduper();
    const first = d.check('zoom', { senderName: 'Ann', text: 'Byron' }, t);
    expect(first).toMatch(/^zoom:[0-9a-z]+:\d+$/);
    expect(d.check('zoom', { senderName: 'Ann', text: 'Byron' }, t + 20_000)).toBeNull(); // same minute
    expect(d.check('zoom', { senderName: 'Ann', text: 'Byron' }, t + 45_000)).toBeNull(); // the next minute still counts
    expect(d.check('zoom', { senderName: 'Bo', text: 'Byron' }, t)).not.toBeNull();
    expect(d.check('zoom', { senderName: 'Ann', text: 'Byron' }, t + 180_000)).not.toBeNull(); // said again later
  });

  it('in strict mode, treats any earlier identical line as seen', () => {
    const d = createDeduper();
    d.check('zoom', { senderName: 'Ann', text: 'Byron' }, t);
    expect(d.check('zoom', { senderName: 'Ann', text: 'Byron' }, t + 600_000, true)).toBeNull();
  });

  it('keeps platform message ids within the server limit', () => {
    const d = createDeduper();
    expect(
      d.check('meet', { id: 'x'.repeat(500), senderName: 'Ann', text: 'hi' }, t).length,
    ).toBeLessThanOrEqual(200);
  });
});

describe('createCapture', () => {
  it('skips what is on screen at start and emits each new message once, in the ingest shape', async () => {
    load('zoom');
    const p = platform('zoom');
    const panel = p.findPanel(document);
    const batches = [];
    const capture = createCapture({
      platform: p,
      panel,
      onMessages: (m) => batches.push(m),
      now: () => 1765270999000,
    });

    // A follow-up from Bo (no sender element), then React re-rendering the list.
    panel.insertAdjacentHTML(
      'beforeend',
      '<div id="chat-msg-id-6f1c2d" class="new-chat-item__container"><div class="new-chat-message__text-content">Eric   Simon</div></div>',
    );
    await settle();
    panel.append(panel.lastElementChild.cloneNode(true));
    await settle();
    capture.stop();

    expect(batches).toEqual([
      [
        {
          platformMessageId: 'zoom:6f1c2d',
          senderName: 'Bo Diaz',
          text: 'Eric Simon',
          sentAt: 1765270999000,
        },
      ],
    ]);
  });

  it('waits for a row to finish rendering before reading it', async () => {
    load('teams');
    const p = platform('teams');
    const panel = p.findPanel(document);
    const batches = [];
    const capture = createCapture({
      platform: p,
      panel,
      onMessages: (m) => batches.push(m),
      now: () => 1,
    });

    panel.insertAdjacentHTML(
      'beforeend',
      '<div data-tid="chat-pane-item"><div data-tid="chat-pane-message" data-mid="9"></div></div>',
    );
    await settle();
    expect(batches).toEqual([]);
    panel.lastElementChild.firstElementChild.innerHTML =
      '<span data-tid="message-author-name">Cy Park</span><div id="content-9">Byron</div>';
    await settle();
    capture.stop();

    expect(batches).toEqual([
      [{ platformMessageId: 'teams:9', senderName: 'Cy Park', text: 'Byron', sentAt: 1 }],
    ]);
  });

  it('when re-attached to a reopened panel, sends only messages it has not seen', async () => {
    load('zoom');
    const p = platform('zoom');
    const dedupe = createDeduper();
    const first = createCapture({
      platform: p,
      panel: p.findPanel(document),
      dedupe,
      onMessages: () => {},
    });
    first.stop();

    load('zoom'); // the chat panel was closed and opened again: same history, fresh elements, one new line
    const panel = p.findPanel(document);
    panel.insertAdjacentHTML(
      'beforeend',
      '<div class="new-chat-item__container"><span class="new-chat-item__author">Cy Park</span><div class="new-chat-message__text-content">Byron</div></div>',
    );
    const batches = [];
    createCapture({
      platform: p,
      panel,
      dedupe,
      emitExisting: true,
      onMessages: (m) => batches.push(m),
      now: () => 5,
    }).stop();

    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject([{ senderName: 'Cy Park', text: 'Byron', sentAt: 5 }]);
  });
});
