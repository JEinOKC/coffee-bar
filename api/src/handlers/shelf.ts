// The shelf (R4, R5, R6, R16): supplies with a rough level and machines that
// are working or out. Low and out are flagged, an item that is out hides every
// drink that needs it, and the shopping list says what to buy to unlock drinks.
// Rules are in docs/api.md.
import type { Level, MachineState } from '../keys.js';
import { HttpError, json, type Request, type Result } from '../http.js';
import { isOut, missingFor, shelfMap } from '../stock.js';
import type { ShelfChange, Store } from '../store.js';
import type { Drink, DrinkMeta, ShelfItem } from '../types.js';
import { object, oneOf, requiredText, text } from '../validate.js';

export interface ShelfDeps {
  store: Store;
  now: () => Date;
  newId: (now: Date) => string;
}

export const LEVELS: Level[] = ['just_refilled', 'plenty', 'low', 'out'];
export const MACHINE_STATES: MachineState[] = ['working', 'out'];
const LIMITS = { name: 60, group: 30 };

/** 'out' or 'low' when a barista should restock it, otherwise undefined. */
export function flagOf(i: ShelfItem): 'out' | 'low' | undefined {
  if (i.kind === 'machine') return i.state === 'out' ? 'out' : undefined;
  if (i.level === 'out') return 'out';
  if (i.level === 'low') return 'low';
  return undefined;
}

/** For each item: how many drinks need it, and how many it hides right now by being out. */
function usage(items: ShelfItem[], drinks: DrinkMeta[]) {
  const shelf = shelfMap(items);
  return (i: ShelfItem) => {
    const needing = drinks.filter((d) => d.needs.includes(i.itemId));
    return { usedBy: needing.length, hides: isOut(shelf, i.itemId) ? needing.length : 0 };
  };
}

const view = (i: ShelfItem, u: { usedBy: number; hides: number }) => {
  const flag = flagOf(i);
  return { ...i, ...(flag ? { flag } : {}), ...u };
};

export async function getShelf(_req: Request, deps: ShelfDeps) {
  const [items, drinks] = await Promise.all([deps.store.listShelf(), deps.store.listDrinks()]);
  const use = usage(items, drinks);
  const sorted = items.slice().sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '') || a.name.localeCompare(b.name));
  const views = sorted.map((i) => view(i, use(i)));
  return json(200, {
    // Out first, then low: what to restock at a glance (R16).
    restock: views.filter((v) => v.flag).sort((a, b) => (a.flag === b.flag ? 0 : a.flag === 'out' ? -1 : 1)),
    machines: views.filter((v) => v.kind === 'machine'),
    supplies: views.filter((v) => v.kind === 'supply'),
  });
}

export async function addShelfItem(req: Request, deps: ShelfDeps): Promise<Result> {
  const b = object(req.body, 'the shelf item');
  const name = requiredText(b.name, 'name', LIMITS.name);
  const kind = oneOf(b.kind, 'kind', ['supply', 'machine'] as const);
  if (!kind) throw new HttpError(400, 'kind is required: supply or machine');
  const group = text(b.group, 'group', LIMITS.group) ?? (kind === 'machine' ? 'Equipment' : undefined);
  const now = deps.now();
  const item: ShelfItem = {
    itemId: deps.newId(now),
    name,
    kind,
    ...(group ? { group } : {}),
    ...(kind === 'supply'
      ? { level: levelFor(b) ?? 'plenty' }
      : { state: stateFor(b) ?? 'working' }),
    updatedAt: now.toISOString(),
    updatedBy: req.caller.name,
  };
  const items = await deps.store.listShelf();
  if (items.some((i) => i.name.toLowerCase() === name.toLowerCase())) {
    throw new HttpError(409, `there is already a shelf item called ${name}`);
  }
  if (!(await deps.store.createShelfItem(item))) throw new HttpError(409, 'that item id is taken; try again');
  return json(201, view(item, { usedBy: 0, hides: 0 }), { location: `/api/shelf/${item.itemId}` });
}

function levelFor(b: Record<string, unknown>) {
  if (b.state !== undefined) throw new HttpError(400, 'a supply has a level, not a state');
  return oneOf(b.level, 'level', LEVELS);
}

function stateFor(b: Record<string, unknown>) {
  if (b.level !== undefined) throw new HttpError(400, 'a machine has a state, not a level');
  return oneOf(b.state, 'state', MACHINE_STATES);
}

