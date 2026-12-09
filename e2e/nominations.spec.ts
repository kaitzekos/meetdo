import { expect, test } from '@playwright/test';
import { barRow, Host, presenter } from './helpers';

// The worked example from the nominations rules: names written six ways count as two nominees.
const chat = [
  ['Ana', 'Byron Lazine'],
  ['Ben', 'Byron'],
  ['Cal', 'byron lazine'],
  ['Dee', 'Eric Simon'],
  ['Eli', 'The Broke Agent'],
  ['Fay', 'Eric Simon'],
  ['Gus', 'can everyone hear me?'],
];

test('chat nominations are matched, counted and shown on the dashboard, presenter and overlay', async ({
  request,
  browser,
}) => {
  const host = await Host.create(request, 'E2E Nominations');
  const round = await host.call<{ id: string }>('POST', `/api/events/${host.event.id}/rounds`, {
    category: 'Agent of the Year',
    nominees: 'Byron Lazine\nEric Simon = The Broke Agent',
  });
  await host.call('POST', `/api/rounds/${round.id}/state`, { state: 'open' });
  await host.setActive('nominations', round.id);

  const source = await host.call<{ ingestToken: string }>(
    'POST',
    `/api/events/${host.event.id}/connectors`,
    { kind: 'zoom-webhook', label: 'Webinar', config: { secretToken: 'e2e' } },
  );
  const send = await request.post(`/api/events/${host.event.id}/ingest`, {
    headers: { authorization: `Bearer ${source.ingestToken}` },
    data: {
      messages: chat.map(([name, text], i) => ({
        connector: 'zoom-webhook',
        platformMessageId: `e2e-${i}`,
        senderId: `user-${name}`,
        senderName: name,
        text,
        sentAt: Date.now() + i,
      })),
    },
  });
  expect(send.ok()).toBe(true);

  const dashboard = await host.dashboard(browser);
  await expect(barRow(dashboard, 'Byron Lazine')).toHaveAttribute('data-count', '3');
  await expect(barRow(dashboard, 'Eric Simon')).toHaveAttribute('data-count', '3');

  const screen = await presenter(browser, host.event.code);
  await expect(barRow(screen, 'Byron Lazine')).toHaveAttribute('data-count', '3');
  await expect(barRow(screen, 'Eric Simon')).toHaveAttribute('data-count', '3');

  const overlay = await presenter(browser, host.event.code, `overlay/${round.id}`);
  await expect(barRow(overlay, 'Byron Lazine')).toHaveAttribute('data-count', '3');
  await expect(barRow(overlay, 'Eric Simon')).toHaveAttribute('data-count', '3');
});
