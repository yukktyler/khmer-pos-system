# YUKK POS SYSTEM V3.3 — Cloud Edition

កំណែនេះជាការកែលម្អលើគម្រោង YUKK POS V3.2 ដែលអ្នកបានផ្តល់។ វារក្សា Supabase Project, តារាង Database និងឈ្មោះ RPC Functions ដើម ដើម្បីជៀសវាងការបំបែកទិន្នន័យចាស់។

## ឯកសារក្នុងគម្រោង

- `index.html` — រចនាសម្ព័ន្ធ UI និង Dialogs
- `styles.css` — រចនាប័ទ្ម Desktop / Tablet / Mobile និង Print
- `app.js` — Login, Roles, Branches, POS, Barcode, Inventory, Sales និង Reports
- `cloud-config.js` — Supabase URL, Publishable/Anon Key និងឈ្មោះ Edge Function
- `cloud-client.js` — ការបង្កើត Supabase browser client

## ការកែលម្អសំខាន់ៗក្នុង V3.3

1. កែសម្រួល Branch Access៖ Admin/Staff ដែលគ្មាន Branch Assignment មិនត្រូវបានផ្តល់សិទ្ធិមើលគ្រប់សាខាដោយស្វ័យប្រវត្តិទៀតទេ។
2. កំហុសពេលទាញយក `user_branches` និងទិន្នន័យសំខាន់ៗ ត្រូវបានបង្ហាញជាកំហុស ជំនួសឱ្យការបន្តដោយសន្មតថាមានសិទ្ធិ។
3. បន្ថែមការត្រួតពិនិត្យ Role, Branch, តម្លៃទំនិញ និង Discount មុនពេលបញ្ជូនទៅ RPC។
4. កែលម្អ Cart ដើម្បីគ្រប់គ្រងទំនិញដែលមិនមានក្នុងទិន្នន័យ និងការកំណត់ចំនួនស្តុក។
5. កែលម្អ Camera Barcode Scanner សម្រាប់ Start/Stop, Permission Error និងការបិទ Dialog។
6. កែលម្អ Cloud Client Error Handling និងបង្ហាញស្ថានភាពពេល Supabase JS ឬ Configuration មិនអាចផ្ទុកបាន។
7. កែលម្អ Mobile Layout, Keyboard Focus, Touch និង Reduced Motion។
8. បន្ថែមការជូនដំណឹងពេលអ៊ីនធឺណិតដាច់/ភ្ជាប់វិញ។

## សុវត្ថិភាព និង Database

- កំណែនេះ **មិនមាន SQL Migration** ហើយមិនប្តូរឈ្មោះតារាង ឬ RPC ដើមទេ។
- កូដនៅតែប្រើ `pos_checkout`, `admin_upsert_product`, `admin_adjust_stock` និង Edge Function `create-user` ដូចកំណែដើម។
- ការកំណត់សិទ្ធិពិតប្រាកដត្រូវអនុវត្តនៅ Supabase RLS Policies, RPC Functions និង Edge Function ផងដែរ។ ការលាក់ប៊ូតុងក្នុង Frontend មិនមែនជាវិធានការសុវត្ថិភាពជំនួស Server-side Authorization ទេ។
- សូមពិនិត្យថា RLS បើកសម្រាប់តារាងដែលមានទិន្នន័យអាជីវកម្ម ហើយ RPC ត្រួតពិនិត្យ `auth.uid()`, Role និង Branch Assignment មុនធ្វើការផ្លាស់ប្តូរទិន្នន័យ។
- `cloud-config.js` មានតែ Publishable/Anon Key ដែលប្រើនៅ Browser។ កុំដាក់ `service_role` key ឬ Secret Key នៅក្នុងឯកសារ Frontend។
- មិនបានបញ្ចូល Credentials ថ្មី ឬបង្កើត Database ថ្មីទេ។

## របៀបដាក់ប្រើ

1. ទាញយក និង Extract ZIP។
2. Backup GitHub Repository និង Export/Backup Supabase Database មុនពេលដាក់ប្រើ។
3. ពិនិត្យ `cloud-config.js` ថា Supabase URL និង Publishable/Anon Key នៅតែជារបស់ Project ដើមរបស់អ្នក។
4. Upload ឯកសារទាំង 5 (`index.html`, `styles.css`, `app.js`, `cloud-config.js`, `cloud-client.js`) ទៅ Repository ដោយជំនួសឯកសារចាស់។
5. Deploy ហើយសាកល្បង Login ជា Owner, Admin និង Staff ដាច់ដោយឡែក។
6. សាកល្បង Branch Isolation, POS Checkout, Stock Deduction, Receipt, Product Update, Staff Creation និង Camera Barcode មុនបើកប្រើពិត។

## ចំណាំអំពីការផ្ទៀងផ្ទាត់

កូដ JavaScript ត្រូវបានពិនិត្យ Syntax ដោយ `node --check`។ ការតេស្ត End-to-End ជាមួយ Supabase ពិត មិនអាចធ្វើបានពី ZIP តែប៉ុណ្ណោះទេ ព្រោះត្រូវការសិទ្ធិ និងបរិស្ថាន Database របស់ម្ចាស់ Project។


## កំណែជួសជុល Schema (profiles.email)
- កែ Query ទៅកាន់ `profiles` ដោយដក `email` ចេញ ព្រោះ Schema មួយចំនួនមិនមាន column `profiles.email`។
- ទំព័របុគ្គលិកមិនទាញ Email ពី `profiles` ទៀតទេ។ Email សម្រាប់ Login នៅតែប្រើ Supabase Auth។
- មិនមានការបន្ថែម/លុប Column ឬកែ Database ដោយស្វ័យប្រវត្តិទេ។ ប្រសិនបើអ្នកចង់បង្ហាញ Email ក្នុង Staff list ត្រូវរៀបចំ RPC/Edge Function ដែលមានសិទ្ធិ Admin ដើម្បីអាន `auth.users` ដោយសុវត្ថិភាព; កុំបើក `auth.users` ទៅ Browser។
