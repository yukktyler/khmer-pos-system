YUKK POS V3.2 — Installation & GitHub Pages Guide
=================================================

Files included in YUKK-POS-V3.2:
- index.html        : Main web app layout (Khmer / English, iPhone / Tablet / Desktop)
- styles.css        : Blue / White / Orange theme + responsive & print styles
- app.js            : POS checkout, barcode scanning, inventory, reports, roles & branch logic
- cloud-config.js   : Supabase project settings (URL, anon key, bucket name, Edge Function name)
- cloud-client.js   : Supabase client initialization with persistent auth session
- logo.png          : YUKK POS brand logo (1:1)
- README.txt        : This installation guide

Setup Steps:
1. Open cloud-config.js and set your existing Supabase `supabaseUrl` and `supabaseAnonKey`.
   (Never put the Supabase service_role key in frontend files.)
2. Upload all files inside the YUKK-POS-V3.2 folder to your GitHub Pages repository root.
3. Hard-refresh your browser (Ctrl+Shift+R or Cmd+Shift+R) and sign in with your Owner, Admin, or Staff account.

Pending / Future Integrations:
- KHQR / Bakong and ABA PayWay require live merchant credentials and API integration before enabling.
- Camera barcode scanning on iPhone Safari works best over HTTPS with camera permission allowed.
- Product image uploads use the configured Supabase Storage bucket if available.
