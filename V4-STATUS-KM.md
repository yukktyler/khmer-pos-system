# YUKK POS V4.0 — Build & Verification Status

## Source checks completed locally
- `node --check app.js` — passed.
- `node --check cloud-client.js` — passed.
- `node --check cloud-config.js` — passed.
- `node --check sw.js` — passed.
- TypeScript transpile syntax check passed for all three Edge Functions.
- `tests/static-checks.mjs` — passed.
- HTML parser found 60 static IDs and no duplicates.
- PNG app icons generated for iPhone / PWA (180, 192, 512 px).
- HTML parsed; no duplicate static element IDs detected.
- Frontend does not query `profiles.email`.
- Supabase URL and browser publishable/anon key remain unchanged from supplied V3.4.
- No destructive SQL (`DROP TABLE`, `TRUNCATE`) added.
- Added SQL migration for stock transfer/take, activity log RPCs and product image Storage.
- Added read-only RLS audit query.

## Not verified against live Supabase
- SQL migration execution/compatibility with exact production constraints and data.
- Edge Function deployment and runtime (`create-user`, `username-login`, `manage-user`).
- Actual Owner/Admin/Staff login and permission tests.
- RLS enforcement and branch isolation at database level.
- Stock Transfer/Stock Take RPC behavior under concurrent transactions.
- Product image upload and Storage policy behavior.
- POS checkout, receipt, all payment methods and real gateway verification.
- iPhone Safari PWA installation/camera access.
- GitHub commit and GitHub Pages deployment.

## Important prerequisites
- Run `supabase/migrations/20261209_v4_inventory_storage.sql` after backup.
- Confirm `branch_inventory` has a unique constraint on `(branch_id, product_id)`.
- Deploy all three Edge Functions and configure server-side secrets.
- Confirm RLS policies with `supabase/RLS-AUDIT.sql` and test using separate roles.
- Payment gateway integration remains blocked until official API docs and merchant credentials are provided.

This package is a source upgrade with static checks, not a production-certified deployment.
