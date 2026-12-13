# Data model: one DynamoDB table

One on-demand table with point-in-time recovery, keys `PK` and `SK`, and two global secondary indexes, `GSI1` (`GSI1PK`, `GSI1SK`) and `GSI2` (`GSI2PK`, `GSI2SK`). Key builders live in [api/src/keys.ts](../api/src/keys.ts); keep the two in step.

Household volume is tiny (tens of drinks, a few dozen shelf items, about 20 orders a day), so the design favours one Query per screen over clever indexing.

## Items

| Entity | PK | SK | GSI1PK / GSI1SK | GSI2PK / GSI2SK | Main attributes |
| --- | --- | --- | --- | --- | --- |
| Person | `PERSON#<email>` | `PROFILE` | `PEOPLE` / `<display name>` | | `email`, `name`, `roles` (set of `barista`, `guest`), `updatedAt` |
| Drink | `DRINK#<drinkId>` | `META` | `DRINKS` / `<category>#<name>` | | `name`, `description`, `category` (hot, iced, espresso, brewed, no coffee), `glass`, `photoKey`, `tools` (shelf item IDs of the machines and tools picked), `needs` (list of shelf item IDs the drink can't be made without, worked out on save), `updatedAt` |
| Drink ingredient | `DRINK#<drinkId>` | `ING#<nnn>` | | | `itemId`, `amount`, `units`, `note`, `optional` |
| Drink step | `DRINK#<drinkId>` | `STEP#<nnn>` | | | `action` (text), optional `itemId`, `amount`, `units`, `toolId`, `timerSeconds`, `temperature` |
| Drink choice group | `DRINK#<drinkId>` | `CHOICE#<group>` | | | `group` (milk, syrup, size), `options` (list of `{ label, itemId? }`), `default` |
| Shelf item | `SHELF` | `ITEM#<itemId>` | | | `name`, `kind` (`supply` or `machine`), `group` (Coffee, Milk, Syrup, Equipment...), `level` (`just_refilled`, `plenty`, `low`, `out`) for supplies, `state` (`working`, `out`) for machines, `updatedAt`, `updatedBy` (the barista's display name, never an email) |
| Order | `ORDER#<orderId>` | `META` | `QUEUE` / `<createdAt>#<orderId>` while open | `ORDERS#<email>` / `<createdAt>` | `placedBy` (email), `placedByName`, `forName`, `note`, `emailWhenReady`, `items` (list of `{ drinkId, drinkName, choices, stepCount }`), `status`, `claimedBy`, `claimedByName`, `currentStep` (`{ item, step }`), `createdAt`, `claimedAt`, `readyAt`, `pickedUpAt`, `cancelledAt`, `version` |

`<nnn>` is a zero-padded position (001, 002...) so steps and ingredients sort in order. IDs are ULIDs, so they sort by time. Emails are stored lower-case.

## Access patterns

| Need | Operation |
| --- | --- |
| Who is calling, and their roles | GetItem `PERSON#<email>` / `PROFILE` |
| People list | Query GSI1 `PEOPLE` |
| Menu (R5, R7) | Query GSI1 `DRINKS` (drink META items with `needs`) plus Query `PK = SHELF`; a drink is makeable when none of its `needs` is `out`. Two Queries, filtered in Lambda. |
| Choices from stock (R8) | Same two Queries plus the drink's `CHOICE#` items; drop options whose `itemId` is out |
| One drink with ingredients, steps, choices | Query `PK = DRINK#<id>` (META, ING#, STEP#, CHOICE# in one call) |
| Save a drink (R1, R2) | TransactWriteItems: put META, put each ING#/STEP#/CHOICE#, delete rows no longer present (a drink stays well under the 100-item limit) |
| Copy a drink (R3) | Query the drink, write it back under a new ID |
| Shelf (R4, R16) | Query `PK = SHELF`; flag `low` and `out` in Lambda |
| Set a level | UpdateItem on the shelf item, with condition `attribute_exists(PK)` |
| Add or remove a shelf item | PutItem with `attribute_not_exists(PK)`; DeleteItem with `attribute_exists(PK)` (the API first checks that no drink uses it) |
| Delete a drink | Query its rows' SKs, then TransactWriteItems deleting each |
| Change the People list | PutItem the person (roles as a string set, `GSI1SK` = lower-case name); DeleteItem with `attribute_exists(PK)` |
| What to buy (R6) | Menu Queries; list out-or-low items that block the most drinks |
| Place an order (R9) | PutItem with `status = ordered` and the QUEUE and ORDERS keys |
| Order queue (R10) | Query GSI1 `QUEUE`, oldest first. Polled every 2 s; the API returns an ETag (hash of the open orders' `version`s) and answers 304 when nothing changed |
| Claim (R11) | UpdateItem with condition `status = ordered AND attribute_not_exists(claimedBy)`; a failed condition means someone else won |
| Step, ready, picked up (R12, R13) | UpdateItem with condition `claimedBy = <caller>` and the expected status; picked up (or cancelled) removes `GSI1PK`/`GSI1SK`, so the order leaves the queue index |
| My orders and status (R14) | Query GSI2 `ORDERS#<email>`, newest first; one order by GetItem |
| The usual (R15) | Query GSI2 `ORDERS#<email>`, newest first, first picked-up order |

Every write to an order bumps `version`, which drives the ETag for polling.

## Notes

- The first barista comes from the `first-barista` parameter: if the People list is empty, that email is let in as barista and guest so the list can be filled in from the app.
- Photos are not in the table: `photoKey` points to an object in the photo bucket, served under `/photos/`.
- Nothing in the table is public; every read goes through the API, which checks the Cloudflare Access token and the caller's role.
