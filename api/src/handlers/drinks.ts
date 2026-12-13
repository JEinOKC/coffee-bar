// Designing drinks (R1, R2, R3): a barista lists every drink with why it can't
// be made, creates or replaces a drink with its ingredients, steps and choices,
// copies one to start a variation, deletes one, and gets a photo upload URL.
// Rules are in docs/api.md.
import { HttpError, json, type Request, type Result } from '../http.js';
import { PHOTO, type PhotoSigner } from '../photos.js';
import { missingFor, shelfMap, type Shelf } from '../stock.js';
import type { Store } from '../store.js';
import type { Category, ChoiceGroup, Drink, Ingredient, Step } from '../types.js';
import { list, number, object, oneOf, requiredText, text, bool } from '../validate.js';
import { CATEGORIES } from './menu.js';

export interface DrinkDeps {
  store: Store;
  now: () => Date;
  newId: (now: Date) => string;
  photos?: PhotoSigner;
}

export const DRINK_LIMITS = {
  name: 60,
  description: 500,
  glass: 40,
  tools: 10,
  ingredients: 30,
  steps: 30,
  choices: 5,
  options: 10,
  label: 40,
  action: 280,
  units: 20,
  note: 120,
  temperature: 30,
  timerSeconds: 3600,
  amount: 10000,
};

const GROUP = /^[a-z][a-z0-9 -]{0,29}$/;

/** A drink as a barista sees it: everything, plus whether it can be made now and why not. */
export function baristaView(d: Drink, shelf: Shelf) {
  const missing = missingFor(d, shelf);
  return { ...d, makeable: missing.length === 0, missing };
}

/**
 * The shelf items a drink can't be made without: its tools, each step's tool,
 * and its non-optional ingredients. An item that is a choice option is left
 * out, because the menu offers only the options in stock (R8).
 */
export function needsOf(d: Pick<Drink, 'tools' | 'ingredients' | 'steps' | 'choices'>): string[] {
  const chosen = new Set(d.choices.flatMap((g) => g.options.map((o) => o.itemId).filter(Boolean)));
  const needs = [
    ...(d.tools ?? []),
    ...d.steps.map((s) => s.toolId),
    ...d.ingredients.filter((i) => !i.optional).map((i) => i.itemId),
  ].filter((id): id is string => !!id && !chosen.has(id));
  return [...new Set(needs)];
}

function shelfId(v: unknown, field: string, shelf: Shelf, unknown: Set<string>): string | undefined {
  const id = text(v, field, 60);
  if (id && !shelf.has(id)) unknown.add(id);
  return id;
}

