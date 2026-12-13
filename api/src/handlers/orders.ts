// The order flow: a guest places an order (R9) and follows it (R14); a barista
// sees the queue (R10), claims an order (R11), works through its steps (R12)
// and marks it ready, then picked up (R13). Rules are in docs/api.md.
import { hasRole, ownsOrIsBarista } from '../access.js';
import { etagOf, HttpError, json, withETag, type Request } from '../http.js';
import { inStockChoices, isOut, missingFor, shelfMap } from '../stock.js';
import { readyEmail, type Mailer } from '../mailer.js';
import type { OrderChange, Store } from '../store.js';
import type { Drink, Order, OrderItem, Person } from '../types.js';

export interface OrderDeps {
  store: Store;
  now: () => Date;
  newId: (now: Date) => string;
  /** Sends the "drink is ready" email; without one, orders can't ask for it. */
  mailer?: Mailer;
}

export const LIMITS = { items: 10, forName: 60, note: 280, mine: 20 };

/** What a caller sees of an order: no email addresses, but whether it is theirs. */
function view(o: Order, caller: Person) {
  const { placedBy, claimedBy, ...rest } = o;
  return { ...rest, mine: placedBy === caller.email, claimedByMe: claimedBy === caller.email };
}

const str = (v: unknown, field: string, max: number): string | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new HttpError(400, `${field} must be text`);
  const t = v.trim();
  if (t.length > max) throw new HttpError(400, `${field} is longer than ${max} characters`);
  return t || undefined;
};

/** Loads an order the caller may see; anyone else gets the same 404 as a missing order. */
async function visibleOrder(store: Store, req: Request): Promise<Order> {
  const o = await store.getOrder(req.params.orderId);
  if (!o || !ownsOrIsBarista(req.caller, o)) throw new HttpError(404, 'no such order');
  return o;
}

export async function placeOrder(req: Request, deps: OrderDeps) {
  return place(req.caller, req.body, deps);
}

/** Checks an order against the menu and the shelf, then saves it (R9). */
async function place(caller: Person, raw: unknown, deps: OrderDeps) {
  const body = raw as { items?: unknown; forName?: unknown; note?: unknown; emailWhenReady?: unknown } | undefined;
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'send the order as a JSON object');
  if (!Array.isArray(body.items) || body.items.length === 0) throw new HttpError(400, 'an order needs at least one drink');
  if (body.items.length > LIMITS.items) throw new HttpError(400, `an order can have at most ${LIMITS.items} drinks`);
  const forName = str(body.forName, 'forName', LIMITS.forName) ?? caller.name;
  const note = str(body.note, 'note', LIMITS.note);
  if (body.emailWhenReady !== undefined && typeof body.emailWhenReady !== 'boolean') {
    throw new HttpError(400, 'emailWhenReady must be true or false');
  }
  if (body.emailWhenReady && !deps.mailer) throw new HttpError(400, 'the ready email is not set up');
  const emailWhenReady = body.emailWhenReady === true;

  const shelf = shelfMap(await deps.store.listShelf());
  const drinks = new Map<string, Drink | undefined>();
  const out = new Set<string>();
  const items: OrderItem[] = [];

  for (const raw of body.items as unknown[]) {
    const { drinkId, choices = {} } = (raw ?? {}) as { drinkId?: unknown; choices?: unknown };
    if (typeof drinkId !== 'string' || !drinkId) throw new HttpError(400, 'each drink needs a drinkId');
    if (typeof choices !== 'object' || choices === null || Array.isArray(choices)) {
      throw new HttpError(400, 'choices must be an object of group to option');
    }
    if (!drinks.has(drinkId)) drinks.set(drinkId, await deps.store.getDrink(drinkId));
    const drink = drinks.get(drinkId);
    if (!drink) throw new HttpError(400, `no such drink: ${drinkId}`);

    missingFor(drink, shelf).forEach((name) => out.add(name));

    const picked: Record<string, string> = {};
    const wanted = choices as Record<string, unknown>;
    for (const group of Object.keys(wanted)) {
      if (!drink.choices.some((g) => g.group === group)) throw new HttpError(400, `${drink.name} has no ${group} choice`);
    }
    const inStock = inStockChoices(drink.choices, shelf);
    for (const g of drink.choices) {
      const label = wanted[g.group];
      if (label === undefined) {
        const fallback = inStock.find((s) => s.group === g.group)?.default;
        if (fallback) picked[g.group] = fallback;
        else out.add(`any ${g.group} for ${drink.name}`);
        continue;
      }
      const option = g.options.find((o) => o.label === label);
      if (!option) throw new HttpError(400, `${drink.name} has no ${g.group} option ${String(label)}`);
      if (option.itemId && isOut(shelf, option.itemId)) out.add(shelf.get(option.itemId)?.name ?? option.label);
      picked[g.group] = option.label;
    }
    items.push({ drinkId, drinkName: drink.name, choices: picked, stepCount: drink.steps.length });
  }

  if (out.size > 0) throw new HttpError(409, 'something in this order is out', { out: [...out] });

  const now = deps.now();
  const order: Order = {
    orderId: deps.newId(now),
    placedBy: caller.email,
    placedByName: caller.name,
    forName,
    ...(note ? { note } : {}),
    items,
    ...(emailWhenReady ? { emailWhenReady } : {}),
    status: 'ordered',
    createdAt: now.toISOString(),
    version: 1,
  };
  await deps.store.createOrder(order);
  return json(201, view(order, caller), { location: `/api/orders/${order.orderId}` });
}

