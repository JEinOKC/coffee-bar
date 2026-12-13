// Synthesizes the stack with placeholder settings (no AWS account needed) and
// checks the parts that keep the app private and its data safe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { CoffeeBarStack, checkHostnameSettings } from '../lib/coffee-bar-stack.js';

const app = new App();
const stack = new CoffeeBarStack(app, 'Test', {
  env: { region: 'us-east-1' },
  parameterPrefix: '/coffee-bar',
});
const template = Template.fromStack(stack);

test('one table, with both indexes, point-in-time recovery, kept on delete', () => {
  template.resourceCountIs('AWS::DynamoDB::GlobalTable', 1);
  template.hasResource('AWS::DynamoDB::GlobalTable', {
    DeletionPolicy: 'Retain',
    Properties: Match.objectLike({
      KeySchema: [
        { AttributeName: 'PK', KeyType: 'HASH' },
        { AttributeName: 'SK', KeyType: 'RANGE' },
      ],
      GlobalSecondaryIndexes: [
        Match.objectLike({ IndexName: 'GSI1' }),
        Match.objectLike({ IndexName: 'GSI2' }),
      ],
      Replicas: [Match.objectLike({ PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true } })],
    }),
  });
});

test('both buckets block all public access and require HTTPS', () => {
  const buckets = template.findResources('AWS::S3::Bucket');
  assert.equal(Object.keys(buckets).length, 2);
  for (const b of Object.values(buckets)) {
    assert.deepEqual(b.Properties.PublicAccessBlockConfiguration, {
      BlockPublicAcls: true,
      BlockPublicPolicy: true,
      IgnorePublicAcls: true,
      RestrictPublicBuckets: true,
    });
  }
  template.resourceCountIs('AWS::S3::BucketPolicy', 2);
});

test('every API route goes through the Access authorizer', () => {
  const routes = template.findResources('AWS::ApiGatewayV2::Route');
  assert.ok(Object.keys(routes).length > 0);
  for (const r of Object.values(routes)) {
    assert.equal(r.Properties.AuthorizationType, 'CUSTOM');
    assert.ok(r.Properties.AuthorizerId, 'route has no authorizer');
  }
  template.hasResourceProperties('AWS::ApiGatewayV2::Authorizer', {
    AuthorizerType: 'REQUEST',
    EnableSimpleResponses: true,
    IdentitySource: ['$request.header.Cf-Access-Jwt-Assertion'],
  });
});

test('Access settings come from Parameter Store, not the repo', () => {
  const params = template.toJSON().Parameters as Record<string, { Type: string; Default: string }>;
  const names = Object.values(params)
    .filter((p) => p.Type === 'AWS::SSM::Parameter::Value<String>' && p.Default.startsWith('/coffee-bar/'))
    .map((p) => p.Default)
    .sort();
  assert.deepEqual(names, [
    '/coffee-bar/access/audience',
    '/coffee-bar/access/team-domain',
    '/coffee-bar/people/first-barista',
  ]);
});

test('the site has no custom hostname unless one is configured', () => {
  template.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: Match.objectLike({ Aliases: Match.absent() }),
  });
});

const apiFnEnv = (t: Template) => {
  const fns = t.findResources('AWS::Lambda::Function', {
    Properties: { Environment: { Variables: Match.objectLike({ TABLE_NAME: Match.anyValue() }) } },
  });
  assert.equal(Object.keys(fns).length, 1);
  return Object.values(fns)[0].Properties.Environment.Variables as Record<string, unknown>;
};

test('the ready email is off unless an address is configured', () => {
  assert.equal(apiFnEnv(template).READY_EMAIL_FROM, undefined);
  const policies = JSON.stringify(template.findResources('AWS::IAM::Policy'));
  assert.doesNotMatch(policies, /ses:SendEmail/);
});

