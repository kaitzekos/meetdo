import { expect, test } from '@playwright/test';

test('a host creates an event and the audience joins with its code', async ({ page, browser }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /host an event/i }).click();
  await page.getByLabel('Event name').fill('E2E Town Hall');
  await page.getByRole('button', { name: 'Create event' }).click();

  await expect(page).toHaveURL(/\/admin\/[^/]+$/);
  await expect(page.getByText('E2E Town Hall').first()).toBeVisible();

  const eventId = page.url().split('/admin/')[1]!;
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('meetdo:events') ?? '[]'),
  );
  const code: string = saved.find((e: { id: string }) => e.id === eventId).code;
  expect(code).toMatch(/^\d{6}$/);

  const phone = await browser.newPage();
  await phone.goto('/');
  await phone.getByLabel('Got a code?').fill(code);
  await phone.getByRole('button', { name: 'Join' }).click();
  await expect(phone).toHaveURL(new RegExp(`/e/${code}$`));
  await expect(phone.getByText('E2E Town Hall').first()).toBeVisible();
});