/** Checks a drink sent by the design screen and turns it into a Drink with the given id. */
export function parseDrink(body: unknown, drinkId: string, shelf: Shelf): Drink {
  const b = object(body, 'the drink');
  const L = DRINK_LIMITS;
  const unknown = new Set<string>();

  const category = oneOf<Category>(b.category, 'category', CATEGORIES);
  if (!category) throw new HttpError(400, `category is required: one of ${CATEGORIES.join(', ')}`);

  const photoKey = text(b.photoKey, 'photoKey', 80);
  if (photoKey && !PHOTO.key.test(photoKey)) throw new HttpError(400, 'photoKey must be one from POST /api/photos');

  const tools = list(b.tools, 'tools', L.tools).map((t, n) => shelfId(t, `tools[${n}]`, shelf, unknown)!).filter(Boolean);

  const ingredients: Ingredient[] = list(b.ingredients, 'ingredients', L.ingredients).map((raw, n) => {
    const i = object(raw, `ingredients[${n}]`);
    const itemId = shelfId(i.itemId, `ingredients[${n}].itemId`, shelf, unknown);
    if (!itemId) throw new HttpError(400, `ingredients[${n}].itemId is required`);
    return dropEmpty({
      itemId,
      amount: number(i.amount, `ingredients[${n}].amount`, { min: 0, max: L.amount }),
      units: text(i.units, `ingredients[${n}].units`, L.units),
      note: text(i.note, `ingredients[${n}].note`, L.note),
      optional: bool(i.optional, `ingredients[${n}].optional`) || undefined,
    });
  });

  const rawSteps = list(b.steps, 'steps', L.steps);
  if (rawSteps.length === 0) throw new HttpError(400, 'a drink needs at least one step');
  const steps: Step[] = rawSteps.map((raw, n) => {
    const s = object(raw, `steps[${n}]`);
    return dropEmpty({
      action: requiredText(s.action, `steps[${n}].action`, L.action),
      itemId: shelfId(s.itemId, `steps[${n}].itemId`, shelf, unknown),
      amount: number(s.amount, `steps[${n}].amount`, { min: 0, max: L.amount }),
      units: text(s.units, `steps[${n}].units`, L.units),
      toolId: shelfId(s.toolId, `steps[${n}].toolId`, shelf, unknown),
      timerSeconds: number(s.timerSeconds, `steps[${n}].timerSeconds`, { min: 1, max: L.timerSeconds, whole: true }),
      temperature: text(s.temperature, `steps[${n}].temperature`, L.temperature),
    });
  });

  const groups = new Set<string>();
  const choices: ChoiceGroup[] = list(b.choices, 'choices', L.choices).map((raw, n) => {
    const c = object(raw, `choices[${n}]`);
    const group = requiredText(c.group, `choices[${n}].group`, 30).toLowerCase();
    if (!GROUP.test(group)) throw new HttpError(400, `choices[${n}].group must be lower-case letters, digits, spaces or dashes`);
    if (groups.has(group)) throw new HttpError(400, `the ${group} choice is listed twice`);
    groups.add(group);
    const labels = new Set<string>();
    const options = list(c.options, `choices[${n}].options`, L.options).map((rawO, m) => {
      const o = object(rawO, `choices[${n}].options[${m}]`);
      const label = requiredText(o.label, `choices[${n}].options[${m}].label`, L.label);
      if (labels.has(label)) throw new HttpError(400, `the ${group} option ${label} is listed twice`);
      labels.add(label);
      return dropEmpty({ label, itemId: shelfId(o.itemId, `choices[${n}].options[${m}].itemId`, shelf, unknown) });
    });
    if (options.length === 0) throw new HttpError(400, `the ${group} choice needs at least one option`);
    const def = text(c.default, `choices[${n}].default`, L.label);
    if (def && !labels.has(def)) throw new HttpError(400, `the ${group} default must be one of its options`);
    return dropEmpty({ group, options, default: def });
  });

  if (unknown.size > 0) throw new HttpError(400, 'these are not on the shelf', { unknownItems: [...unknown] });

  const drink: Drink = dropEmpty({
    drinkId,
    name: requiredText(b.name, 'name', L.name),
    description: text(b.description, 'description', L.description),
    category,
    glass: text(b.glass, 'glass', L.glass),
    photoKey,
    tools: tools.length ? [...new Set(tools)] : undefined,
    needs: [],
    ingredients,
    steps,
    choices,
  });
  drink.needs = needsOf(drink);
  return drink;
}

function dropEmpty<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}

async function nameTaken(store: Store, name: string, except?: string) {
  const all = await store.listDrinks();
  return all.some((d) => d.drinkId !== except && d.name.toLowerCase() === name.toLowerCase());
}

export async function listDrinks(_req: Request, deps: DrinkDeps) {
  const [drinks, items] = await Promise.all([deps.store.listDrinks(), deps.store.listShelf()]);
  const shelf = shelfMap(items);
  const order = (c: Category) => CATEGORIES.indexOf(c);
  const out = drinks
    .map((d) => {
      const missing = missingFor(d, shelf);
      return { ...d, makeable: missing.length === 0, missing };
    })
    .sort((a, b) => order(a.category) - order(b.category) || a.name.localeCompare(b.name));
  return json(200, { drinks: out });
}

export async function createDrink(req: Request, deps: DrinkDeps): Promise<Result> {
  const shelf = shelfMap(await deps.store.listShelf());
  const drink = parseDrink(req.body, deps.newId(deps.now()), shelf);
  if (await nameTaken(deps.store, drink.name)) throw new HttpError(409, `there is already a drink called ${drink.name}`);
  if (!(await deps.store.saveDrink(drink, 'create'))) throw new HttpError(409, 'that drink id is taken; try again');
  return json(201, baristaView(drink, shelf), { location: `/api/drinks/${drink.drinkId}` });
}

