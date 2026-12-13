// Single Lambda behind the HTTP API. The authorizer has already checked the
// Cloudflare Access token; app.ts looks up the caller's roles and routes.
// The ready email and photo uploads switch on only when their settings are present.
import { createHandler } from './app.js';
import { DynamoStore } from './dynamoStore.js';
import { SesMailer } from './mailer.js';
import { S3PhotoSigner } from './photos.js';

const env = process.env;

export const handler = createHandler({
  store: new DynamoStore(env.TABLE_NAME ?? ''),
  firstBarista: env.FIRST_BARISTA_EMAIL || undefined,
  mailer: env.READY_EMAIL_FROM ? new SesMailer(env.READY_EMAIL_FROM) : undefined,
  photos: env.PHOTO_BUCKET ? new S3PhotoSigner(env.PHOTO_BUCKET) : undefined,
});
