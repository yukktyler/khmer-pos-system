# YUKK POS V4.0 — Full Upgrade Source Package

កញ្ចប់នេះកែពី Source Code V3.4 ដែលអ្នកបានផ្ញើ។ វារក្សា Supabase Project ដើម និងមិនមាន SQL `DROP TABLE`, `TRUNCATE` ឬការលុបទិន្នន័យចាស់ឡើយ។

## មុខងារក្នុង Frontend V4

### 1. Login និង User Management
- Owner ចូលដោយ Email + Password តាម Supabase Auth។
- Admin/Staff ចូលដោយ Username + Password តាម `username-login` Edge Function។
- Staff រក្សា database role `cashier` ដើម្បីឆបគ្នានឹង CHECK constraint ចាស់។
- Staff List ប្រើ `profiles.username` មិន query `profiles.email`។
- `create-user` សម្រាប់បង្កើត Admin/Staff; `manage-user` សម្រាប់ Edit, Activate/Deactivate, Reset Password និង Delete។
- User Branch Access ត្រូវបានកំណត់តាម `user_branches`។
- Edge Function ពិនិត្យ Owner/Admin និងកម្រិត Branch មុនកែ User។

### 2. Branch Management
- Owner អាច Create/Edit/Activate/Deactivate Branch។
- Branch selector បង្ហាញតែ Active Branch ដែល User មានសិទ្ធិ។
- Admin/Staff ត្រូវបាន filter តាម Branch assignment។
- Sales និង Inventory ត្រូវបាន filter តាម Branch បច្ចុប្បន្ន។

### 3. Product Management
- Add/Edit Product តាម `admin_upsert_product` RPC; Delete ប្រើ Deactivate ដើម្បីរក្សា Sale History។
- Product Image Upload ទៅ Supabase Storage bucket `product-images`។
- Image ត្រូវបាន crop កណ្តាលជា 1:1 និងបម្លែងជា JPEG 800×800 មុន Upload។
- Category ត្រូវបានរក្សាក្នុង `products.category`; Category Manager អាច Rename ឬ Move Product ទៅ General។
- Barcode/SKU Scanner ដោយ USB/Bluetooth និង Camera នៅតែរក្សា។
- Barcode Label Print ប្រើ CODE128 និងបើក Print dialog។
- Product CSV Import/Export។ CSV អាចបើក/រក្សាទុកដោយ Excel; XLSX native import/export មិនទាន់មាន។

### 4. Inventory Management
- Stock In / Stock Out / Manual Adjustment ប្រើ `admin_adjust_stock` RPC ដើម។
- Stock Transfer ប្រើ `yukk_stock_transfer` RPC ថ្មី; ត្រួតពិនិត្យសិទ្ធិ Source និង Destination Branch, stock គ្រប់គ្រាន់ និងកត់ត្រាចលនាទាំងពីរខាង។
- Stock Take ប្រើ `yukk_stock_take` RPC ថ្មី; កែស្តុកទៅតាមចំនួនរាប់ពិត និងកត់ Delta។
- Inventory History, Search, Export CSV និង Inventory Value (Quantity × Cost Price)។
- Stock Transfer/Take/Adjustment ត្រូវបានកំណត់ Owner/Admin; Staff អាចមើលស្តុកតាម Branch ដែលបាន Assign។

### 5. POS / Checkout
- Cart Quantity Edit, Remove Item, Hold/Resume Order (local device/localStorage)។
- Barcode scan និង multi-item checkout តាម `pos_checkout` RPC។
- Receipt Print / Browser Save as PDF។
- Receipt បង្ហាញ Payment Status ពិតពី RPC; កុំចាត់ទុក Pending ជា Paid។
- Hold Orders មិន Sync រវាងឧបករណ៍ទេ។

### 6. Payment
- KHQR/Bakong និង ABA PayWay មិនទាន់ភ្ជាប់ Gateway ពិត។
- Payment Method ដែលមិនបាន Verify ត្រូវនៅ Pending។
- ត្រូវការឯកសារ API, Merchant ID/credentials និង callback/webhook configuration ពីអ្នកផ្ដល់សេវា។
- កុំដាក់ Service Role Key ឬ Payment Secret នៅ Frontend។

### 7. Dashboard / Reports
- Branch-scoped Dashboard, Daily Sales, Date Filter, Best Sellers, Payment Breakdown និង Gross Profit។
- Export CSV សម្រាប់ Products, Inventory, Sales និង Reports។
- Report Print អាច Save as PDF តាម Browser Print dialog; មិនមែន PDF file generator ដាច់ដោយឡែកទេ។

