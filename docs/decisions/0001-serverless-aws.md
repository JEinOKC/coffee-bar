# ADR 0001: Build on a serverless AWS stack, using two open-source projects as blueprints

- **Status:** Proposed (Dec 13, 2026). Becomes Accepted when the owner says so.
- **Related:** [requirements](../requirements.md), [data model](../data-model.md), [API](../api.md)

## Context

The app needs two halves: a recipe and stock back end, and an ordering and make-queue front end. Two MIT-licensed projects each cover one half: **Bar Assistant** (PHP/Laravel with Redis and Meilisearch) and **Personal Coffeshop** (Next.js 15 with Firebase).

The target AWS account runs only serverless pieces in us-east-1: front ends on S3 and CloudFront, HTTP APIs on Lambda, and DynamoDB. The app should cost close to nothing inside that stack. Bar Assistant needs a server running all the time, so running the two projects together does not fit.

## Decision

Build the app on the serverless pattern, and use the two projects as blueprints instead of running them.

1. **Front end:** static files served from S3 through CloudFront; pages call the API from the browser. First planned as a Next.js fork of Personal Coffeshop's screens; built instead as a small Vite and React app written for this project, using Personal Coffeshop only for ideas, because most screens (make view, drink designer, shelf, People) were new anyway and it avoids removing Firebase.
2. **API:** one API Gateway HTTP API with Lambda (Node.js 22, arm64).
3. **Data:** one DynamoDB table in on-demand mode holding people, drinks, steps, shelf items and orders ([data model](../data-model.md)). Bar Assistant's model is the template: a drink lists ingredients with amount, units and note.
4. **Structured steps from day one:** each step is its own item with its position, the action, and an optional ingredient, amount, tool, timer and temperature.
5. **What can I make:** a drink is on the menu when nothing it needs is out. The three brewers are shelf items in an Equipment category, so marking one out hides its drinks.
6. **Claiming:** a conditional write on the order that succeeds only while nobody has claimed it, so two baristas tapping Claim at once cannot both win.
7. **Live status:** the order queue and the guest's status page ask the API for changes every 2 seconds while open. No WebSockets or AppSync.
8. **Sign-in:** Cloudflare Access with an emailed code. The app gets its own hostname, proxied through Cloudflare to CloudFront, and a Cloudflare Access application for that hostname lets in only listed emails. CloudFront sends `/api/*` to API Gateway, so the browser's calls stay on the same address and Cloudflare adds its token header to each. A Lambda authorizer checks that token (the `Cf-Access-Jwt-Assertion` header) on every call: signature against the team's published keys at `https://<team-domain>/cdn-cgi/access/certs`, issuer, the app's audience tag and expiry ([api/src/auth/verifyAccess.ts](../../api/src/auth/verifyAccess.ts)).
9. **Roles:** barista and guest, by what people do; one person can hold both. A People list in DynamoDB maps each email in the token to its roles, and a barista edits it in the app. Each order carries a "for" name.
10. **Stock levels:** each supply has a rough level (just refilled, plenty, low, out) set by a barista. Low and out are flagged on the shelf, and out takes the supply's drinks off the menu. Machines are working or out.
11. **Ready email:** optional, sent through SES.
12. **Infrastructure as code:** AWS CDK v2 in TypeScript ([infra/](../../infra)), so the whole repo is one language.

## Options considered

| Option | Gains | Costs | Verdict |
| --- | --- | --- | --- |
| Serverless rebuild on AWS | Near $0; one TypeScript stack; structured steps; no Firebase | Most building: recipe designer, shelf screen, menu filter and sign-in are new code | Chosen |
| Run both projects on a home Raspberry Pi or PC | $0; projects run as published | Two stacks plus Firebase; home Wi-Fi only; steps stay free text | Rejected |
| Run both projects on Lightsail (2 GB) | Works from anywhere | About $12 a month; a server to run; two stacks plus Firebase | Rejected |
| Run both projects on EC2 t4g.small | Free trial for a while | About $17.50 a month after the trial | Rejected |
| Run both projects side by side, unlinked | No code changes | Every drink entered twice; stock tracked twice | Rejected |

Sign-in options considered: a Cognito account per person (new logins to run), pairing each device (new code to write), and Cloudflare Access. Cloudflare Access is chosen because it is already in use for other apps and its free plan covers up to 50 people.

## What gets reused

- **From Personal Coffeshop (MIT), as ideas only:** the menu, drink detail and choices form, the guest's order list and the barista order grid. No code was copied. Its types were the starting shapes, with `claimedBy` and a "for" name added to `Order`.
- **Cut from the fork:** Firebase sign-in and Firestore, Resend email, the leaderboard, guestbook, loyalty stamp card, VIP badge, analytics, customer insights and the rating email.
- **From Bar Assistant (MIT), as design only:** the drink fields (name, instructions, ingredients with amount, units and note, glass, method), the shelf (extended here from in-or-out to rough levels), and the per-ingredient "in stock" flag on a drink. None of its code runs.

Keep both projects' notices ([THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)).

## Consequences

- The recipe designer and the shelf screen are new work.
- The fork's server-rendered menu pages become browser-side calls, so the site can be served as static files.
- Status changes show within about 2 seconds instead of instantly, which meets the requirements.
- Cloudflare Access guards the app's hostname. The CloudFront and API Gateway default addresses can still be reached without Cloudflare, so the API checks the Access token itself and the static pages hold no data.
- Backups use DynamoDB point-in-time recovery.

## Improvement path

1. **First release:** requirements R1 to R14 and R16.
2. **Next:** the "what to buy" list (R6) and one-tap "the usual" (R15).
3. **If needed:** API Gateway WebSockets if polling feels slow.

## Hosting and cost

All in us-east-1. Estimated cost at household volume is well under $1 a month.

| Piece | Used for | Estimated monthly cost |
| --- | --- | --- |
| S3 and CloudFront | Static site and drink photos | Cents |
| API Gateway HTTP API and Lambda | Every read and write | Cents |
| DynamoDB, on-demand | People, drinks, steps, shelf, orders | Cents |
| SES | Optional ready email | Cents, or nothing if unused |
| Cloudflare DNS and Access | Hostname and sign-in | $0 on the free Zero Trust plan (up to 50 people) |

The estimate assumes about 20 orders a day and an hour a day of open queue or status screens, roughly 50,000 API calls a month, priced from AWS's per-request rates.
