# YUKK POS SYSTEM V3.4 — Cloud Edition

ប្រព័ន្ធគ្រប់គ្រងការលក់ និងស្តុកលើ Cloud សម្រាប់អាជីវកម្មពហុសាខា (Multi-Branch) រចនាថ្មីជាមួយ **YUKK POS Logo**, ភាសា **ខ្មែរ / English**, **Barcode Scanner**, និងការគ្រប់គ្រងសិទ្ធិ **Owner / Admin / Staff**។

## មុខងារថ្មីក្នុង V3.2
1. **YUKK POS Branding & Modern UI**: ឡូហ្គោ YUKK POS ថ្មី និងពណ៌ Emerald/Slate ទាន់សម័យ ប្រើបានទាំងលើកុំព្យូទ័រ ថេប្លេត និងទូរស័ព្ទ។
2. **ប្តូរភាសា ខ្មែរ / English**: ប៊ូតុងប្តូរភាសាភ្លាមៗនៅលើ Login Screen និង Topbar។
3. **POS & Barcode Scanner**: គាំទ្រទាំងម៉ាស៊ីនស្កេនបាកូដ USB/Bluetooth និងកាមេរ៉ាទូរស័ព្ទ/Laptop ដោយផ្ទាល់។
4. **Owner / Admin / Staff Security**:
   - **Owner**: មើលឃើញគ្រប់សាខា បង្កើត Admin & Staff និងមើលរបាយការណ៍ប្រាក់ចំណេញ។
   - **Admin**: គ្រប់គ្រងទំនិញ ស្តុក និងបង្កើតគណនី Staff ក្នុងសាខារបស់ខ្លួន។
   - **Staff**: ប្រើប្រាស់ផ្ទាំងលក់ (POS) ចេញវិក្កយបត្រ និងពិនិត្យស្តុកតាមសាខាដែលបានកំណត់។
5. **Printable Receipt & Reports**: បោះពុម្ពវិក្កយបត្រភ្លាមៗក្រោយពេលលក់ ឬពីប្រវត្តិលក់។

## របៀបដំឡើងលើ GitHub (ជំនួសឯកសារចាស់)
1. ពន្លា (Extract) ឯកសារ `yukk-pos-v3.2-cloud-edition.zip`។
2. Upload ឯកសារទាំងអស់ (`index.html`, `styles.css`, `app.js`, `cloud-config.js`, `cloud-client.js`, `README-KM.md`) ទៅកាន់ GitHub Repository របស់អ្នក ដើម្បីជំនួសឯកសារ V3.1 ចាស់។
3. ប្រព័ន្ធនឹងភ្ជាប់ទៅកាន់ Supabase Project ដើមរបស់អ្នកដោយស្វ័យប្រវត្តិ ដោយមិនបាច់បង្កើត Database ថ្មីឡើយ។


## V3.3 — Clean UX/UI Edition
- Refined visual hierarchy, spacing, typography, surfaces, and controls.
- Cleaner navigation and dashboard component styling.
- Improved responsive behavior for phone and tablet layouts.
- Consistent focus states and reduced-motion support.
- This UI layer preserves the existing frontend logic and Supabase configuration.
- No database migration or Supabase project replacement is included.


## V3.4 — Auth & Branch Security Compatibility
- Owner signs in using the existing Supabase email/password account.
- Admin and Staff sign in using `profiles.username` through the `username-login` Edge Function.
- Staff is stored as the existing database role `cashier` to comply with the current `profiles.role` CHECK constraint (`owner`, `admin`, `cashier`); the UI labels `cashier` as Staff.
- Staff management reads `profiles.username`; it no longer queries the nonexistent `profiles.email` column.
- Non-owner accounts can see only active branches assigned through `user_branches`. An empty branch assignment no longer grants access to all branches.
- `create-user` checks username availability and stores Staff as `cashier`.
- No database tables are dropped or recreated. Existing Supabase project configuration is retained.

### Deployment note
Deploy the updated `create-user` Edge Function source from `create-user/index.ts` to the existing Supabase project. Confirm that the existing `username-login` Edge Function is deployed and callable without an authenticated user session. Do not place service-role keys or payment secrets in frontend files.


## Scope note — V3.4 Auth & Branch Security patch
This package fixes the verified compatibility and access-control issues identified from the supplied schema and RPC definitions. It is not a claim that every planned V3.4 module is complete.

Verified in this patch:
- Owner email login and Admin/Staff username login.
- Staff account creation payload uses username (not email).
- Staff role is persisted as `cashier`, matching the existing database CHECK constraint; the UI displays it as Staff.
- Staff list reads `profiles.username` and no longer selects nonexistent `profiles.email`.
- Non-owner users are restricted to assigned active branches in the UI and branch-scoped inventory/sales queries.
- Staff navigation is limited to POS and Inventory.

Still requires separate implementation / provider setup:
- Staff edit/delete/disable/reset-password controls.
- Branch CRUD and user-branch assignment editor.
- Inventory transfer, stock take, full movement filters and exports.
- Product image Storage workflow and Excel import/export.
- Held carts, invoice PDF and expanded POS controls.
- Real KHQR/Bakong verification and ABA PayWay integration (requires official merchant API access and server-side secrets).
- Full report exports, activity-log UI, and verified RLS policy audit.

Do not deploy payment integrations with placeholder credentials. The existing Supabase project and database are retained; this patch contains no destructive migration.
