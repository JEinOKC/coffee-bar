// The data layer the handlers use. DynamoStore (dynamoStore.ts) is the real one;
// tests use an in-memory stand-in with the same rules.
import type { OrderStatus } from './keys.js';
import type { Drink, DrinkMeta, Order, Person, ShelfItem } from './types.js';

/**
 * A guarded change to an order. It applies only while the order's status is one
 * of `from` and, when `claimedBy` is given, the order is claimed by that email
 * (or, for 'nobody', not claimed at all). Every applied change bumps `version`.
 */
export interface OrderChange {
  from: OrderStatus[];
  claimedBy?: string | 'nobody';
  set: Partial<Omit<Order, 'orderId' | 'version' | 'placedBy' | 'createdAt'>>;
  /** Take the order out of the queue index (picked up or cancelled). */
  leaveQueue?: boolean;
}

/** The parts of a shelf item a barista can change in place. */
export type ShelfChange = Partial<Pick<ShelfItem, 'name' | 'group' | 'level' | 'state' | 'updatedAt' | 'updatedBy'>>;

export interface Store {
  getPerson(email: string): Promise<Person | undefined>;
  /** Whether the People list has anyone in it at all. */
  hasPeople(): Promise<boolean>;
  /** Everyone on the People list. */
  listPeople(): Promise<Person[]>;
  /** Adds a person or replaces their name and roles. */
  putPerson(person: Person): Promise<void>;
  /** Removes a person; false when they weren't on the list. */
  deletePerson(email: string): Promise<boolean>;

  listDrinks(): Promise<DrinkMeta[]>;
  getDrink(drinkId: string): Promise<Drink | undefined>;
  /**
   * Saves a drink with its ingredients, steps and choices in one transaction.
   * 'create' fails (false) if the id is taken; 'replace' fails if the drink is gone,
   * and drops rows the new version no longer has.
   */
  saveDrink(drink: Drink, mode: 'create' | 'replace'): Promise<boolean>;
  /** Deletes a drink and all its rows; false when it wasn't there. */
  deleteDrink(drinkId: string): Promise<boolean>;

  listShelf(): Promise<ShelfItem[]>;
  /** Adds a shelf item; false if the id is taken. */
  createShelfItem(item: ShelfItem): Promise<boolean>;
  /** Changes a shelf item and returns it, or undefined if it is gone. */
  updateShelfItem(itemId: string, change: ShelfChange): Promise<ShelfItem | undefined>;
  /** Removes a shelf item; false when it wasn't there. */
  deleteShelfItem(itemId: string): Promise<boolean>;

  /** Saves a new order; fails if the id is taken. */
  createOrder(order: Order): Promise<void>;
  getOrder(orderId: string): Promise<Order | undefined>;
  /** Orders still in the queue (ordered, claimed, ready), oldest first. */
  listQueue(): Promise<Order[]>;
  /** One person's orders, newest first. */
  listOrdersBy(email: string, limit: number): Promise<Order[]>;
  /** Applies the change and returns the updated order, or undefined if its guard failed or the order is gone. */
  changeOrder(orderId: string, change: OrderChange): Promise<Order | undefined>;
}
