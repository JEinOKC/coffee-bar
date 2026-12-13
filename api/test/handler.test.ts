import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handler } from '../src/index.js';

type Result = { statusCode: number; headers: Record<string, string>; body: string };

async function call(method: string, path: string, email: string | null = 'guest@example.com') {
  const event = {
    rawPath: path,
    requestContext: { http: { method }, authorizer: email === null ? undefined : { lambda: { email } } },
  };
  const res = (await handler(event as never)) as Result;
  return { ...res, json: JSON.parse(res.body) };
}

test('a request with no signed-in email gets 401', async () => {
  assert.equal((await call('GET', '/api/me', null)).statusCode, 401);
  assert.equal((await call('GET', '/api/me', '')).statusCode, 401);
});

test('an unknown path gets 404', async () => {
  assert.equal((await call('GET', '/api/nope')).statusCode, 404);
});

test('a known path with the wrong method gets 404', async () => {
  assert.equal((await call('PATCH', '/api/me')).statusCode, 404);
});

test('a path with an extra segment does not match a shorter route', async () => {
  assert.equal((await call('GET', '/api/drinks/abc/extra')).statusCode, 404);
});

test('/api/orders/mine is its own route, not an order id', async () => {
  assert.equal((await call('GET', '/api/orders/mine')).json.route, 'GET /api/orders/mine');
  assert.equal((await call('GET', '/api/orders/o-123')).json.route, 'GET /api/orders/{orderId}');
});

test('an email in the path matches the {email} route', async () => {
  assert.equal((await call('PUT', '/api/people/guest@example.com')).json.route, 'PUT /api/people/{email}');
});

test('known routes answer 501 for now, never cached', async () => {
  const res = await call('POST', '/api/orders/o-123/claim');
  assert.equal(res.statusCode, 501);
  assert.equal(res.json.route, 'POST /api/orders/{orderId}/claim');
  assert.equal(res.headers['cache-control'], 'no-store');
});
