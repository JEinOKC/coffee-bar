#!/usr/bin/env node
// CDK entry point. Nothing specific to the owner lives here: the account comes
// from the AWS profile in use, and the real hostname and certificate come from
// config/app.local.json (git-ignored). Secrets and IDs the app reads at run time
// come from Parameter Store.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { App } from 'aws-cdk-lib';
import { CoffeeBarStack } from '../lib/coffee-bar-stack.js';

interface LocalConfig {
  region?: string;
  parameterPrefix?: string;
  appHostname?: string;
  certificateArn?: string;
  readyEmailFrom?: string;
}

const localFile = join(import.meta.dirname, '..', '..', 'config', 'app.local.json');
const local: LocalConfig = existsSync(localFile) ? JSON.parse(readFileSync(localFile, 'utf8')) : {};

const app = new App();
new CoffeeBarStack(app, 'CoffeeBar', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: local.region ?? 'us-east-1' },
  parameterPrefix: local.parameterPrefix ?? '/coffee-bar',
  appHostname: local.appHostname,
  certificateArn: local.certificateArn,
  readyEmailFrom: local.readyEmailFrom,
});
