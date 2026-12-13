# Coffee bar app

A home coffee bar on your own AWS account. Guests order from a menu of drinks the house can make right now; baristas claim orders and make them from step-by-step recipes; everyone sees when a drink is ready.

**Status:** early. Design docs, table layout, infrastructure outline and the commit guard are in place. All 27 API routes are built and tested: the order flow (menu, place, queue, claim, steps, ready with an optional email, picked up, cancel, order again), designing drinks with step-by-step recipes and photos, the shelf with rough stock levels and a shopping list, and the People list with barista and guest roles. The phone screens are built and tested against the API: the guest menu and order status, the barista queue and step-by-step make view, and the drinks, shelf and People screens. The deploy code and a step-by-step runbook are ready; nothing is deployed yet.

## Layout

| Folder | What is in it |
| --- | --- |
| `web/` | Phone-first front end (Vite, React), static files served from S3 and CloudFront. See [web/README.md](web/README.md) |
| `api/` | Lambda code: Cloudflare Access token check, route list with roles, router stub, table keys |
| `infra/` | AWS CDK v2 (TypeScript): DynamoDB table, S3 buckets, CloudFront, HTTP API, Lambdas |
| `config/` | `app.example.json` with placeholders; your real `app.local.json` is git-ignored |
| `docs/` | [Requirements](docs/requirements.md), [decision record](docs/decisions/0001-serverless-aws.md), [screens](docs/screens.md), [data model](docs/data-model.md), [API](docs/api.md), [configuration](docs/configuration.md) |
| `scripts/` | The commit guard and its tests; `deploy/` holds the deploy, Parameter Store and certificate scripts |

## Stack

All serverless in us-east-1: S3 + CloudFront for the site, API Gateway HTTP API + Lambda (Node.js 22, arm64), one on-demand DynamoDB table. Cloudflare proxies the app's hostname and guards it with Cloudflare Access (emailed one-time code); the API verifies the Access token on every call and maps the email to roles (barista, guest). Estimated cost: well under $1 a month at household use.

## Getting started

```sh
git config core.hooksPath .githooks      # turn on the commit guard
cp .private-values.example .private-values   # list your private values
cp config/app.example.json config/app.local.json
npm install
npm run build       # compile the API
npm run typecheck   # type-check the API, infrastructure and tests
npm test            # guard, API and infrastructure tests
npm run synth       # CloudFormation template from placeholder settings; no deploy
```

`npm run synth` needs no AWS credentials. `npm test` synthesizes the stack in memory, so it needs none either.

Deployed settings come from Parameter Store; see [docs/configuration.md](docs/configuration.md).

## Deploying

[docs/deploy.md](docs/deploy.md) walks through it in order: the certificate (`npm run cert`), the Cloudflare Access app, Parameter Store (`npm run params`), the optional ready email, then `npm run deploy`, which checks your settings, runs the tests, builds the screens, shows the diff and asks before deploying.

## Keeping it public-safe

This repository is meant to be public. A pre-commit hook and a CI job block commits that contain your domain, emails, names, AWS account IDs or ARNs. See [docs/configuration.md](docs/configuration.md#the-commit-guard).

## Credits

Screen ideas from Personal Coffeshop and data model ideas from Bar Assistant, both MIT. No code from either is copied. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
