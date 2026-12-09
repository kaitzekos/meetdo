import type { APIRequestContext, Browser, Page } from '@playwright/test';

export type TestEvent = {
  id: string;
  code: string;
  title: string;
  adminToken: string;
  operatorToken: string;
};

/** Set-up goes through the API so each test only clicks through what it checks. */
export class Host {
  constructor(
    private request: APIRequestContext,
    readonly event: TestEvent,
  ) {}

  static async create(request: APIRequestContext, title: string): Promise<Host> {
    const res = await request.post('/api/events', { data: { title } });
    if (!res.ok()) throw new Error(`create event: ${res.status()} ${await res.text()}`);
    return new Host(request, await res.json());
  }

  async call<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, data?: unknown) {
    const res = await this.request.fetch(url, {
      method,
      data,
      headers: { authorization: `Bearer ${this.event.adminToken}` },
    });
    if (!res.ok()) throw new Error(`${method} ${url}: ${res.status()} ${await res.text()}`);
    return (await res.json()) as T;
  }

  /** What the audience page and presenter screen show. */
  setActive(module: string, id: string) {
    return this.call('PUT', `/api/events/${this.event.id}/active`, { module, id });
  }

  /** The admin dashboard in a fresh browser that already holds this event's admin link. */
  async dashboard(browser: Browser, tab?: string): Promise<Page> {
    const ctx = await browser.newContext();
    const saved = [
      { ...this.event, role: 'admin', token: this.event.adminToken, savedAt: Date.now() },
    ];
    await ctx.addInitScript(
      (value) => localStorage.setItem('meetdo:events', value),
      JSON.stringify(saved),
    );
    const page = await ctx.newPage();
    await page.goto(`/admin/${this.event.id}${tab ? `?tab=${tab}` : ''}`);
    return page;
  }
}

/** A separate phone-sized browser, so each audience member has their own device ID. */
export async function audience(browser: Browser, code: string): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await page.goto(`/e/${code}`);
  return page;
}

export async function presenter(browser: Browser, code: string, path = 'present'): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`/e/${code}/${path}`);
  return page;
}

/** A leaderboard row (nominations, poll results, overlay) by name, carrying its count in data-count. */
export const barRow = (page: Page, name: string) =>
  page.locator('li[data-count]').filter({ hasText: name }).first();
