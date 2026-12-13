import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsOf } from '../src/handlers/drinks.js';
import { app, latte } from './fixtures.js';

const mocha = () => ({
  name: 'Mocha',
  description: 'Chocolate and espresso.',
  category: 'espresso',
  glass: 'Mug',
  tools: ['espresso-machine'],
  ingredients: [
    { itemId: 'beans', amount: 18, units: 'g' },
    { itemId: 'oat', amount: 180, units: 'ml' },
    { itemId: 'vanilla', amount: 10, units: 'ml', optional: true },
  ],
  steps: [
    { action: 'Grind and tamp.', itemId: 'beans', amount: 18, units: 'g' },
    { action: 'Pull a double shot.', toolId: 'espresso-machine', timerSeconds: 30 },
    { action: 'Steam the milk to 60 C and pour.', temperature: '60 C' },
  ],
  choices: [{ group: 'milk', default: 'Oat', options: [{ label: 'Oat', itemId: 'oat' }, { label: 'Whole', itemId: 'whole' }] }],
});

test('a barista creates a drink; its needs are worked out from tools, steps and ingredients', async () => {
  const { call } = app();
  const res = await call('POST', '/api/drinks', 'barista', mocha());
  assert.equal(res.statusCode, 201);
  const id = res.json.drinkId;
  assert.equal(res.headers.location, `/api/drinks/${id}`);
  // Oat is a choice option, so stock is checked per choice; vanilla is optional.
  assert.deepEqual(res.json.needs, ['espresso-machine', 'beans']);
  assert.equal(res.json.makeable, true);
  assert.equal(res.json.steps.length, 3);
  assert.equal(res.json.steps[1].timerSeconds, 30);

  const menu = await call('GET', '/api/menu', 'guest');
  const espresso = menu.json.categories.find((c: any) => c.category === 'espresso');
  assert.ok(espresso.drinks.some((d: any) => d.name === 'Mocha'));

  // A guest sees it but not its steps; a barista sees the steps.
  assert.equal((await call('GET', `/api/drinks/${id}`, 'guest')).json.steps, undefined);
  const forEditing = (await call('GET', `/api/drinks/${id}`, 'barista')).json;
  assert.equal(forEditing.steps[0].action, 'Grind and tamp.');
  assert.deepEqual(forEditing.tools, ['espresso-machine']);
});

test('every drink is listed for a barista, with why it cannot be made', async () => {
  const res = await app().call('GET', '/api/drinks', 'barista');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    res.json.drinks.map((d: any) => [d.name, d.makeable, d.missing]),
    [
      ['Vanilla oat latte', true, []],
      ['Drip coffee', false, ['Drip coffee maker']],
    ],
  );
});

test('creating: the shape is checked and each problem named', async () => {
  const { call } = app();
  const bad: [unknown, RegExp][] = [
    [{ ...mocha(), name: '' }, /name is required/],
    [{ ...mocha(), category: 'tea' }, /category must be one of/],
    [{ ...mocha(), steps: [] }, /at least one step/],
    [{ ...mocha(), steps: [{ action: '' }] }, /steps\[0\]\.action is required/],
    [{ ...mocha(), steps: [{ action: 'Wait', timerSeconds: 1.5 }] }, /whole number/],
    [{ ...mocha(), ingredients: [{ amount: 3 }] }, /itemId is required/],
    [{ ...mocha(), choices: [{ group: 'milk', options: [] }] }, /at least one option/],
    [{ ...mocha(), choices: [{ group: 'milk', options: [{ label: 'Oat' }], default: 'Soy' }] }, /default must be one of/],
    [{ ...mocha(), choices: [{ group: 'milk', options: [{ label: 'Oat' }] }, { group: 'Milk', options: [{ label: 'Oat' }] }] }, /listed twice/],
    [{ ...mocha(), photoKey: '../../etc/passwd' }, /photoKey/],
    [{ ...mocha(), steps: Array.from({ length: 31 }, () => ({ action: 'Stir' })) }, /at most 30/],
    [[1, 2], /JSON object/],
  ];
  for (const [body, message] of bad) {
    const res = await call('POST', '/api/drinks', 'barista', body);
    assert.equal(res.statusCode, 400, JSON.stringify(body).slice(0, 80));
    assert.match(res.json.error, message);
  }
});

test('creating: items that are not on the shelf are refused, all named at once', async () => {
  const res = await app().call('POST', '/api/drinks', 'barista', {
    ...mocha(),
    tools: ['kettle'],
    steps: [{ action: 'Add cocoa', itemId: 'cocoa' }],
  });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json.unknownItems.sort(), ['cocoa', 'kettle']);
});

test('creating: two drinks cannot share a name', async () => {
  const res = await app().call('POST', '/api/drinks', 'barista', { ...mocha(), name: 'vanilla OAT latte' });
  assert.equal(res.statusCode, 409);
});