export async function replaceDrink(req: Request, deps: DrinkDeps): Promise<Result> {
  const { drinkId } = req.params;
  const [existing, items] = await Promise.all([deps.store.getDrink(drinkId), deps.store.listShelf()]);
  if (!existing) throw new HttpError(404, 'no such drink');
  const shelf = shelfMap(items);
  const drink = parseDrink(req.body, drinkId, shelf);
  if (await nameTaken(deps.store, drink.name, drinkId)) throw new HttpError(409, `there is already a drink called ${drink.name}`);
  if (!(await deps.store.saveDrink(drink, 'replace'))) throw new HttpError(404, 'no such drink');
  return json(200, baristaView(drink, shelf));
}

export async function copyDrink(req: Request, deps: DrinkDeps): Promise<Result> {
  const [source, items] = await Promise.all([deps.store.getDrink(req.params.drinkId), deps.store.listShelf()]);
  if (!source) throw new HttpError(404, 'no such drink');
  const b = req.body === undefined ? {} : object(req.body, 'the copy');
  let name = text(b.name, 'name', DRINK_LIMITS.name);
  if (!name) {
    const base = `${source.name} copy`.slice(0, DRINK_LIMITS.name);
    name = base;
    for (let n = 2; await nameTaken(deps.store, name); n++) name = `${base.slice(0, DRINK_LIMITS.name - 3)} ${n}`;
  } else if (await nameTaken(deps.store, name)) {
    throw new HttpError(409, `there is already a drink called ${name}`);
  }
  const copy: Drink = { ...structuredClone(source), drinkId: deps.newId(deps.now()), name };
  if (!(await deps.store.saveDrink(copy, 'create'))) throw new HttpError(409, 'that drink id is taken; try again');
  return json(201, baristaView(copy, shelfMap(items)), { location: `/api/drinks/${copy.drinkId}` });
}

export async function deleteDrink(req: Request, deps: DrinkDeps): Promise<Result> {
  const { drinkId } = req.params;
  if (!(await deps.store.getDrink(drinkId))) throw new HttpError(404, 'no such drink');
  // The make view needs the recipe, so a drink can't go while an order still needs making.
  const open = (await deps.store.listQueue()).filter(
    (o) => (o.status === 'ordered' || o.status === 'claimed') && o.items.some((i) => i.drinkId === drinkId),
  );
  if (open.length > 0) {
    throw new HttpError(409, 'an open order still needs this drink', { orders: open.map((o) => o.orderId) });
  }
  if (!(await deps.store.deleteDrink(drinkId))) throw new HttpError(404, 'no such drink');
  return { statusCode: 204, headers: { 'cache-control': 'no-store' }, body: '' };
}

export async function photoUploadUrl(req: Request, deps: DrinkDeps): Promise<Result> {
  if (!deps.photos) throw new HttpError(503, 'photo uploads are not set up');
  const b = object(req.body, 'the photo details');
  const contentType = oneOf(b.contentType, 'contentType', Object.keys(PHOTO.types));
  if (!contentType) throw new HttpError(400, `contentType is required: one of ${Object.keys(PHOTO.types).join(', ')}`);
  const size = number(b.size, 'size', { min: 1, max: PHOTO.maxBytes, whole: true });
  if (size === undefined) throw new HttpError(400, 'size is required, in bytes');
  const photoKey = `photos/${deps.newId(deps.now())}.${PHOTO.types[contentType]}`;
  const uploadUrl = await deps.photos.uploadUrl({ key: photoKey, contentType, size, expiresIn: PHOTO.expiresIn });
  return json(201, {
    uploadUrl,
    photoKey,
    method: 'PUT',
    headers: { 'content-type': contentType },
    expiresIn: PHOTO.expiresIn,
    maxBytes: PHOTO.maxBytes,
  });
}
