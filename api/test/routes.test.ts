import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { routes } from '../src/routes.js';

test('every route is under /api/ and listed once', () => {
  const seen = new Set<string>();
  for (const r of routes) {
    assert.match(r.path, /^\/api\//);
    const key = `${r.method} ${r.path}`;
    assert.ok(!seen.has(key), `${key} is listed twice`);
    seen.add(key);
  }
});

test('literal paths come before the {param} routes they would collide with', () => {
  const mine = routes.findIndex((r) => r.method === 'GET' && r.path === '/api/orders/mine');
  const byId = routes.findIndex((r) => r.method === 'GET' && r.path === '/api/orders/{orderId}');
  assert.ok(mine >= 0 && byId >= 0 && mine < byId);
});

test('docs/api.md lists the same routes in the same order', () => {
  const doc = readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'api.md'), 'utf8');
  const rows = [...doc.matchAll(/^\| (GET|POST|PUT|PATCH|DELETE) \| `([^`]+)` \|/gm)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(rows, routes.map((r) => `${r.method} ${r.path}`));
  assert.match(doc, new RegExp(`^${routes.length} routes\\.$`, 'm'));
});