/**
 * Orders the same again (R15): the caller's own earlier order, with the same
 * drinks, choices, name and note, checked against what is in stock now.
 */
export async function reorder(req: Request, deps: OrderDeps) {
  const o = await deps.store.getOrder(req.params.orderId);
  // Only the person who placed it; to anyone else it doesn't exist.
  if (!o || o.placedBy !== req.caller.email) throw new HttpError(404, 'no such order');
  const b = req.body === undefined ? {} : (req.body as Record<string, unknown>);
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'send the reorder as a JSON object');
  return place(
    req.caller,
    {
      items: o.items.map((i) => ({ drinkId: i.drinkId, choices: i.choices })),
      forName: o.forName,
      ...(o.note ? { note: o.note } : {}),
      emailWhenReady: b.emailWhenReady ?? (o.emailWhenReady && !!deps.mailer),
    },
    deps,
  );
}

export async function myOrders(req: Request, deps: OrderDeps) {
  const orders = await deps.store.listOrdersBy(req.caller.email, LIMITS.mine);
  return json(200, { orders: orders.map((o) => view(o, req.caller)) });
}

export async function getOrder(req: Request, deps: OrderDeps) {
  const o = await visibleOrder(deps.store, req);
  const body: Record<string, unknown> = view(o, req.caller);
  // A barista gets each drink's recipe for the make view (R12).
  if (hasRole(req.caller, 'barista')) {
    body.recipes = await Promise.all(
      o.items.map(async (i) => {
        const d = await deps.store.getDrink(i.drinkId);
        return d ? { drinkId: d.drinkId, glass: d.glass, ingredients: d.ingredients, steps: d.steps } : null;
      }),
    );
  }
  return withETag(req, `W/"${o.orderId}-${o.version}"`, body);
}

export async function queue(req: Request, deps: OrderDeps) {
  const orders = await deps.store.listQueue();
  const etag = etagOf(orders.map((o) => `${o.orderId}:${o.version}`));
  return withETag(req, etag, { orders: orders.map((o) => view(o, req.caller)) });
}

/**
 * Applies a guarded change. When the guard fails, reads the order again to say
 * why: gone (404), someone else's claim (403 or 409, with who), or wrong status (409).
 */
