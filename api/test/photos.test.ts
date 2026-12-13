// The real S3 signer, with made-up credentials: signing happens locally, so no AWS account is used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { S3Client } from '@aws-sdk/client-s3';
import { S3PhotoSigner } from '../src/photos.js';

test('the upload URL is a PUT to the photo bucket for that key, signed for the type and exact size, for 5 minutes', async () => {
  const s3 = new S3Client({ region: 'us-east-1', credentials: { accessKeyId: 'TESTKEY', secretAccessKey: 'TESTSECRET' } });
  const url = new URL(
    await new S3PhotoSigner('photo-bucket', s3).uploadUrl({ key: 'photos/abc.jpg', contentType: 'image/jpeg', size: 1234, expiresIn: 300 }),
  );
  assert.equal(url.protocol, 'https:');
  assert.match(url.hostname, /^photo-bucket\.s3\./);
  assert.equal(url.pathname, '/photos/abc.jpg');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '300');
  const signed = url.searchParams.get('X-Amz-SignedHeaders')!.split(';');
  assert.ok(signed.includes('content-type') && signed.includes('content-length'), signed.join(';'));
});
