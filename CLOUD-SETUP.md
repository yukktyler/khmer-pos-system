# KHMER POS V3.1 — Cloud foundation

## Important status
This ZIP is a cloud foundation/client layer, not a complete conversion of the V3.0 demo UI.
The V3.0 screens still use local demo storage until they are explicitly wired to these cloud APIs.
Do not use this as a production POS before security review and end-to-end testing.

## Configure
1. In Supabase, open SQL Editor and run `supabase/schema-v3.1.sql` only if you have not already run the schema.
2. Open `cloud-config.js`.
3. Replace `YOUR_PROJECT_ID` in the URL with your Supabase project ID.
4. Replace `YOUR_SUPABASE_PUBLISHABLE_KEY` with the Supabase publishable key.
5. Never put a service_role or secret key in browser code.
6. Load Supabase JS v2, then `cloud-config.js`, then `cloud-client.js` from your HTML.

Example script tags:
```html
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
<script src="./cloud-config.js"></script>
<script src="./cloud-client.js"></script>
```

## Existing Admin and Main Branch
Your project should already have an Auth user, a matching `profiles` row with role `owner`,
a `branches` row named `Main Branch`, and a matching `user_branches` membership.
Verify those rows in Supabase before testing sign-in.

## Payment warning
Non-cash methods remain `pending` in the checkout function. KHQR/Bakong and ABA PayWay
must not be marked paid until a real provider integration verifies the payment.

## Production checklist
- Add secure admin-only server-side RPCs for product and inventory writes.
- Review every RLS policy and test with owner/admin/cashier accounts.
- Add payment-provider verification, audit, backups, monitoring, and error handling.
- Wire every UI screen to the cloud client; local demo screens are not automatically cloud-synced.
