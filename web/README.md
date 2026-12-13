# web

The phone-first front end, served as static files from S3 through CloudFront.

Plan (docs/decisions/0001-serverless-aws.md):

- Start from a fork of the screens in [Personal Coffeshop](https://github.com/RohiRIK/Personal-coffeshop) (MIT): menu, drink detail and choices, cart, the guest's order list, and the barista order grid with its new-order sound.
- Build with Next.js static export (`output: 'export'`) so `out/` can be copied to the site bucket.
- Remove Firebase. Every page calls `/api/*` on the same address from the browser; Cloudflare adds the sign-in token header.
- Add the screens the fork lacks: make view (one step at a time), drink designer, shelf, People list. See docs/screens.md.
- Keep Personal Coffeshop's MIT notice with any copied file (THIRD_PARTY_NOTICES.md).

Nothing is here yet.
