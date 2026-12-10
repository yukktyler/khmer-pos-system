# YUKK POS — ABA PayWay + Direct KHQR Setup (Khmer)

## Current integration status
- Payment ledger migration: `supabase/migrations/20261210_v5_payment_integration_foundation.sql` (run by the owner).
- Payment lifecycle migration: `supabase/migrations/20261210_v5_payment_lifecycle.sql` (adds atomic pending-sale creation, stock hold/release, verified paid transition). Run this second migration after the foundation migration.
- ABA PayWay: not active until ABA issues a Sandbox Merchant ID and API Key.
- Direct KHQR: not active until ABA confirms the receiving Bakong/KHQR account ID and NBC issues a Bakong Open API token.
- The POS must never trust a QR screenshot or a browser-side "Paid" action.

## Important distinction
An ABA bank account is not, by itself, enough information to generate a merchant-specific Direct KHQR. The official NBC KHQR SDK requires a valid Bakong Account ID and merchant/account details. Ask ABA to enable/register a KHQR merchant receiving account for the business and provide the exact Bakong Account ID and acquiring-bank details. If ABA confirms an individual Bakong account is suitable, NBC's Individual KHQR flow may be used instead of Merchant KHQR.

## Step A — ABA PayWay
1. Register for a PayWay Sandbox account at https://developer.payway.com.kh/overview.
2. Receive the Sandbox Merchant ID and API Key by email.
3. Ask ABA Merchant Acquisition for a production merchant account and production credentials when ready: paywaysales@ababank.com.
4. Keep credentials in Supabase Edge Function Secrets only. Never put them in app.js, cloud-config.js, HTML, or GitHub.
5. PayWay QR uses the QR API endpoint documented at https://developer.payway.com.kh/aba-qr-api/qr-api. Use `payment_option=abapay_khqr` for ABA KHQR. Verify both callback and PayWay Check Transaction API before marking a transaction paid.

## Step B — Direct Bakong KHQR
1. Contact ABA and request a merchant KHQR receiving account for YUKK POS, linked to the ABA business account.
2. Ask ABA for the exact Bakong Account ID (and Merchant ID / acquiring-bank values if Merchant KHQR is enabled). Do not guess these values from the bank account number.
3. Register YUKK POS as an integrator in the Bakong Open API portal: https://api-bakong.nbc.gov.kh/ . Use the business/organization name and an email that can receive NBC verification.
4. Complete NBC email verification and store the issued API token as a Supabase Edge Function Secret.
5. Generate amount-specific KHQR with the official NBC `bakong-khqr` SDK, then compute/store its MD5.
6. Poll `POST /v1/check_transaction_by_md5` with the bearer token. Match the successful transaction to the expected amount, currency, and receiving Bakong Account ID before marking it paid. Expire QR intents after no more than 10 minutes.

Official docs:
- Bakong Open API: https://api-bakong.nbc.gov.kh/document
- NBC KHQR SDK: https://bakong.nbc.gov.kh/download/KHQR/integration/KHQR%20SDK%20Document.pdf
- NBC QR Payment Integration: https://bakong.nbc.gov.kh/download/KHQR/integration/QR%20Payment%20Integration.pdf

## Step C — Supabase
After both SQL migrations are run, deploy server-side Edge Functions for:
- creating a provider-backed payment intent and QR (the SQL RPC now creates the pending sale and holds stock atomically);
- checking ABA PayWay status;
- checking Bakong MD5 status;
- applying an idempotent paid transition and linking the resulting sale;
- expiring unpaid intents and releasing held stock through the service-role-only SQL function.

Required secrets will be set in Supabase Dashboard > Edge Functions > Secrets (exact names will be supplied with the functions). Never send API tokens, Merchant API keys, service-role keys, or passwords in ChatGPT.

## Current safety boundary
This commit only creates the protected payment ledger and setup instructions. It does not change the existing checkout RPC, create live payment QR codes, or mark sales as paid. That avoids accepting an unverified transfer while merchant credentials and the correct receiving account are still pending.


## Payment lifecycle migration (v5.4.1)
Run `supabase/migrations/20261210_v5_payment_lifecycle.sql` in Supabase SQL Editor after the foundation migration. It adds `pos_create_payment_intent` (authenticated, branch/permission checked, prices read from the database, KHR conversion uses the saved `usd_khr_rate`), plus service-role-only `payment_finalize_verified` and `payment_expire_and_release` functions. The intent flow creates a pending sale and holds stock for up to 10 minutes; verified payment finalizes it, while expiry voids the pending sale and restores stock. These functions are database groundwork only: no QR is issued and no provider is called until the Edge Functions and merchant credentials are configured.
