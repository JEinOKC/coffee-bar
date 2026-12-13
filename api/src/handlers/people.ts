// The People list: who may use the app and what they do there. Roles are what
// people do (barista, guest), and one person can hold both. The list always
// keeps at least one barista. Rules are in docs/api.md.
import { hasRole } from '../access.js';
import { HttpError, json, type Request, type Result } from '../http.js';
import type { Role } from '../keys.js';
import type { Store } from '../store.js';
import type { Person } from '../types.js';
import { list, object, requiredText } from '../validate.js';

export interface PeopleDeps {
  store: Store;
}

export const ROLES: Role[] = ['barista', 'guest'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const byName = (a: Person, b: Person) => a.name.localeCompare(b.name) || a.email.localeCompare(b.email);

function emailParam(req: Request): string {
  const email = (req.params.email ?? '').trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) throw new HttpError(400, 'that is not an email address');
  return email;
}

export async function listPeople(_req: Request, deps: PeopleDeps) {
  const people = (await deps.store.listPeople()).sort(byName);
  return json(200, { people: people.map(({ email, name, roles }) => ({ email, name, roles })) });
}

export async function putPerson(req: Request, deps: PeopleDeps): Promise<Result> {
  const email = emailParam(req);
  const b = object(req.body, 'the person');
  const name = requiredText(b.name, 'name', 60);
  const rawRoles = list(b.roles, 'roles', ROLES.length);
  if (rawRoles.some((r) => !ROLES.includes(r as Role))) throw new HttpError(400, `roles must be from: ${ROLES.join(', ')}`);
  const roles = ROLES.filter((r) => rawRoles.includes(r));
  if (roles.length === 0) throw new HttpError(400, 'give at least one role: barista or guest');

  const people = await deps.store.listPeople();
  const existing = people.find((p) => p.email === email);

  // While the list is empty the first barista is let in without being on it.
  // Put them on it first, so adding someone else doesn't lock them out.
  if (people.length === 0 && email !== req.caller.email) {
    await deps.store.putPerson({ email: req.caller.email, name: req.caller.name, roles: ['barista', 'guest'] });
    people.push({ email: req.caller.email, name: req.caller.name, roles: ['barista', 'guest'] });
  }

  const person: Person = { email, name, roles };
  const after = [...people.filter((p) => p.email !== email), person];
  if (!after.some((p) => hasRole(p, 'barista'))) throw new HttpError(409, 'the People list needs at least one barista');
  await deps.store.putPerson(person);
  return json(existing ? 200 : 201, person, existing ? {} : { location: `/api/people/${encodeURIComponent(email)}` });
}

export async function removePerson(req: Request, deps: PeopleDeps): Promise<Result> {
  const email = emailParam(req);
  const people = await deps.store.listPeople();
  const person = people.find((p) => p.email === email);
  if (!person) throw new HttpError(404, 'that person is not on the People list');
  if (hasRole(person, 'barista') && people.filter((p) => hasRole(p, 'barista')).length <= 1) {
    throw new HttpError(409, 'the People list needs at least one barista');
  }
  if (!(await deps.store.deletePerson(email))) throw new HttpError(404, 'that person is not on the People list');
  return { statusCode: 204, headers: { 'cache-control': 'no-store' }, body: '' };
}
