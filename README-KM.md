# KHMER POS SYSTEM V3.1 — Cloud Edition

## អ្វីដែលមានក្នុង ZIP
- Login ដោយ Supabase Auth (email/password)
- Dashboard, POS, Products, Inventory, Branches, Sales History, Reports និង Settings
- ទាញយក Products / Inventory / Sales ពី Supabase
- Checkout តាម `pos_checkout` (server-side transaction និងការគ្រប់គ្រងស្តុក)
- Product save និង stock adjustment តាម Admin-only RPC

## សំខាន់ — មុនដាក់ប្រើ
នេះជាកំណែ Cloud starter ដែលភ្ជាប់ទៅ schema V3.1 ដែលមានស្រាប់។ វាមិនទាន់ជាប្រព័ន្ធ ERP ពេញលេញ ឬ payment gateway production ទេ។ KHQR/Bakong និង ABA PayWay នៅតែជា pending/manual; មិនមានការផ្ទៀងផ្ទាត់ការទូទាត់ពិតប្រាកដទេ។

## ជំហានដំឡើង
1. Backup GitHub repository បច្ចុប្បន្នជាមុន។
2. ដាក់ឯកសារ `index.html`, `styles.css`, `app.js`, `cloud-config.js`, `cloud-client.js` នៅ root របស់ GitHub repository។
3. បង្កើត folder `supabase` ហើយដាក់ `upgrade-v3.1.1.sql` នៅក្នុងនោះ។
4. ក្នុង Supabase SQL Editor របស់ project KHMER-POS-V3 ដែលមានស្រាប់ សូម run តែ `supabase/upgrade-v3.1.1.sql` ម្តងប៉ុណ្ណោះ។ កុំ run schema ដើមឡើងវិញ។
5. Deploy GitHub Pages ឬ hosting ដែលអ្នកកំពុងប្រើ ហើយបើកគេហទំព័រ។
6. ចូលដោយ email/password របស់ Admin User ដែលបានបង្កើតក្នុង Supabase Authentication។

## Supabase configuration
`cloud-config.js` មាន Project URL និង Publishable Key ដែលអ្នកបានផ្តល់។ Publishable key អាចនៅក្នុង browser បាន ប្រសិនបើ RLS ត្រូវបានកំណត់ត្រឹមត្រូវ។ កុំដាក់ `service_role` ឬ secret key នៅ frontend។

## លក្ខខណ្ឌ database
កំណែនេះរំពឹងថា project មាន schema V3.1 រួចហើយ៖ `profiles`, `branches`, `user_branches`, `products`, `branch_inventory`, `sales`, `sale_items`, `stock_movements`, `activity_logs`, `pos_checkout`, និង RLS policies។ Admin profile ត្រូវមាន `role='owner'` ឬ `admin` និង `is_active=true`។

## ដែនកំណត់ដែលត្រូវដឹង
- User management, expenses, refunds, suppliers, tax, full audit/reporting និង payment gateway មិនទាន់មាន។
- ការកែផលិតផល/ស្តុកត្រូវការ role owner/admin។
- មិនមានការ delete product ពី UI ដើម្បីរក្សាប្រវត្តិលក់។
- សូមសាកល្បងលើទិន្នន័យតេស្តមុនប្រើក្នុងហាងពិត។
