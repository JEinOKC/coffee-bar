# API

Every call goes to `/api/*` on the app's own hostname. Cloudflare Access adds the `Cf-Access-Jwt-Assertion` header; a Lambda authorizer verifies it, and the API looks up the caller's roles in the People list. A caller not in the list gets 403. The source of truth is [api/src/routes.ts](../api/src/routes.ts); keep this table in step.

| Method | Path | Who | Req. | What it does |
| --- | --- | --- | --- | --- |
| GET | `/api/me` | Anyone in the People list |  | Who is signed in and their roles |
| GET | `/api/menu` | Guest | R7, R8 | Drinks that can be made now, grouped by category, with in-stock choices |
| GET | `/api/drinks/{drinkId}` | Anyone in the People list | R7 | One drink; steps included only for baristas |
| GET | `/api/drinks` | Barista | R1 | Every drink, makeable or not, with why not |
| POST | `/api/drinks` | Barista | R1, R2 | Create a drink with ingredients, tools, glass and steps |
| PUT | `/api/drinks/{drinkId}` | Barista | R1, R2 | Replace a drink and its ingredients, steps and choices |
| POST | `/api/drinks/{drinkId}/copy` | Barista | R3 | Copy a drink to start a variation |
| DELETE | `/api/drinks/{drinkId}` | Barista |  | Delete a drink |
| POST | `/api/photos` | Barista | R1 | Get a short-lived upload URL for a drink photo |
| GET | `/api/shelf` | Barista | R4, R16 | Supplies and machines with levels; low and out flagged |
| POST | `/api/shelf` | Barista | R4 | Add a supply or machine |
| PATCH | `/api/shelf/{itemId}` | Barista | R4 | Set a level or machine state, or rename |
| DELETE | `/api/shelf/{itemId}` | Barista |  | Remove a shelf item no drink uses |
| GET | `/api/shopping-list` | Barista | R6 | What to buy to unlock more drinks (later release) |
| POST | `/api/orders` | Guest | R9 | Place an order: drinks, choices, note, and who it is for |
| GET | `/api/orders/mine` | Guest | R14, R15 | My recent orders and their status |
| GET | `/api/orders/{orderId}` | Who placed it, or a barista | R14 | One order and its status |
| POST | `/api/orders/{orderId}/cancel` | Who placed it, or a barista |  | Cancel an order nobody has claimed yet |
| POST | `/api/orders/{orderId}/reorder` | Guest | R15 | Order the same again (later release) |
| GET | `/api/queue` | Barista | R10 | Open orders, oldest first; polled every 2 s with ETag |
| POST | `/api/orders/{orderId}/claim` | Barista | R11 | Claim an order; only the first claim wins |
| POST | `/api/orders/{orderId}/step` | The barista who claimed it | R12 | Record which step of which drink the barista is on |
| POST | `/api/orders/{orderId}/ready` | The barista who claimed it | R13 | Mark ready; sends the optional ready email |
| POST | `/api/orders/{orderId}/picked-up` | The barista who claimed it | R13 | Mark picked up; leaves the queue |
| GET | `/api/people` | Barista |  | The People list |
| PUT | `/api/people/{email}` | Barista |  | Add a person or change their name and roles |
| DELETE | `/api/people/{email}` | Barista |  | Remove a person (never the last barista) |

27 routes.

## Rules the handlers enforce

- **Claim:** succeeds only for the first barista while the order is `ordered`; the loser gets 409 with who claimed it.
- **Steps, ready and picked up:** only the barista who claimed the order (another barista gets 403 naming who has it); the order moves `claimed` to `ready` to `picked_up`. While it is `claimed`, `POST .../step` with `{ item, step }` records progress; `step` equal to the drink's step count means that drink is done.
- **Seeing an order:** the person who placed it and any barista. Anyone else gets 404, the same as for an order that doesn't exist. A barista also gets each drink's ingredients and steps for the make view (R12). Responses never include email addresses.
- **Wrong state:** an action that doesn't fit the order's status answers 409 with the status, or with who claimed it.
- **Cancel:** the person who placed it, or any barista, while nobody has claimed it.
- **Orders:** every drink in a new order must be makeable now and every choice in stock, or the API answers 409 naming what is out. A choice left unpicked gets the drink's default when that is in stock, or the first in-stock option. Up to 10 drinks; `forName` (default: the caller's name) up to 60 characters, `note` up to 280.
- **Roles:** a caller not in the People list gets 403 on every route; a route that needs a role the caller doesn't hold gets 403. While the People list is empty, the `first-barista` email is let in as barista and guest.
- **Not built yet:** routes without a handler answer 501.
- **People:** the last barista cannot be removed or lose the barista role.
- **Polling:** `GET /api/queue` and `GET /api/orders/{orderId}` return an `ETag`; send `If-None-Match` and get 304 when nothing changed.
- **Photos:** `POST /api/photos` returns a presigned S3 PUT URL valid for 5 minutes, for one image up to 5 MB.
