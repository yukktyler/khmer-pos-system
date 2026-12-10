# ABA PayWay Sandbox — YUKK POS v5.5.4

## Files and order
1. Run the payment ledger migration: `20261210_v5_payment_integration_foundation.sql`.
2. Run the payment lifecycle migration: `20261210_v5_payment_lifecycle.sql`.
3. Ensure `20261210_v5_admin_exchange_rate_isolation.sql` has already been run (it creates the per-Admin rate table used by this payment function).
4. Run `20261210_v5_z_aba_payway_qr_tenant_safe.sql`.
5. Deploy Edge Functions:
   - `aba-payway-create-qr`
   - `aba-payway-check`
   - `aba-payway-callback` (deploy with JWT verification disabled because ABA posts without a Supabase user session).

## Deploy commands
Run from the repository root after linking your Supabase project:

```bash
supabase functions deploy aba-payway-create-qr
supabase functions deploy aba-payway-check
supabase functions deploy aba-payway-callback --no-verify-jwt
```

## Supabase Edge Function secrets
Set these in Supabase Dashboard → Edge Functions → Secrets (or with Supabase CLI):
- `PAYWAY_ENV=sandbox`
- `PAYWAY_MERCHANT_ID` = your Sandbox Merchant ID
- `PAYWAY_API_KEY` = your newly generated Sandbox API/Public Key
- `PAYWAY_CALLBACK_TOKEN` = a random secret used to protect the public callback URL (generate with `openssl rand -hex 32`).
- Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to deployed Edge Functions.

Do not commit API keys, service-role keys, or RSA private keys to GitHub or browser files. The RSA public key is not used by this QR generation + check-transaction flow.

## Sandbox flow
- The authenticated POS calls `aba-payway-create-qr`.
- Server-side SQL creates a pending sale and temporarily holds stock.
- The Edge Function signs the ABA QR API request with HMAC-SHA512 and requests an `abapay_khqr` QR.
- The UI displays ABA's QR image and polls `aba-payway-check`.
- Both polling and callback independently query PayWay Check Transaction API. Only a verified APPROVED transaction with matching amount and currency is finalized.
- Unpaid intents expire after 10 minutes and stock is released.

## Important
- The API key previously pasted into ChatGPT should be rotated before use. Never paste the replacement key into chat.
- Sandbox only; the Edge Function intentionally rejects production mode.
- ABA PayWay may require your deployed callback domain/IP to be whitelisted. If PayWay reports a wrong-domain error, request sandbox whitelist access from ABA.
- Run the payment foundation and lifecycle migrations first, confirm the Admin exchange-rate migration is applied, then run the `v5_z_aba_payway_qr_tenant_safe.sql` migration.
- Test using Sandbox payment instruments only. No live charges are possible through this configuration.

Official documentation:
- QR API: https://developer.payway.com.kh/aba-qr-api/qr-api
- QR integration and callback: https://developer.payway.com.kh/aba-qr-api/overview
- Check transaction: https://developer.payway.com.kh/ecommerce-checkout/check-transaction
