// An in-memory Store with the same guard rules as DynamoStore, so the handlers
// can be tested without AWS.
import type { OrderChange, ShelfChange, Store } from '../src/store.js';
import type { Drink, DrinkMeta, Order, Person, ShelfItem } from '../src/types.js';

const copy = <T>(v: T): T => structuredClone(v);

export class MemoryStore implements Store {
  people = new Map<string, Person>();
  drinks = new Map<string, Drink>();
  shelf = new Map<string, ShelfItem>();
  orders = new Map<string, Order & { inQueue: boolean }>();

  addPerson(p: Person) {
    this.people.set(p.email.toLowerCase(), p);
    return this;
  }
  addDrink(d: Drink) {
    this.drinks.set(d.drinkId, d);
    return this;
  }
  addShelf(...items: ShelfItem[]) {
    items.forEach((i) => this.shelf.set(i.itemId, i));
    return this;
  }

  async getPerson(email: string) {
    const p = this.people.get(email.toLowerCase());
    return p && copy(p);
  }
  async hasPeople() {
    return this.people.size > 0;
  }
  async listPeople() {
    return [...this.people.values()].map(copy);
  }
  async putPerson(p: Person) {
    this.people.set(p.email.toLowerCase(), copy({ ...p, email: p.email.toLowerCase() }));
  }
  async deletePerson(email: string) {
    return this.people.delete(email.toLowerCase());
  }

  async listDrinks(): Promise<DrinkMeta[]> {
    return [...this.drinks.values()].map(({ ingredients, steps, choices, ...meta }) => copy(meta));
  }
  async getDrink(drinkId: string) {
    const d = this.drinks.get(drinkId);
    return d && copy(d);
  }
  async saveDrink(d: Drink, mode: 'create' | 'replace') {
    if (this.drinks.has(d.drinkId) !== (mode === 'replace')) return false;
    this.drinks.set(d.drinkId, copy(d));
    return true;
  }
  async deleteDrink(drinkId: string) {
    return this.drinks.delete(drinkId);
  }
  async listShelf() {
    return [...this.shelf.values()].map(copy);
  }
  async createShelfItem(item: ShelfItem) {
    if (this.shelf.has(item.itemId)) return false;
    this.shelf.set(item.itemId, copy(item));
    return true;
  }
  async updateShelfItem(itemId: string, change: ShelfChange) {
    const item = this.shelf.get(itemId);
    if (!item) return undefined;
    Object.assign(item, copy(change));
    return copy(item);
  }
  async deleteShelfItem(itemId: string) {
    return this.shelf.delete(itemId);
  }

  async createOrder(order: Order) {
    if (this.orders.has(order.orderId)) throw Object.assign(new Error('taken'), { name: 'ConditionalCheckFailedException' });
    this.orders.set(order.orderId, { ...copy(order), inQueue: true });
  }
  private out({ inQueue, ...o }: Order & { inQueue: boolean }): Order {
    return copy(o);
  }
  async getOrder(orderId: string) {
    const o = this.orders.get(orderId);
    return o && this.out(o);
  }
  async listQueue() {
    return [...this.orders.values()]
      .filter((o) => o.inQueue)
      .sort((a, b) => `${a.createdAt}#${a.orderId}`.localeCompare(`${b.createdAt}#${b.orderId}`))
      .map((o) => this.out(o));
  }
  async listOrdersBy(email: string, limit: number) {
    return [...this.orders.values()]
      .filter((o) => o.placedBy === email.toLowerCase())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((o) => this.out(o));
  }
  async changeOrder(orderId: string, c: OrderChange) {
    const o = this.orders.get(orderId);
    if (!o || !c.from.includes(o.status)) return undefined;
    if (c.claimedBy === 'nobody' && o.claimedBy !== undefined) return undefined;
    if (c.claimedBy !== undefined && c.claimedBy !== 'nobody' && o.claimedBy !== c.claimedBy) return undefined;
    Object.assign(o, copy(c.set));
    o.version += 1;
    if (c.leaveQueue) o.inQueue = false;
    return this.out(o);
  }
}
