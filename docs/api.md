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
| GET | `/api/shopping-list` | Barista | R6 | What to buy or fix to unlock more drinks |
| POST | `/api/orders` | Guest | R9 | Place an order: drinks, choices, note, and who it is for |
| GET | `/api/orders/mine` | Guest | R14, R15 | My recent orders and their status |
| GET | `/api/orders/{orderId}` | Who placed it, or a barista | R14 | One order and its status |
| POST | `/api/orders/{orderId}/cancel` | Who placed it, or a barista |  | Cancel an order nobody has claimed yet |
| POST | `/api/orders/{orderId}/reorder` | Guest | R15 | Order the same again |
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
- **Ready email:** an order can ask for it with `emailWhenReady: true`; it goes to the person who placed it when the order is marked ready, once. The answer to `ready` says `readyEmail: sent` or `failed`; the order is ready either way. When the install has no sending address, `/api/me` shows `features.readyEmail: false` and asking for the email is a 400.
- **Reorder:** only the person who placed the order (anyone else gets 404). The new order has the same drinks, choices, name and note, and is checked against the shelf like any new order. `emailWhenReady` can be sent to change that choice.
- **Drinks:** a drink needs a name (unique, up to 60 characters), a category and at least one step (up to 30 steps, 30 ingredients, 5 choice groups of up to 10 options). Every ingredient, tool, step item and choice item must be on the shelf; a 400 names all that aren't (`unknownItems`). `needs` is worked out on save: the tools, each step's tool, and every ingredient that isn't optional and isn't a choice option (choices are checked per option, R8).
- **Copy:** the copy gets a new id and the name "<name> copy" (then "copy 2" and so on), or the `name` sent.
- **Deleting a drink:** refused with 409 while an order that still needs making (ordered or claimed) has it. Past orders keep the drink's name.
- **Shelf:** a supply has a `level` (`just_refilled`, `plenty`, `low`, `out`; new ones default to `plenty`) and a machine a `state` (`working`, `out`; new ones default to `working`, group `Equipment`). Each item comes back with `flag` (`low` or `out`), `usedBy` (drinks that need it) and `hides` (drinks off the menu because it is out). `GET /api/shelf` lists `restock` (out first, then low), `machines` and `supplies`. Names are unique. A shelf item can be removed only when no drink uses it (409 names the drinks).
- **Shopping list:** each out or low item, out first, with the drinks it alone would bring back (`unlocks`), the drinks it blocks along with something else (`alsoBlocks`), and for a low item the drinks that would leave the menu if it ran out (`keepsOnMenu`).
- **People:** emails are stored lower-case; roles are `barista` and `guest`, at least one, and one person can hold both. The list always keeps a barista: removing the last one, or taking the role from them, is a 409. While the list is empty, the first barista's first change puts them on it first, so adding someone else doesn't lock them out. The People list is the one answer that includes email addresses, and only baristas see it.
- **Not built:** a route without a handler would answer 501; every route has one now.
- **Polling:** `GET /api/queue` and `GET /api/orders/{orderId}` return an `ETag`; send `If-None-Match` and get 304 when nothing changed.
- **Photos:** `POST /api/photos` with `{ contentType, size }` (JPEG, PNG or WebP, up to 5 MB) returns a presigned S3 PUT URL valid for 5 minutes, signed for that type and exact size, and the `photoKey` to save on the drink. Without a photo bucket set up it answers 503 and `/api/me` shows `features.photos: false`.
- **Removing:** `DELETE` routes answer 204 with no body.
