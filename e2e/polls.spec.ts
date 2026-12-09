import { expect, test } from '@playwright/test';
import { audience, barRow, Host, presenter } from './helpers';

test('phone votes on a multiple-choice poll land on the presenter screen', async ({
  request,
  browser,
}) => {
  const host = await Host.create(request, 'E2E Polls');
  const poll = await host.call<{ id: string }>('POST', `/api/events/${host.event.id}/polls`, {
    type: 'multiple_choice',
    title: 'Which session next?',
    options: ['Keynote', 'Workshop', 'Panel'],
  });
  await host.call('POST', `/api/polls/${poll.id}/state`, { state: 'open' });
  await host.setActive('polls', poll.id);

  const screen = await presenter(browser, host.event.code);
  await expect(screen.getByText('Which session next?')).toBeVisible();

  for (const choice of ['Workshop', 'Workshop', 'Panel']) {
    const phone = await audience(browser, host.event.code);
    const option = phone.getByRole('button', { name: choice });
    await option.click();
    await expect(option).toHaveAttribute('aria-pressed', 'true');
    await phone.context().close();
  }

  await expect(barRow(screen, 'Workshop')).toHaveAttribute('data-count', '2');
  await expect(barRow(screen, 'Panel')).toHaveAttribute('data-count', '1');
});
