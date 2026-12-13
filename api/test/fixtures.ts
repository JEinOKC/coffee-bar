// A small household for the handler tests. Every name and address is a placeholder.
import { createHandler, type Event } from '../src/app.js';
import type { Email, Mailer } from '../src/mailer.js';
import type { PhotoSigner, UploadRequest } from '../src/photos.js';
import type { Drink, Person, ShelfItem } from '../src/types.js';
import { MemoryStore } from './memoryStore.js';

export const people: Record<string, Person> = {
  barista: { email: 'barista@example.com', name: 'Barista One', roles: ['barista'] },
  barista2: { email: 'barista2@example.com', name: 'Barista Two', roles: ['barista'] },
  guest: { email: 'guest@example.com', name: 'Guest One', roles: ['guest'] },
  guest2: { email: 'guest2@example.com', name: 'Guest Two', roles: ['guest'] },
  both: { email: 'both@example.com', name: 'Both Roles', roles: ['barista', 'guest'] },
};

export const shelf = (): ShelfItem[] => [
  { itemId: 'espresso-machine', name: 'Espresso machine', kind: 'machine', group: 'Equipment', state: 'working' },
  { itemId: 'drip-maker', name: 'Drip coffee maker', kind: 'machine', group: 'Equipment', state: 'out' },
  { itemId: 'beans', name: 'Espresso beans', kind: 'supply', group: 'Coffee', level: 'plenty' },
  { itemId: 'ground', name: 'Ground coffee', kind: 'supply', group: 'Coffee', level: 'low' },
  { itemId: 'oat', name: 'Oat milk', kind: 'supply', group: 'Milk', level: 'just_refilled' },
  { itemId: 'whole', name: 'Whole milk', kind: 'supply', group: 'Milk', level: 'out' },
  { itemId: 'vanilla', name: 'Vanilla syrup', kind: 'supply', group: 'Syrup', level: 'low' },
];

export const latte = (): Drink => ({
  drinkId: 'latte',
  name: 'Vanilla oat latte',
  category: 'espresso',
  glass: 'Mug',
  needs: ['espresso-machine', 'beans'],
  ingredients: [
    { itemId: 'beans', amount: 18, units: 'g' },
    { itemId: 'oat', amount: 180, units: 'ml' },
  ],
  steps: [
    { action: 'Grind the beans fine and tamp them level.', itemId: 'beans', amount: 18, units: 'g' },
    { action: 'Pull a double shot into the cup.', toolId: 'espresso-machine', timerSeconds: 30 },
    { action: 'Steam the milk and pour it over the shot.' },
  ],
  choices: [
    { group: 'milk', default: 'Whole', options: [{ label: 'Whole', itemId: 'whole' }, { label: 'Oat', itemId: 'oat' }] },
    { group: 'syrup', default: 'None', options: [{ label: 'None' }, { label: 'Vanilla', itemId: 'vanilla' }] },
  ],
});

export const drip = (): Drink => ({
  drinkId: 'drip',
  name: 'Drip coffee',
  category: 'brewed',
  needs: ['drip-maker', 'ground'],
  ingredients: [{ itemId: 'ground', amount: 30, units: 'g' }],
  steps: [{ action: 'Brew a full pot.', toolId: 'drip-maker' }],
  choices: [],
});

export interface Call {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  json: any;
}

/** Records the emails it is asked to send; sends nothing. */
export class FakeMailer implements Mailer {
  sent: Email[] = [];
  fail = false;
  async send(email: Email) {
    if (this.fail) throw Object.assign(new Error('mail is down'), { name: 'MessageRejected' });
    this.sent.push(email);
  }
}

/** Returns a made-up URL and records what it was asked to sign; no AWS. */
export class FakePhotoSigner implements PhotoSigner {
  signed: UploadRequest[] = [];
  async uploadUrl(req: UploadRequest) {
    this.signed.push(req);
    return `https://photos.example.com/${req.key}?signed=1`;
  }
}

export function app(opts: { firstBarista?: string; empty?: boolean; mailer?: Mailer | null; photos?: PhotoSigner | null } = {}) {
  const store = new MemoryStore();
  const mailer = opts.mailer === null ? undefined : (opts.mailer ?? new FakeMailer());
  const photos = opts.photos === null ? undefined : (opts.photos ?? new FakePhotoSigner());
  if (!opts.empty) {
    Object.values(people).forEach((p) => store.addPerson(p));
    store.addShelf(...shelf()).addDrink(latte()).addDrink(drip());
  }
  let tick = Date.parse('2026-12-13T09:00:00Z');
  let ids = 0;
  const handler = createHandler({
    store,
    firstBarista: opts.firstBarista,
    now: () => new Date((tick += 1000)),
    newId: () => `id-${String(++ids).padStart(3, '0')}`,
    mailer,
    photos,
  });

  async function call(
    method: string,
    path: string,
    who: keyof typeof people | string | null,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Call> {
    const email = who === null ? undefined : (people[who]?.email ?? who);
    const event = {
      rawPath: path,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      requestContext: { http: { method }, authorizer: email === undefined ? undefined : { lambda: { email } } },
    } as unknown as Event;
    const res = (await handler(event)) as Omit<Call, 'json'>;
    return { ...res, json: res.body ? JSON.parse(res.body) : undefined };
  }

  /** Places a plain latte order as `who` and returns its id. */
  async function order(who = 'guest', body: unknown = { items: [{ drinkId: 'latte', choices: { milk: 'Oat' } }] }) {
    const res = await call('POST', '/api/orders', who, body);
    if (res.statusCode !== 201) throw new Error(`order failed: ${res.statusCode} ${res.body}`);
    return res.json.orderId as string;
  }

  return { store, call, order, mailer: mailer as FakeMailer | undefined, photos: photos as FakePhotoSigner | undefined };
}
