// Shapes the screens get from the API. The stored shapes come straight from the
// API's own types so the two can't drift apart; the rest mirror its handlers.
import type { Level, MachineState, OrderStatus, Role } from '../../../api/src/keys';
import type { Category, ChoiceGroup, Drink, DrinkMeta, Ingredient, Order, Person, ShelfItem, Step } from '../../../api/src/types';

export type { Category, ChoiceGroup, Drink, Ingredient, Level, MachineState, OrderStatus, Person, Role, ShelfItem, Step };

export interface Me extends Person {
  features: { readyEmail: boolean; photos: boolean };
}

export interface MenuDrink {
  drinkId: string;
  name: string;
  description?: string;
  glass?: string;
  photoKey?: string;
  choices: ChoiceGroup[];
}

export interface Menu {
  categories: { category: Category; drinks: MenuDrink[] }[];
}

export interface Recipe {
  drinkId: string;
  glass?: string;
  ingredients: Ingredient[];
  steps: Step[];
}

/** An order as the API shows it: no email addresses, but whose it is. */
export type OrderView = Omit<Order, 'placedBy' | 'claimedBy'> & {
  mine: boolean;
  claimedByMe: boolean;
  /** Only for baristas: each drink's recipe, for the make view. */
  recipes?: (Recipe | null)[];
  readyEmail?: 'sent' | 'failed' | 'not set up';
};

/** A drink as a barista sees it, with whether it can be made now. */
export type DrinkView = DrinkMeta & { makeable: boolean; missing: string[] };

/** GET /api/drinks/{id} for a barista. */
export type DrinkDetail = Omit<Drink, 'choices'> & {
  makeable: boolean;
  missing: string[];
  choices: ChoiceGroup[];
  allChoices: ChoiceGroup[];
};

export type ShelfView = ShelfItem & { flag?: 'low' | 'out'; usedBy: number; hides: number };

export interface Shelf {
  restock: ShelfView[];
  machines: ShelfView[];
  supplies: ShelfView[];
}

export interface ShoppingRow {
  itemId: string;
  name: string;
  kind: 'supply' | 'machine';
  group?: string;
  flag: 'low' | 'out';
  unlocks: string[];
  alsoBlocks: string[];
  keepsOnMenu: string[];
}
