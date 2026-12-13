import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from './fixtures.js';

test('the shelf lists machines and supplies, with low and out flagged and out first', async () => {
  const res = await app().call('GET', '/api/shelf', 'barista');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    res.json.restock.map((i: any) => [i.name, i.flag]),
    [
      ['Drip coffee maker', 'out'],
      ['Whole milk', 'out'],
      ['Ground coffee', 'low'],
      ['Vanilla syrup', 'low'],
    ],
  );
  assert.deepEqual(res.json.machines.map((i: any) => i.name), ['Drip coffee maker', 'Espresso machine']);
  assert.equal(res.json.supplies.length, 5);
  const drip = res.json.machines.find((i: any) => i.itemId === 'drip-maker');
  assert.equal(drip.usedBy, 1);
  assert.equal(drip.hides, 1, 'the drip maker being out hides the drip coffee');
  const beans = res.json.supplies.find((i: any) => i.itemId === 'beans');
  assert.equal(beans.flag, undefined);
  assert.equal(beans.hides, 0);
});

test('setting a level to out takes drinks off the menu, and back when restocked', async () => {
  const { call } = app();
  const menuNames = async () =>
    (await call('GET', '/api/menu', 'guest')).json.categories.flatMap((c: any) => c.drinks.map((d: any) => d.name));
  assert.deepEqual(await menuNames(), ['Vanilla oat latte']);

  const out = await call('PATCH', '/api/shelf/beans', 'barista', { level: 'out' });
  assert.equal(out.statusCode, 200);
  assert.equal(out.json.flag, 'out');
  assert.equal(out.json.hides, 1);
  assert.equal(out.json.updatedBy, 'Barista One');
  assert.deepEqual(await menuNames(), []);

  await call('PATCH', '/api/shelf/beans', 'barista', { level: 'just_refilled' });
  await call('PATCH', '/api/shelf/drip-maker', 'barista', { state: 'working' });
  await call('PATCH', '/api/shelf/ground', 'barista', { level: 'plenty' });
  assert.deepEqual(await menuNames(), ['Vanilla oat latte', 'Drip coffee']);
});

test('a choice that runs out drops off the menu, but the drink stays', async () => {
  const { call } = app();
  await call('PATCH', '/api/shelf/vanilla', 'barista', { level: 'out' });
  const latte = (await call('GET', '/api/menu', 'guest')).json.categories[0].drinks[0];
  assert.deepEqual(latte.choices.find((g: any) => g.group === 'syrup').options, [{ label: 'None' }]);
});

test('changing: a supply takes a level and a machine a state, each from the set list', async () => {
  const { call } = app();
  assert.equal((await call('PATCH', '/api/shelf/beans', 'barista', { level: 'half' })).statusCode, 400);
  assert.equal((await call('PATCH', '/api/shelf/beans', 'barista', { state: 'out' })).statusCode, 400);
  assert.equal((await call('PATCH', '/api/shelf/drip-maker', 'barista', { level: 'low' })).statusCode, 400);
  assert.equal((await call('PATCH', '/api/shelf/beans', 'barista', {})).statusCode, 400);
  assert.equal((await call('PATCH', '/api/shelf/nope', 'barista', { level: 'low' })).statusCode, 404);
  assert.equal((await call('PATCH', '/api/shelf/beans', 'barista', { name: 'Oat milk' })).statusCode, 409);
  const renamed = await call('PATCH', '/api/shelf/beans', 'barista', { name: 'House espresso beans', group: 'Coffee' });
  assert.equal(renamed.json.name, 'House espresso beans');
});

test('adding a supply or machine, with sensible defaults', async () => {
  const { call } = app();
  const supply = await call('POST', '/api/shelf', 'barista', { name: 'Caramel syrup', kind: 'supply', group: 'Syrup' });
  assert.equal(supply.statusCode, 201);
  assert.equal(supply.json.level, 'plenty');
  assert.equal(supply.headers.location, `/api/shelf/${supply.json.itemId}`);

  const machine = await call('POST', '/api/shelf', 'barista', { name: 'Milk frother', kind: 'machine' });
  assert.equal(machine.json.state, 'working');
  assert.equal(machine.json.group, 'Equipment');

  const low = await call('POST', '/api/shelf', 'barista', { name: 'Cocoa', kind: 'supply', level: 'low' });
  assert.equal(low.json.flag, 'low');

  assert.equal((await call('POST', '/api/shelf', 'barista', { name: 'caramel SYRUP', kind: 'supply' })).statusCode, 409);
  assert.equal((await call('POST', '/api/shelf', 'barista', { name: 'Kettle' })).statusCode, 400);
  assert.equal((await call('POST', '/api/shelf', 'barista', { name: 'Kettle', kind: 'machine', level: 'low' })).statusCode, 400);
});

test('removing a shelf item: only when no drink uses it', async () => {
  const { call, store } = app();
  const used = await call('DELETE', '/api/shelf/oat', 'barista');
  assert.equal(used.statusCode, 409);
  assert.deepEqual(used.json.drinks, ['Vanilla oat latte']);

  const added = await call('POST', '/api/shelf', 'barista', { name: 'Cocoa', kind: 'supply' });
  assert.equal((await call('DELETE', `/api/shelf/${added.json.itemId}`, 'barista')).statusCode, 204);
  assert.equal(store.shelf.has(added.json.itemId), false);
  assert.equal((await call('DELETE', `/api/shelf/${added.json.itemId}`, 'barista')).statusCode, 404);
});

test('the shopping list puts what unlocks drinks first', async () => {
  const { call } = app();
  const res = await call('GET', '/api/shopping-list', 'barista');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    res.json.items.map((i: any) => [i.name, i.flag, i.unlocks, i.alsoBlocks, i.keepsOnMenu]),
    [
      // The drip coffee needs both the maker and the ground coffee (low, still fine).
      ['Drip coffee maker', 'out', ['Drip coffee'], [], []],
      ['Whole milk', 'out', [], [], []],
      ['Ground coffee', 'low', [], [], []],
      ['Vanilla syrup', 'low', [], [], []],
    ],
  );
  await call('PATCH', '/api/shelf/beans', 'barista', { level: 'low' });
  const later = await call('GET', '/api/shopping-list', 'barista');
  assert.deepEqual(later.json.items.find((i: any) => i.itemId === 'beans').keepsOnMenu, ['Vanilla oat latte']);
});
