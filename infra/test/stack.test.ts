// Synthesizes the stack with placeholder settings (no AWS account needed) and
// checks the parts that keep the app private and its data safe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { CoffeeBarStack } from '../lib/coffee-bar-stack.js';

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