### 8. Security / Activity Log
- បន្ថែម `yukk_log_activity` និង `yukk_get_activity_logs` RPC សម្រាប់ Log Login/Logout, Checkout, Product, Branch, User និង Inventory actions ដែលបានភ្ជាប់ក្នុង Frontend។
- Activity Log visibility: Owner មើលទាំងអស់; Admin មើល Log ខ្លួនឯង និង Staff ក្នុង Branch រួម; Staff មើល Log ខ្លួនឯង។
- បន្ថែម `RLS-AUDIT.sql` ជា Read-only Audit សម្រាប់មើល RLS និង Policy ដែលមានស្រាប់។
- Frontend filtering មិនជំនួស RLS ទេ។ ត្រូវពិនិត្យ Policy លើ Supabase មុន Production។

### 9. Logo / PWA
- YUKK POS logo SVG, manifest, app icon, Service Worker និង Online/Offline indicator។
- Responsive layout បន្តពី V3.4។ iPhone Safari អាចប្រើ Share → Add to Home Screen នៅពេល Deploy ជា HTTPS។

## Deploy ដែលត្រូវធ្វើ

### A. Backup មុន
1. Export/Backup Supabase Database មុន Run SQL។
2. រក្សា ZIP V3.4 ដើម និងកុំលុប Project ចាស់។

### B. Run SQL Migration
បើក Supabase Dashboard → SQL Editor ហើយ Run ឯកសារ:

`supabase/migrations/20261209_v4_inventory_storage.sql`

Migration នេះបន្ថែម RPC សម្រាប់ Stock Transfer/Stock Take, Activity Log RPC និង Storage bucket/policies។ វាសន្មត់ថា `branch_inventory` មាន UNIQUE/PRIMARY KEY លើ `(branch_id, product_id)` សម្រាប់ `ON CONFLICT`។ បើមិនមាន ត្រូវពិនិត្យ Schema មុនបន្ថែម Unique Index ហើយដោះស្រាយ duplicate rows ជាមុន។

### C. Deploy Edge Functions

```bash
supabase functions deploy create-user
supabase functions deploy username-login
supabase functions deploy manage-user
```

Source files សម្រាប់ CLI ត្រូវបានដាក់នៅ `supabase/functions/<function-name>/index.ts`; folder ដើមនៅ Root ក៏ត្រូវបានរក្សាទុកដែរ។

Edge Function Secrets ត្រូវមាននៅ Supabase Server Environment:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

កុំបញ្ចូល Service Role Key ក្នុង `cloud-config.js`, HTML, JavaScript ឬ GitHub។

### D. Deploy GitHub Pages
1. Upload/Commit ឯកសារក្នុង ZIP ទៅ Repository `yukktyler/khmer-pos-system`។
2. រក្សា `cloud-config.js` Project URL និង Publishable/Anon Key ដើម។
3. ពិនិត្យ GitHub Actions / Pages Deployment រួចបើក Live Site សាកល្បង។

## មុខងារដែលមិនអាចបញ្ជាក់បានដោយ Static Source Check

- Live Supabase Auth, RLS, RPC និង Branch isolation ត្រូវសាកល្បងលើ Project ពិត។
- KHQR/Bakong និង ABA PayWay ត្រូវការឯកសារ API និង Credential ពី Merchant/Provider។
- Native XLSX import/export មិនទាន់មាន; ប្រើ CSV ដែល Excel អាចបើកបាន។
- Stock Transfer/Take ត្រូវ Run SQL Migration មុនប្រើ។
- Product Image Upload ត្រូវ Run Storage bucket/policy SQL មុនប្រើ។
- Offline POS និង background sale sync មិនទាន់មាន។
- End-to-end testing ត្រូវការ Test Accounts (Owner/Admin/Staff) និង test environment។

## Database Safety
- កញ្ចប់នេះមិនមាន SQL លុប Tables ឬទិន្នន័យ V3 ទេ។
- មិនបាន Push GitHub ឬ Deploy GitHub Pages ដោយស្វ័យប្រវត្តិ។
- មិនបាន Run SQL Migration លើ Supabase របស់អ្នកទេ។
- កុំបញ្ជូន Password, Service Role Key, Database Password ឬ Payment Secret មកក្នុង Chat។
