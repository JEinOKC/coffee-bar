// What can be made now: a drink is makeable when none of the shelf items it
// needs is out (R5, R7), and a choice is offered only when its item is in stock (R8).
import type { ChoiceGroup, DrinkMeta, ShelfItem } from './types.js';

export type Shelf = Map<string, ShelfItem>;

export const shelfMap = (items: ShelfItem[]): Shelf => new Map(items.map((i) => [i.itemId, i]));

/** An item is out when its level or machine state says so, or when it is not on the shelf at all. */
export function isOut(shelf: Shelf, itemId: string): boolean {
  const item = shelf.get(itemId);
  if (!item) return true;
  return item.kind === 'machine' ? item.state === 'out' : item.level === 'out';
}

/** Names of the shelf items that stop this drink being made; empty when it can be made. */
export function missingFor(drink: Pick<DrinkMeta, 'needs'>, shelf: Shelf): string[] {
  return (drink.needs ?? []).filter((id) => isOut(shelf, id)).map((id) => shelf.get(id)?.name ?? id);
}

/** The drink's choice groups with out-of-stock options dropped, and a default that is in stock. */
export function inStockChoices(groups: ChoiceGroup[], shelf: Shelf): ChoiceGroup[] {
  return groups.map((g) => {
    const options = g.options.filter((o) => !o.itemId || !isOut(shelf, o.itemId));
    const keepDefault = options.some((o) => o.label === g.default);
    return { group: g.group, options, default: keepDefault ? g.default : options[0]?.label };
  });
}