test('replacing a drink changes its steps and choices, and drops what was removed', async () => {
  const { call, store } = app();
  const body = { ...mocha(), name: 'Vanilla oat latte', steps: [{ action: 'Just pour it.' }], choices: [] };
  const res = await call('PUT', '/api/drinks/latte', 'barista', body);
  assert.equal(res.statusCode, 200);
  const saved = await store.getDrink('latte');
  assert.deepEqual(saved?.steps, [{ action: 'Just pour it.' }]);
  assert.deepEqual(saved?.choices, []);
  assert.equal(saved?.description, 'Chocolate and espresso.');
  assert.equal((await call('PUT', '/api/drinks/nope', 'barista', body)).statusCode, 404);
  assert.equal((await call('PUT', '/api/drinks/latte', 'barista', { ...body, name: 'Drip coffee' })).statusCode, 409);
});

test('copying a drink makes a variation with a new id and name', async () => {
  const { call, store } = app();
  const first = await call('POST', '/api/drinks/latte/copy', 'barista');
  assert.equal(first.statusCode, 201);
  assert.equal(first.json.name, 'Vanilla oat latte copy');
  assert.notEqual(first.json.drinkId, 'latte');
  assert.deepEqual(first.json.steps, latte().steps);

  const second = await call('POST', '/api/drinks/latte/copy', 'barista');
  assert.equal(second.json.name, 'Vanilla oat latte copy 2');

  const named = await call('POST', '/api/drinks/latte/copy', 'barista', { name: 'Iced vanilla latte' });
  assert.equal(named.json.name, 'Iced vanilla latte');
  assert.equal((await call('POST', '/api/drinks/latte/copy', 'barista', { name: 'Drip coffee' })).statusCode, 409);
  assert.equal((await call('POST', '/api/drinks/nope/copy', 'barista')).statusCode, 404);

  // The original is untouched.
  assert.deepEqual(await store.getDrink('latte'), latte());
});

test('deleting a drink: refused while an open order needs it, allowed once it is made', async () => {
  const { call, order, store } = app();
  const id = await order();
  const blocked = await call('DELETE', '/api/drinks/latte', 'barista');
  assert.equal(blocked.statusCode, 409);
  assert.deepEqual(blocked.json.orders, [id]);

  await call('POST', `/api/orders/${id}/claim`, 'barista');
  await call('POST', `/api/orders/${id}/ready`, 'barista');
  const res = await call('DELETE', '/api/drinks/latte', 'barista');
  assert.equal(res.statusCode, 204);
  assert.equal(await store.getDrink('latte'), undefined);
  assert.equal((await call('DELETE', '/api/drinks/latte', 'barista')).statusCode, 404);
  // The order still names the drink it was for.
  assert.equal((await call('GET', `/api/orders/${id}`, 'guest')).json.items[0].drinkName, 'Vanilla oat latte');
});

test('a photo upload URL is signed for one image of a set type and size', async () => {
  const { call, photos } = app();
  const res = await call('POST', '/api/photos', 'barista', { contentType: 'image/jpeg', size: 1_000_000 });
  assert.equal(res.statusCode, 201);
  assert.match(res.json.photoKey, /^photos\/[\w-]+\.jpg$/);
  assert.equal(res.json.method, 'PUT');
  assert.equal(res.json.expiresIn, 300);
  assert.deepEqual(photos!.signed, [{ key: res.json.photoKey, contentType: 'image/jpeg', size: 1_000_000, expiresIn: 300 }]);

  // The key it hands out is one a drink will accept.
  const drink = await call('POST', '/api/drinks', 'barista', { ...mocha(), photoKey: res.json.photoKey });
  assert.equal(drink.statusCode, 201);
});

test('a photo that is too big or not an image is refused', async () => {
  const { call } = app();
  assert.equal((await call('POST', '/api/photos', 'barista', { contentType: 'image/jpeg', size: 6 * 1024 * 1024 })).statusCode, 400);
  assert.equal((await call('POST', '/api/photos', 'barista', { contentType: 'text/html', size: 100 })).statusCode, 400);
  assert.equal((await call('POST', '/api/photos', 'barista', { contentType: 'image/png' })).statusCode, 400);
});

test('photo uploads answer 503 when no photo bucket is set up', async () => {
  const res = await app({ photos: null }).call('POST', '/api/photos', 'barista', { contentType: 'image/png', size: 10 });
  assert.equal(res.statusCode, 503);
});

test('needs leave out choice options and optional ingredients, and list each item once', () => {
  assert.deepEqual(
    needsOf({
      tools: ['grinder', 'machine'],
      ingredients: [{ itemId: 'beans' }, { itemId: 'milk' }, { itemId: 'sugar', optional: true }],
      steps: [{ action: 'a', toolId: 'machine' }, { action: 'b', toolId: 'kettle' }],
      choices: [{ group: 'milk', options: [{ label: 'Milk', itemId: 'milk' }, { label: 'None' }] }],
    }),
    ['grinder', 'machine', 'kettle', 'beans'],
  );
});
