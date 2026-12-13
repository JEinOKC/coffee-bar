// Single Lambda behind the HTTP API. The authorizer has already checked the
// Cloudflare Access token; app.ts looks up the caller's roles and routes.
import { createHandler } from './app.js';
import { DynamoStore } from './dynamoStore.js';

export const handler = createHandler({
  store: new DynamoStore(process.env.TABLE_NAME ?? ''),
  firstBarista: process.env.FIRST_BARISTA_EMAIL || undefined,
});
