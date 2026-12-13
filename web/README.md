# web

The phone-first front end: Vite, React and TypeScript, built to static files in `web/dist/` and served from S3 through CloudFront. Every screen calls `/api/*` on the same address; Cloudflare Access signs people in before the page loads, so there is no login screen.

## Screens

Routes use the address hash (`#/menu`), because the CloudFront distribution serves `index.html` only at `/`.

| Route | Who | Screen |
| --- | --- | --- |
| `#/menu` | guest | Menu by category. Only drinks the house can make right now, and only in-stock choices. Ordering sheet with choices, "for" name, note and the opt-in ready email. |
| `#/orders`, `#/orders/:id` | guest | My orders, and one order's status (ordered, claimed, ready, picked up), cancel while unclaimed, order the same again. |
| `#/queue` | barista | Waiting, Making and Ready, refreshed every 2 seconds. Claim and make, continue, picked up. |
| `#/make/:id` | barista | What you need, then one step at a time with timers, then "Mark ready for" the guest. |
| `#/drinks`, `#/drinks/new`, `#/drinks/:id/edit` | barista | Every drink and why it's off the menu; copy; the drink designer (machines, ingredients, steps, choices, photo). |
| `#/shelf` | barista | What needs restocking, machines working or out, supply levels, add and remove items. |
| `#/people` | barista | The People list: add, rename, roles, remove. |
| `#/me` | anyone | Who you're signed in as and your roles. |

Someone who is both a barista and a guest gets both sets of tabs.

## Working on it

```sh
npm install          # from the repository root
npm run dev -w web   # API on :8787 with an in-memory store, screens on :5173
```

`npm run dev` runs the real API handlers (`api/src/app.ts`) on the API's in-memory test store, seeded with a placeholder household from `dev/seed.ts`. Nothing touches AWS or Cloudflare. In dev only, a bar at the bottom switches who you are (guest, barista, both, a second barista, someone not on the list).

```sh
npm test -w web        # screens against the real API handlers, in jsdom
npm run typecheck -w web
npm run build -w web   # writes web/dist/
```

The tests in `test/` render the whole app and send its `fetch` calls straight to the API handlers on the in-memory store with the API's test household (`api/test/fixtures.ts`).

## Where the design came from

The look follows the project's own mockups (docs/screens.md). The screens were written for this project; no code from Personal Coffeshop was copied, so it needs no notice here.
