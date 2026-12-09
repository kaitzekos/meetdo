import { expect, test } from '@playwright/test';
import { audience, Host, presenter } from './helpers';

test('a question asked on one phone is upvoted on another and shows on the presenter screen', async ({
  request,
  browser,
}) => {
  const host = await Host.create(request, 'E2E Q&A');
  await host.setActive('qa', 'top');
  const question = 'Will the slides be shared afterwards?';

  const asker = await audience(browser, host.event.code);
  await asker.getByLabel('Ask a question').fill(question);
  await asker.getByRole('button', { name: 'Ask' }).click();
  await expect(asker.getByText('Your question is up.').first()).toBeVisible();

  const voter = await audience(browser, host.event.code);
  const item = voter.getByRole('listitem').filter({ hasText: question });
  await item.getByRole('button', { name: /^Upvote/ }).click();
  await expect(item.getByRole('button', { name: 'Upvote, 1 vote' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  const screen = await presenter(browser, host.event.code);
  await expect(screen.getByText(question)).toBeVisible();
  await expect(screen.getByText('1 vote').first()).toBeVisible();

  const dashboard = await host.dashboard(browser, 'qa');
  await expect(dashboard.getByText(question)).toBeVisible();
});
