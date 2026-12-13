// Role checks. The authorizer has already proved the caller's email; here the
// People list turns it into roles, and each route's `access` is enforced.
import type { Role } from './keys.js';
import type { Access } from './routes.js';
import type { Store } from './store.js';
import type { Order, Person } from './types.js';

/**
 * The caller as a Person, or undefined when they are not in the People list.
 * While the list is empty, the first-barista email is let in as barista and
 * guest so the list can be filled in from the app (docs/data-model.md).
 */
export async function loadCaller(store: Store, email: string, firstBarista?: string): Promise<Person | undefined> {
  const e = email.toLowerCase();
  const person = await store.getPerson(e);
  if (person) return { ...person, email: e };
  if (firstBarista && e === firstBarista.toLowerCase() && !(await store.hasPeople())) {
    return { email: e, name: e.split('@')[0], roles: ['barista', 'guest'] };
  }
  return undefined;
}

export const hasRole = (p: Person, role: Role) => p.roles.includes(role);

/**
 * The check made before a handler runs. Order-level access ('order-owner-or-barista',
 * 'claiming-barista') needs the order, so the handler finishes that check; here
 * the caller only needs some role that could pass it.
 */
export function routeAllows(access: Access, p: Person): boolean {
  switch (access) {
    case 'signed-in':
      return true;
    case 'barista':
    case 'claiming-barista':
      return hasRole(p, 'barista');
    case 'guest':
      return hasRole(p, 'guest');
    case 'order-owner-or-barista':
      return hasRole(p, 'barista') || hasRole(p, 'guest');
  }
}

/** Whether this caller may see or cancel this order: whoever placed it, or any barista. */
export const ownsOrIsBarista = (p: Person, o: Order) => o.placedBy === p.email || hasRole(p, 'barista');
