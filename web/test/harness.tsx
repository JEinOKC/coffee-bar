// Runs the screens against the real API handlers (api/src/app.ts) on the API's
// in-memory store and test household. fetch is routed straight to the handler,
// so no server, no AWS and no Cloudflare: the "signed-in email" is whatever
// person the test says it is.
import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { createHandler, type Event } from '../../api/src/app';
import { drip, FakeMailer, latte, people, shelf } from '../../api/test/fixtures';
import { MemoryStore } from '../../api/test/memoryStore';
import { App } from '../src/App';

export type Who = keyof typeof people | 'stranger';

export function backend(opts: { mailer?: boolean } = {}) {
  const store = new MemoryStore();
  Object.values(people).forEach((p) => store.addPerson(p));
  store.addShelf(...shelf()).addDrink(latte()).addDrink(drip());
  const mailer = opts.mailer ? new FakeMailer() : undefined;
  let tick = Date.parse('2026-12-13T09:00:00Z');
  let ids = 0;
  const handler = createHandler({
    store,
    mailer,
    now: () => new Date((tick += 1000)),
    newId: () => `id-${String(++ids).padStart(3, '0')}`,
  });
  let who: Who = 'guest';
  const calls: string[] = [];

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://localhost');
    const method = (init.method ?? 'GET').toUpperCase();
    calls.push(`${method} ${url.pathname}`);
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const email = who === 'stranger' ? 'stranger@example.com' : people[who].email;
    const event = {
      rawPath: url.pathname,
      headers,
      body: typeof init.body === 'string' ? init.body : undefined,
      requestContext: { http: { method }, authorizer: { lambda: { email } } },
    } as unknown as Event;
    const res = await handler(event);
    const status = res.statusCode ?? 200;
    return new Response(status === 204 || status === 304 || !res.body ? null : res.body, {
      status,
      headers: (res.headers ?? {}) as Record<string, string>,
    });
  });

  return {
    store,
    mailer,
    calls,
    /** Renders the whole app at a hash route as this person. */
    async open(as: Who, path: string) {
      who = as;
      window.location.hash = path;
      const r = render(<App />);
      await screen.findByRole('navigation', {}, { timeout: 2000 }).catch(() => undefined);
      return r;
    },
  };
}
