import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from './fixtures.js';

test('the menu shows only drinks with nothing out, grouped by category', async () => {
  const res = await app().call('GET', '/api/menu', 'guest');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    res.json.categories.map((c: any) => [c.category, c.drinks.map((d: any) => d.name)]),
    [['espresso', ['Vanilla oat latte']]],
  );
});

test('a drink comes back on the menu once its machine is working again', async () => {
  const { store, call } = app();
  store.shelf.get('drip-maker')!.state = 'working';
  const names = (await call('GET', '/api/menu', 'guest')).json.categories.flatMap((c: any) => c.drinks.map((d: any) => d.name));
  assert.deepEqual(names, ['Vanilla oat latte', 'Drip coffee']);
});

test('menu choices drop out-of-stock options and move the default to one in stock', async () => {
  const latte = (await app().call('GET', '/api/menu', 'guest')).json.categories[0].drinks[0];
  assert.deepEqual(latte.choices, [
    { group: 'milk', default: 'Oat', options: [{ label: 'Oat', itemId: 'oat' }] },
    { group: 'syrup', default: 'None', options: [{ label: 'None' }, { label: 'Vanilla', itemId: 'vanilla' }] },
  ]);
  assert.equal(latte.steps, undefined);
});

test('one drink shows its steps to a barista but not to a guest', async () => {
  const { call } = app();
  const forGuest = await call('GET', '/api/drinks/latte', 'guest');
  assert.equal(forGuest.statusCode, 200);
  assert.equal(forGuest.json.steps, undefined);
  assert.equal(forGuest.json.makeable, true);

  const forBarista = await call('GET', '/api/drinks/latte', 'barista');
  assert.equal(forBarista.json.steps.length, 3);
  assert.equal(forBarista.json.steps[1].timerSeconds, 30);
});

test('a barista sees why a drink is off the menu', async () => {
  const res = await app().call('GET', '/api/drinks/drip', 'barista');
  assert.equal(res.json.makeable, false);
  assert.deepEqual(res.json.missing, ['Drip coffee maker']);
});

test('an unknown drink is 404', async () => {
  assert.equal((await app().call('GET', '/api/drinks/nope', 'guest')).statusCode, 404);
});