test('with an address, the API may send email only from it', () => {
  const withEmail = Template.fromStack(
    new CoffeeBarStack(new App(), 'WithEmail', {
      env: { region: 'us-east-1' },
      parameterPrefix: '/coffee-bar',
      readyEmailFrom: 'coffee@example.com',
    }),
  );
  assert.equal(apiFnEnv(withEmail).READY_EMAIL_FROM, 'coffee@example.com');
  withEmail.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: {
      Statement: Match.arrayWith([
        Match.objectLike({
          Action: 'ses:SendEmail',
          Condition: { StringEquals: { 'ses:FromAddress': 'coffee@example.com' } },
        }),
      ]),
    },
  });
});

test('without a screens build, nothing is uploaded', () => {
  template.resourceCountIs('Custom::CDKBucketDeployment', 0);
});

// A stand-in for web/dist with the shape Vite builds.
const fakeDist = mkdtempSync(join(tmpdir(), 'coffee-dist-'));
mkdirSync(join(fakeDist, 'assets'));
writeFileSync(join(fakeDist, 'index.html'), '<!doctype html><div id="root"></div>');
writeFileSync(join(fakeDist, 'assets', 'index-abc123.js'), 'console.log(1)');

test('with a screens build, assets get long caching, pages none, and the cache is cleared', () => {
  const withSite = Template.fromStack(
    new CoffeeBarStack(new App(), 'WithSite', {
      env: { region: 'us-east-1' },
      parameterPrefix: '/coffee-bar',
      webDistPath: fakeDist,
    }),
  );
  const uploads = Object.values(withSite.findResources('Custom::CDKBucketDeployment')).map((r) => r.Properties);
  assert.equal(uploads.length, 2);
  const assets = uploads.find((u) => u.Include?.includes('assets/*'));
  const pages = uploads.find((u) => u.Exclude?.includes('assets/*') && !u.Include);
  assert.ok(assets && pages, 'expected one upload for assets/ and one for the rest');
  assert.deepEqual(assets.Exclude, ['*']);
  assert.equal(assets.Prune, false);
  assert.deepEqual(assets.SystemMetadata, { 'cache-control': 'public, max-age=31536000, immutable' });
  assert.equal(pages.Prune, true);
  assert.deepEqual(pages.SystemMetadata, { 'cache-control': 'no-cache' });
  assert.ok(pages.DistributionId, 'pages upload should clear the CloudFront cache');
  assert.deepEqual(pages.DistributionPaths, ['/*']);
});

test('the site uses the cheapest edge locations and security headers', () => {
  template.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: Match.objectLike({
      PriceClass: 'PriceClass_100',
      DefaultCacheBehavior: Match.objectLike({ ResponseHeadersPolicyId: Match.anyValue() }),
    }),
  });
});

test('a hostname needs a us-east-1 certificate, and the other way round', () => {
  const cert = (region: string) => ['arn', 'aws', 'acm', region, '123456789012', 'certificate/abc'].join(':');
  assert.throws(() => checkHostnameSettings({ appHostname: 'coffee.example.com' }), /certificateArn is not/);
  assert.throws(() => checkHostnameSettings({ certificateArn: cert('us-east-1') }), /appHostname is not/);
  assert.throws(
    () => checkHostnameSettings({ appHostname: 'coffee.example.com', certificateArn: cert('us-west-2') }),
    /us-east-1/,
  );
  assert.doesNotThrow(() => checkHostnameSettings({ appHostname: 'coffee.example.com', certificateArn: cert('us-east-1') }));
  assert.doesNotThrow(() => checkHostnameSettings({}));
});

test('with a hostname and certificate, CloudFront answers for that name', () => {
  const named = Template.fromStack(
    new CoffeeBarStack(new App(), 'Named', {
      env: { region: 'us-east-1' },
      parameterPrefix: '/coffee-bar',
      appHostname: 'coffee.example.com',
      certificateArn: ['arn', 'aws', 'acm', 'us-east-1', '123456789012', 'certificate/abc'].join(':'),
    }),
  );
  named.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: Match.objectLike({
      Aliases: ['coffee.example.com'],
      ViewerCertificate: Match.objectLike({ SslSupportMethod: 'sni-only' }),
    }),
  });
});
