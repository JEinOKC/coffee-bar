# Requirements

A web app on the household's own AWS account turns the kitchen into a small coffee bar: anyone orders from a menu of drinks the house can actually make, and either barista makes it from written steps.

## Roles

Roles describe what people do, not who they are. One person can hold both, so a barista can order from the other barista.

| Role | Does |
| --- | --- |
| Barista | Designs drinks and writes their build steps, keeps the shelf current, and claims and makes orders |
| Guest | Browses the menu, orders, and sees when the drink is ready |

Success means the less experienced barista can build a new drink correctly on the first try from the written steps alone.

## Equipment

The house has three brewers, and a recipe can require any of them:

- Espresso machine
- Pour-over pot
- Drip coffee maker

A drink whose machine is out drops off the menu, the same way a missing ingredient does.

## Functional requirements

The first release covers the full loop from recipe to ready drink; "Should" items can follow.

| ID | Area | Requirement | Priority |
| --- | --- | --- | --- |
| R1 | Recipes | A barista creates a drink with a name, photo, description, ingredients with amounts and units, required tools, and a cup or glass | Must |
| R2 | Recipes | Each drink has ordered build steps; each step has one action, and may name an ingredient, an amount, a tool and a time or temperature | Must |
| R3 | Recipes | A barista can copy a drink to make a variation | Should |
| R4 | Inventory | A barista sets each supply to a rough level (just refilled, plenty, low or out) and each machine to working or out | Must |
| R5 | Inventory | The app lists which drinks can be made with nothing out | Must |
| R6 | Inventory | The app lists what to buy to unlock more drinks | Should |
| R7 | Menu | The menu shows only drinks that can be made now, grouped by category (hot, iced, espresso, brewed, no coffee) | Must |
| R8 | Menu | Each drink offers set choices, such as milk, syrup and size, drawn from what is in stock | Should |
| R9 | Ordering | Any guest places an order for one or more drinks, with choices, a free-text note and the name of who it is for | Must |
| R10 | Fulfillment | Every barista sees new orders appear live without refreshing | Must |
| R11 | Fulfillment | Any barista claims an order; the claim shows who is making it so no other barista starts it too | Must |
| R12 | Fulfillment | The make view shows the order's choices and the drink's steps one at a time, with large text, in order | Must |
| R13 | Fulfillment | The barista who claimed it marks the order ready, then picked up | Must |
| R14 | Notification | The person who ordered sees the order move through ordered, claimed, ready, on their phone | Must |
| R15 | History | Past orders are kept per person, so "the usual" can be reordered in one tap | Should |
| R16 | Inventory | Low and out supplies are flagged on the shelf, so a barista can see what to restock at a glance | Must |

## Non-functional requirements

- **Hosting:** a static site on S3 and CloudFront, an HTTP API on Lambda, and DynamoDB, all in us-east-1, with no servers, reached at the owner's own hostname behind Cloudflare; under about $1 a month at household use.
- **Access:** Cloudflare Access with an emailed one-time code. The app has its own Cloudflare Access application whose policy lets in only the household's emails. Roles come from a People list in the app. No public sign-up.
- **Phone first:** ordering and the make view are built for a phone held in one hand; the order list also fits a tablet on the counter.
- **Live updates:** a new order or a status change shows on other devices within about 2 seconds, by checking for changes while a screen is open.
- **Install:** the ordering side can be added to a phone's home screen as an app.
- **Data:** recipes, the shelf and order history live in DynamoDB, protected by point-in-time recovery.
- **Secrets:** no keys in the browser; the API checks the Cloudflare Access token and each person's role, and AWS access stays in the Lambda functions' roles.

## Out of scope

- Prices, payments, tips and receipts
- People outside the household
- Talking to the machines themselves (Bluetooth or smart-plug control)
- Exact quantities, such as grams of beans on hand; rough levels cover the need
- Nutrition and caffeine tracking
- Loyalty stamps, ratings, leaderboards and analytics
