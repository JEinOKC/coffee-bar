#!/usr/bin/env node
// Gets the TLS certificate CloudFront needs for the app's hostname, from ACM in
// us-east-1. Runs on your machine with the AWS CLI and your AWS profile.
//
//   npm run cert -- request   asks ACM for a certificate and prints the DNS record
//                             to add in Cloudflare so ACM can check you own the name
//   npm run cert -- status    shows whether it has been issued, and its ARN
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readLocalConfig, configProblems } from './lib.mjs';

const REGION = 'us-east-1'; // CloudFront only uses certificates from here.
const root = fileURLToPath(new URL('../..', import.meta.url));
const aws = (...args) =>
  JSON.parse(execFileSync('aws', [...args, '--region', REGION, '--output', 'json'], { stdio: ['ignore', 'pipe', 'inherit'] }).toString());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findArn(hostname, cfg) {
  if (cfg.certificateArn && !configProblems({ ...cfg, appHostname: hostname }, ['certificateArn']).length) return cfg.certificateArn;
  const list = aws('acm', 'list-certificates', '--certificate-statuses', 'PENDING_VALIDATION', 'ISSUED');
  return list.CertificateSummaryList.find((c) => c.DomainName === hostname)?.CertificateArn;
}

function printRecord(cert) {
  const rec = cert.DomainValidationOptions?.[0]?.ResourceRecord;
  if (!rec) return false;
  console.log('\nAdd this record in Cloudflare (DNS > Records), with the proxy OFF (grey cloud, "DNS only"):');
  console.log(`  Type:   ${rec.Type}`);
  console.log(`  Name:   ${rec.Name}`);
  console.log(`  Target: ${rec.Value}`);
  console.log('\nKeep it after the certificate is issued; ACM uses it to renew automatically.');
  return true;
}

async function main(cmd) {
  const cfg = readLocalConfig(root);
  const problems = configProblems(cfg, ['appHostname']).filter((p) => p.startsWith('appHostname'));
  if (problems.length) throw new Error(`Set appHostname in config/app.local.json first: ${problems.join(' ')}`);
  const host = cfg.appHostname;

  if (cmd === 'request') {
    let arn = await findArn(host, cfg);
    if (arn) console.log(`A certificate for ${host} already exists; reusing it.`);
    else {
      arn = aws('acm', 'request-certificate', '--domain-name', host, '--validation-method', 'DNS', '--idempotency-token', 'coffeebarapp')
        .CertificateArn;
      console.log(`Requested a certificate for ${host}.`);
    }
    // ACM takes a few seconds to produce the validation record.
    for (let i = 0; i < 12; i++) {
      if (printRecord(aws('acm', 'describe-certificate', '--certificate-arn', arn).Certificate)) break;
      await sleep(5000);
    }
    console.log(`\nThen run \`npm run cert -- status\` until it says ISSUED.\nCertificate ARN: ${arn}`);
    return;
  }

  if (cmd === 'status') {
    const arn = await findArn(host, cfg);
    if (!arn) throw new Error(`No certificate for ${host} yet. Run \`npm run cert -- request\`.`);
    const cert = aws('acm', 'describe-certificate', '--certificate-arn', arn).Certificate;
    console.log(`${host}: ${cert.Status}`);
    if (cert.Status === 'ISSUED') {
      console.log(`\nPut this in config/app.local.json as "certificateArn":\n  ${arn}`);
    } else if (cert.Status === 'PENDING_VALIDATION') {
      printRecord(cert);
      console.log('\nIssuing usually takes a few minutes after the record is in place.');
    }
    return;
  }

  throw new Error('Usage: npm run cert -- request | status');
}

main(process.argv[2]).catch((err) => {
  console.error(err.message);
  process.exit(1);
});