export async function changeShelfItem(req: Request, deps: ShelfDeps): Promise<Result> {
  const { itemId } = req.params;
  const b = object(req.body, 'the change');
  const items = await deps.store.listShelf();
  const item = items.find((i) => i.itemId === itemId);
  if (!item) throw new HttpError(404, 'no such shelf item');

  const change: ShelfChange = {};
  const name = text(b.name, 'name', LIMITS.name);
  if (b.name !== undefined && !name) throw new HttpError(400, 'name cannot be empty');
  if (name && name !== item.name) {
    if (items.some((i) => i.itemId !== itemId && i.name.toLowerCase() === name.toLowerCase())) {
      throw new HttpError(409, `there is already a shelf item called ${name}`);
    }
    change.name = name;
  }
  const group = text(b.group, 'group', LIMITS.group);
  if (group) change.group = group;
  if (item.kind === 'supply') {
    const level = levelFor(b);
    if (level) change.level = level;
  } else {
    const state = stateFor(b);
    if (state) change.state = state;
  }
  if (Object.keys(change).length === 0) throw new HttpError(400, 'send a level, state, name or group to change');
  change.updatedAt = deps.now().toISOString();
  change.updatedBy = req.caller.name;

  const updated = await deps.store.updateShelfItem(itemId, change);
  if (!updated) throw new HttpError(404, 'no such shelf item');
  const drinks = await deps.store.listDrinks();
  const after = items.map((i) => (i.itemId === itemId ? updated : i));
  return json(200, view(updated, usage(after, drinks)(updated)));
}

/** The drinks that use a shelf item anywhere: needs, tools, ingredients, steps or choices. */
function usersOf(itemId: string, drinks: Drink[]): string[] {
  return drinks
    .filter(
      (d) =>
        d.needs.includes(itemId) ||
        (d.tools ?? []).includes(itemId) ||
        d.ingredients.some((i) => i.itemId === itemId) ||
        d.steps.some((s) => s.itemId === itemId || s.toolId === itemId) ||
        d.choices.some((g) => g.options.some((o) => o.itemId === itemId)),
    )
    .map((d) => d.name);
}

export async function removeShelfItem(req: Request, deps: ShelfDeps): Promise<Result> {
  const { itemId } = req.params;
  const items = await deps.store.listShelf();
  if (!items.some((i) => i.itemId === itemId)) throw new HttpError(404, 'no such shelf item');
  const metas = await deps.store.listDrinks();
  const drinks = (await Promise.all(metas.map((m) => deps.store.getDrink(m.drinkId)))).filter((d): d is Drink => !!d);
  const users = usersOf(itemId, drinks);
  if (users.length > 0) throw new HttpError(409, 'drinks still use this item', { drinks: users.sort() });
  if (!(await deps.store.deleteShelfItem(itemId))) throw new HttpError(404, 'no such shelf item');
  return { statusCode: 204, headers: { 'cache-control': 'no-store' }, body: '' };
}

/**
 * What to buy (or fix) to unlock more drinks (R6). Each out or low item lists
 * the drinks it alone would unlock, the drinks it blocks along with something
 * else, and for a low item the drinks that will vanish when it runs out.
 */
export async function shoppingList(_req: Request, deps: ShelfDeps) {
  const [items, drinks] = await Promise.all([deps.store.listShelf(), deps.store.listDrinks()]);
  const shelf = shelfMap(items);
  const missing = new Map(drinks.map((d) => [d.drinkId, missingFor(d, shelf)]));
  const flagged = items.filter((i) => flagOf(i));
  const rows = flagged.map((i) => {
    const needing = drinks.filter((d) => d.needs.includes(i.itemId));
    const out = flagOf(i) === 'out';
    const names = (ds: DrinkMeta[]) => ds.map((d) => d.name).sort();
    return {
      itemId: i.itemId,
      name: i.name,
      kind: i.kind,
      ...(i.group ? { group: i.group } : {}),
      flag: flagOf(i)!,
      unlocks: out ? names(needing.filter((d) => missing.get(d.drinkId)!.length === 1)) : [],
      alsoBlocks: out ? names(needing.filter((d) => missing.get(d.drinkId)!.length > 1)) : [],
      keepsOnMenu: out ? [] : names(needing.filter((d) => missing.get(d.drinkId)!.length === 0)),
    };
  });
  rows.sort(
    (a, b) =>
      (a.flag === b.flag ? 0 : a.flag === 'out' ? -1 : 1) ||
      b.unlocks.length - a.unlocks.length ||
      b.keepsOnMenu.length - a.keepsOnMenu.length ||
      a.name.localeCompare(b.name),
  );
  return json(200, { items: rows });
}