async function change(req: Request, deps: OrderDeps, c: OrderChange, mustBeClaimer: boolean) {
  return json(200, view(await applyChange(req, deps, c, mustBeClaimer), req.caller));
}

async function applyChange(req: Request, deps: OrderDeps, c: OrderChange, mustBeClaimer: boolean): Promise<Order> {
  const updated = await deps.store.changeOrder(req.params.orderId, c);
  if (updated) return updated;

  const o = await deps.store.getOrder(req.params.orderId);
  if (!o || !ownsOrIsBarista(req.caller, o)) throw new HttpError(404, 'no such order');
  if (mustBeClaimer && o.claimedBy && o.claimedBy !== req.caller.email) {
    throw new HttpError(403, `only ${o.claimedByName ?? 'the barista who claimed it'} can do that`, {
      claimedByName: o.claimedByName,
    });
  }
  if (!mustBeClaimer && o.claimedBy) {
    throw new HttpError(409, `${o.claimedByName ?? 'a barista'} already claimed this order`, {
      status: o.status,
      claimedByName: o.claimedByName,
    });
  }
  throw new HttpError(409, `the order is ${o.status.replace('_', ' ')}`, { status: o.status });
}

export async function cancel(req: Request, deps: OrderDeps) {
  // Checked first so a guest learns nothing about orders that aren't theirs.
  await visibleOrder(deps.store, req);
  return change(
    req,
    deps,
    { from: ['ordered'], claimedBy: 'nobody', set: { status: 'cancelled', cancelledAt: deps.now().toISOString() }, leaveQueue: true },
    false,
  );
}

export async function claim(req: Request, deps: OrderDeps) {
  return change(
    req,
    deps,
    {
      from: ['ordered'],
      claimedBy: 'nobody',
      set: {
        status: 'claimed',
        claimedBy: req.caller.email,
        claimedByName: req.caller.name,
        claimedAt: deps.now().toISOString(),
        currentStep: { item: 0, step: 0 },
      },
    },
    false,
  );
}

export async function step(req: Request, deps: OrderDeps) {
  const body = req.body as { item?: unknown; step?: unknown } | undefined;
  const item = body?.item ?? 0;
  const stepNo = body?.step;
  if (!Number.isInteger(item) || !Number.isInteger(stepNo)) throw new HttpError(400, 'send { item, step } as whole numbers');
  const o = await visibleOrder(deps.store, req);
  const target = o.items[item as number];
  // step == stepCount means every step of that drink is done.
  if (!target || (stepNo as number) < 0 || (stepNo as number) > target.stepCount) {
    throw new HttpError(400, 'no such drink or step in this order');
  }
  return change(
    req,
    deps,
    { from: ['claimed'], claimedBy: req.caller.email, set: { currentStep: { item: item as number, step: stepNo as number } } },
    true,
  );
}

export async function ready(req: Request, deps: OrderDeps) {
  const updated = await applyChange(
    req,
    deps,
    { from: ['claimed'], claimedBy: req.caller.email, set: { status: 'ready', readyAt: deps.now().toISOString() } },
    true,
  );
  // The order is ready whether or not the email goes; the answer says which.
  if (!updated.emailWhenReady) return json(200, view(updated, req.caller));
  let readyEmailResult: 'sent' | 'failed' | 'not set up' = 'not set up';
  if (deps.mailer) {
    try {
      await deps.mailer.send(readyEmail(updated));
      readyEmailResult = 'sent';
    } catch (err) {
      console.error('ready email failed', (err as Error)?.name);
      readyEmailResult = 'failed';
    }
  }
  return json(200, { ...view(updated, req.caller), readyEmail: readyEmailResult });
}

export async function pickedUp(req: Request, deps: OrderDeps) {
  return change(
    req,
    deps,
    {
      from: ['ready'],
      claimedBy: req.caller.email,
      set: { status: 'picked_up', pickedUpAt: deps.now().toISOString() },
      leaveQueue: true,
    },
    true,
  );
}
