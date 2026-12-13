// GET /api/me, GET /api/menu (R7, R8) and GET /api/drinks/{drinkId}.
import { hasRole } from '../access.js';
import { HttpError, json, type Request } from '../http.js';
import { inStockChoices, missingFor, shelfMap } from '../stock.js';
import type { Store } from '../store.js';
import type { Category } from '../types.js';

export const CATEGORIES: Category[] = ['hot', 'iced', 'espresso', 'brewed', 'no coffee'];

/** Optional parts that are switched on for this install, so the screens can hide the rest. */
export interface Features {
  readyEmail: boolean;
  photos: boolean;
}

export async function me(req: Request, features: Features) {
  const { email, name, roles } = req.caller;
  return json(200, { email, name, roles, features });
}

export async function menu(_req: Request, store: Store) {
  const [drinks, shelfItems] = await Promise.all([store.listDrinks(), store.listShelf()]);
  const shelf = shelfMap(shelfItems);
  const makeable = drinks.filter((d) => missingFor(d, shelf).length === 0);
  const full = await Promise.all(makeable.map((d) => store.getDrink(d.drinkId)));

  const categories = CATEGORIES.map((category) => ({
    category,
    drinks: full
      .filter((d) => d && d.category === category)
      .map((d) => ({
        drinkId: d!.drinkId,
        name: d!.name,
        description: d!.description,
        glass: d!.glass,
        photoKey: d!.photoKey,
        choices: inStockChoices(d!.choices, shelf),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((c) => c.drinks.length > 0);

  return json(200, { categories });
}

export async function drink(req: Request, store: Store) {
  const [d, shelfItems] = await Promise.all([store.getDrink(req.params.drinkId), store.listShelf()]);
  if (!d) throw new HttpError(404, 'no such drink');
  const shelf = shelfMap(shelfItems);
  const missing = missingFor(d, shelf);
  const base = {
    drinkId: d.drinkId,
    name: d.name,
    description: d.description,
    category: d.category,
    glass: d.glass,
    photoKey: d.photoKey,
    makeable: missing.length === 0,
    choices: inStockChoices(d.choices, shelf),
  };
  if (!hasRole(req.caller, 'barista')) return json(200, base);
  return json(200, { ...base, missing, tools: d.tools ?? [], needs: d.needs, ingredients: d.ingredients, steps: d.steps, allChoices: d.choices });
}
