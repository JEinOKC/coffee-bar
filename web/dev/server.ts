// Local API for `npm run dev`: the real request handling from api/src, on an
// in-memory store with a made-up household, so the screens can be tried with
// no AWS account and no Cloudflare. Vite forwards /api here.
//
// There is no sign-in locally. Pick who you are with /__dev/as/<who> (the
// "Dev: switch person" box in the corner does this); it sets a cookie.
import { createServer, type IncomingMessage } from 'node:http';
import { createHandler, type Event } from '../../api/src/app';
import type { Email, Mailer } from '../../api/src/mailer';
import { MemoryStore } from '../../api/test/memoryStore';
import { devDrinks, devPeople, devShelf } from './seed';

const PORT = Number(process.env.PORT ?? 8787);

const store = new MemoryStore();
Object.values(devPeople).forEach((p) => store.addPerson(p));
store.addShelf(...structuredClone(devShelf));
devDrinks.forEach((d) => store.addDrink(structuredClone(d)));

/** Prints the ready email instead of sending it. */
class ConsoleMailer implements Mailer {
  async send(e: Email) {
    console.log(`\n[ready email] to ${e.to}: ${e.subject}\n${e.text}\n`);
  }
}

const handler = createHandler({ store, mailer: new ConsoleMailer() });

const whoFrom = (req: IncomingMessage) => /(?:^|;\s*)dev-as=([a-z0-9]+)/.exec(req.headers.cookie ?? '')?.[1] ?? 'both';
const emailOf = (who: string) => devPeople[who]?.email ?? `${who}@example.com`;

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined;
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const as = /^\/__dev\/as\/([a-z0-9]+)$/.exec(url.pathname);
  if (as) {
    res.writeHead(302, { 'set-cookie': `dev-as=${as[1]}; Path=/; SameSite=Lax`, location: '/' });
    res.end();
    return;
  }
  const event = {
    rawPath: url.pathname,
    headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : v])),
    body: await readBody(req),
    requestContext: { http: { method: req.method ?? 'GET' }, authorizer: { lambda: { email: emailOf(whoFrom(req)) } } },
  } as unknown as Event;
  const out = await handler(event);
  res.writeHead(out.statusCode ?? 200, (out.headers ?? {}) as Record<string, string>);
  res.end(out.body ?? '');
}).listen(PORT, () => console.log(`Coffee bar API (memory store) on http://localhost:${PORT}, signed in as "both" until you switch`));
