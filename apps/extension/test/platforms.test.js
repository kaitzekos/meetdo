// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import '../src/dom.js';
import '../platforms/zoom.js';
import '../platforms/meet.js';
import '../platforms/teams.js';
import '../platforms/skool.js';
import '../platforms/streamyard.js';
import '../platforms/restream.js';
import '../platforms/generic.js';

const platform = (id) => globalThis.meetdo.platforms.find((p) => p.id === id);

function load(name) {
  document.body.innerHTML = readFileSync(
    join(import.meta.dirname, 'fixtures', `${name}.html`),
    'utf8',
  );
}

/** What readMessage returns for each row of the platform's panel, skipping non-messages. */
function readPanel(p, panel = p.findPanel(document)) {
  expect(panel).not.toBeNull();
  return p
    .rows(panel)
    .map((row) => p.readMessage(row))
    .filter(Boolean);
}

describe('zoom', () => {
  const p = platform('zoom');

  it('matches the web client only', () => {
    expect(p.matches('https://app.zoom.us/wc/123456789/join')).toBe(true);
    expect(p.matches('https://us06web.zoom.us/wc/123456789/start')).toBe(true);
    expect(p.matches('https://zoom.us/pricing')).toBe(false);
  });

  it('reads sender, text, emoji and the message id, and leaves continuations to the capture loop', () => {
    load('zoom');
    expect(readPanel(p)).toEqual([
      { id: '6f1c2a', senderName: 'Ann Lee', text: 'I nominate Byron Lazine 🔥' },
      { id: '6f1c2b', senderName: '', text: 'and Eric Simon' },
      { id: '6f1c2c', senderName: 'Bo Diaz', text: 'The Broke Agent' },
    ]);
  });
});

describe('teams', () => {
  const p = platform('teams');

  it('matches Teams on the web', () => {
    expect(p.matches('https://teams.microsoft.com/v2/')).toBe(true);
    expect(p.matches('https://teams.cloud.microsoft/')).toBe(true);
    expect(p.matches('https://teams.live.com/meet/123')).toBe(true);
    expect(p.matches('https://microsoft.com/teams')).toBe(false);
  });

  it('reads messages with ids and times, and skips control messages, reactions and "Edited"', () => {
    load('teams');
    expect(readPanel(p)).toEqual([
      {
        id: '1765270800000',
        senderName: 'Ann Lee',
        text: 'Byron Lazine 👏',
        sentAt: Date.parse('2025-12-09T09:00:00.000Z'),
      },
      { id: '1765270805000', senderName: '', text: 'Eric Simon too', sentAt: undefined },
      {
        id: '1765270890000',
        senderName: 'Bo Diaz',
        text: 'The Broke Agent',
        sentAt: Date.parse('2025-12-09T09:01:30.000Z'),
      },
    ]);
  });
});

describe('meet', () => {
  const p = platform('meet');

  it('matches meeting rooms only', () => {
    expect(p.matches('https://meet.google.com/abc-defg-hij')).toBe(true);
    expect(p.matches('https://meet.google.com/landing')).toBe(false);
  });

  it('takes the sender and time from the message group, and skips the call notice', () => {
    load('meet');
    expect(readPanel(p)).toEqual([
      {
        id: 'spaces/abc/messages/m1',
        senderName: 'Ann Lee',
        text: 'Byron Lazine',
        sentAt: 1765270800000,
      },
      {
        id: 'spaces/abc/messages/m2',
        senderName: 'Ann Lee',
        text: 'Eric Simon 🎉',
        sentAt: 1765270800000,
      },
      { id: undefined, senderName: 'Bo Diaz', text: 'The Broke Agent', sentAt: 1765270890000 },
    ]);
  });
});

describe('skool', () => {
  const p = platform('skool');

  it('matches skool.com', () => {
    expect(p.matches('https://www.skool.com/some-group/live')).toBe(true);
  });

  it('reads styled-components markup and falls back to the profile link for the name', () => {
    load('skool');
    expect(readPanel(p)).toEqual([
      {
        senderName: 'Ann Lee',
        text: 'Byron Lazine',
        sentAt: Date.parse('2025-12-09T09:00:00.000Z'),
      },
      { senderName: 'Bo Diaz', text: 'The Broke Agent', sentAt: undefined },
    ]);
  });
});

describe('streamyard', () => {
  const p = platform('streamyard');

  it('matches a studio', () => {
    expect(p.matches('https://streamyard.com/abcd1234ef')).toBe(true);
  });

  it('reads comments without destination badges or buttons', () => {
    load('streamyard');
    expect(readPanel(p)).toEqual([
      { senderName: 'Ann Lee', text: 'Byron Lazine' },
      { senderName: 'Bo Diaz', text: 'The Broke Agent' },
    ]);
  });
});

describe('restream', () => {
  const p = platform('restream');

  it('matches the studio and chat apps', () => {
    expect(p.matches('https://studio.restream.io/abc')).toBe(true);
    expect(p.matches('https://chat.restream.io/embed')).toBe(true);
  });

  it('reads chat messages and skips system notices', () => {
    load('restream');
    expect(readPanel(p)).toEqual([
      { senderName: 'Ann Lee', text: 'Byron Lazine' },
      { senderName: 'Bo Diaz', text: 'The Broke Agent' },
    ]);
  });
});

describe('generic (picked panel)', () => {
  const p = platform('generic');

  it('never claims a page by itself', () => {
    expect(p.matches('https://example.com/')).toBe(false);
  });

  it('treats the first bold or name-like element as the sender and the rest as text', () => {
    load('generic');
    expect(readPanel(p, document.getElementById('picked'))).toEqual([
      { senderName: 'Ann Lee', text: 'Byron Lazine' },
      { senderName: '', text: 'and Eric Simon' },
      { senderName: 'Bo Diaz', text: 'The Broke Agent' },
    ]);
  });
});
