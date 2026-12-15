import fs from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8');
const app = read('app.js');
const createUserFunction = read('supabase/functions/create-user/index.ts');
const retiredAdminCreateStaffFunction = read('supabase/functions/admin-create-staff/index.ts');
const cloudClient = read('cloud-client.js');
const imageGenerationFunction = read('supabase/functions/generate-product-image/index.ts');
const imageRecognitionFunction = read('supabase/functions/identify-product-from-image/index.ts');
const productImageSearchFunction = read('supabase/functions/search-product-images/index.ts');
const phase1SecurityMigration = read('supabase/migrations/20261213124140_phase1_financial_integrity_hardening.sql');
const checkoutIdempotencyMigration = read('supabase/migrations/20261213124725_pos_checkout_idempotency.sql');
const html = read('index.html');
const cfg = read('cloud-config.js');
const sw = read('sw.js');
const styles = read('styles.css');
const manifest = read('manifest.webmanifest');
const sql = read('supabase/migrations/20261209_v4_inventory_storage.sql');
const permissions = read('permissions-v2-security.sql');
const hardening = read('permissions-v3-hardening.sql');
const exchangeRates = read('supabase/migrations/20261210_v5_admin_exchange_rate_isolation.sql');
const productTenants = read('supabase/migrations/20261210_v5_zz_product_tenant_isolation.sql');
const operations = read('supabase/migrations/20261210_v5_6_0_operations_suite.sql');
const stockHistory = read('supabase/migrations/20261211_v5_8_64_preserve_stock_movement_history.sql');
const financePaymentIsolation = read('supabase/migrations/20261211_v5_8_65_finance_payment_tenant_isolation.sql');
const activityLogIsolation = read('supabase/migrations/20261211_v5_8_66_activity_log_tenant_isolation.sql');
const discountPresetsMigration = read('supabase/migrations/20261212130000_admin_discount_presets.sql');
const inventoryBarcodeMigration = read('supabase/migrations/20261212100727_inventory_barcode_stock_in_out.sql');
const inventoryBarcodeValidationMigration = read('supabase/migrations/20261212100856_inventory_barcode_movement_type_validation.sql');

execFileSync('node', ['--check', new URL('app.js', root).pathname]);
execFileSync('node', ['--check', new URL('cloud-client.js', root).pathname]);
execFileSync('node', ['--check', new URL('cloud-config.js', root).pathname]);
execFileSync('node', ['--check', new URL('sw.js', root).pathname]);


/* Currency control is scoped to Current Order, never the global header. */
assert.doesNotMatch(html, /id="currencyToggle"/);
assert.match(html, /<details class="topbar-language-picker language-picker" id="langToggle">/);
assert.match(app, /pos-order-header[\s\S]*?row-actions[\s\S]*?id="currencyToggle"[\s\S]*?data-currency="KHR"[\s\S]*?data-currency="USD"/);
assert.doesNotMatch(app, /currencyHome|posCurrencyToggle/);
assert.match(app, /document\.addEventListener\("click", event => \{[\s\S]*?closest\("#currencyToggle \[data-currency\]"\)[\s\S]*?setDisplayCurrency/);
assert.match(styles, /#pageContent \.cart-panel \.pos-order-header \.row-actions #currencyToggle/);
assert.match(app, /const renderProductCategoryMenu = \(searchTerm = ""\)/, "Product category popup must support live search");
assert.match(app, /allNames\.filter\(name => name\.toLocaleLowerCase\(\)\.includes\(query\)\)/, "Typing in Category must filter existing categories");
assert.match(app, /renderProductCategoryMenu\(typed\)/, "Category search must update while typing");
assert.match(app, /categoryMenu\.onpointerdown = event => \{[\s\S]*?event\.preventDefault\(\)/, "Selecting a category must not trigger input blur");
assert.match(styles, /#productDialog #productCategoryPopover\.category-permission-popover\{[\s\S]*?max-height:min\(210px,32vh\)!important[\s\S]*?scrollbar-width:none!important/);
assert.match(styles, /#productDialog #productCategoryPopover\.category-permission-popover::-webkit-scrollbar\{display:none!important/);

assert.match(app, /usernameLoginEdgeFunction\s*\|\|\s*"username-login"/);
const signInBlock = app.match(/async function signIn\(e\) \{[\s\S]*?\n  \}\n\n  let logoutInProgress = false;\n\n  async function logout/);
assert.ok(signInBlock, "Login handler must exist exactly once");
assert.match(signInBlock[0], /if \(loginInProgress\) \{[\s\S]*?return;/, "Concurrent login submissions must be blocked");
assert.match(signInBlock[0], /finally \{[\s\S]*?loginInProgress = false[\s\S]*?submitButton\.disabled = false/, "Login button and lock must always be restored");
assert.doesNotMatch(signInBlock[0], /cloud\.auth\.signOut\(/, "A failed or overlapping login attempt must never clear a valid session");
assert.match(signInBlock[0], /login activity log failed/, "Activity logging failure must not turn successful authentication into a login failure");
const logoutBlock = app.match(/async function logout\(event\) \{[\s\S]*?\n  \}/);
assert.ok(logoutBlock, "Logout handler must exist exactly once");
assert.match(logoutBlock[0], /event\?\.isTrusted/, "Logout must only respond to a real user interaction");
assert.match(logoutBlock[0], /await yukkConfirm\(/, "Logout must require explicit confirmation");
assert.match(logoutBlock[0], /cloud\.auth\.signOut\(\{\s*scope:\s*["']local["']\s*\}\)/, "Logout must revoke only the current session, not every device");
assert.match(app, /\$\("logoutBtn"\)\.onclick = event => logout\(event\)/, "Logout button must pass the trusted click event");
assert.equal((app.match(/cloud\.auth\.signOut\(/g) || []).length, 1, "Only the logout handler may call signOut");
assert.match(cloudClient, /display-mode:\s*standalone/);
assert.match(cloudClient, /navigator\.standalone === true/);
assert.match(cloudClient, /authOptions\.storageKey = ["']yukk-pos-pwa-auth-v1["']/, "Installed PWA must use a separate persisted Supabase auth session from the browser Website");
assert.match(app, /cloud\.functions\.invoke\("manage-user",\s*\{\s*body:\s*payload\s*\}\)/);
assert.match(app, /yukk_stock_transfer/);
assert.match(app, /yukk_stock_take/);
assert.match(app, /product-images/);
assert.match(app, /yukk_log_activity/);
assert.doesNotMatch(app, /profiles"\)\.select\([^)]*email/i);
assert.doesNotMatch(cfg, /service_role\s*[:=]|SERVICE_ROLE_KEY\s*[:=]/i);
assert.match(sql, /create or replace function public\.yukk_stock_transfer/i);
assert.match(sql, /create or replace function public\.yukk_stock_take/i);
assert.match(sql, /create or replace function public\.yukk_log_activity/i);
assert.match(sql, /create or replace function public\.yukk_get_activity_logs/i);
assert.doesNotMatch(sql, /drop table|truncate\s+/i);
assert.match(permissions, /has_permission\('pos\.use'\)/);
assert.match(permissions, /has_permission\('inventory\.transfer'\)/);
assert.match(permissions, /has_permission\('inventory\.adjust'\)/);
assert.match(permissions, /has_permission\('products\.manage'\)/);
assert.match(permissions, /has_permission\('reports\.view'\)/);
assert.match(hardening, /admin_set_product_active/i);
assert.match(hardening, /admin_set_product_image/i);
assert.match(hardening, /admin_update_product_category/i);
assert.match(hardening, /has_permission\('inventory\.adjust'\)/);
assert.match(app, /admin_set_product_active/);
assert.match(app, /admin_set_product_image/);
assert.match(app, /hasPermission\("finance\.view"\)/);
assert.match(app, /admin_exchange_rates/);
assert.match(app, /profile\?\.role === "admin"/);
assert.doesNotMatch(app, /from\("app_settings"\).*usd_khr_rate/);
assert.match(exchangeRates, /admin_can_access_exchange_rate/);
assert.match(exchangeRates, /owner_admin_id = p_admin_id/);
assert.match(exchangeRates, /initialize_admin_exchange_rate/);
const roleBoundary = read("supabase/migrations/20261210_v5_5_9_role_permission_boundaries.sql");
assert.match(roleBoundary, /New Staff accounts start with operational access only/);
assert.match(roleBoundary, /This permission is not available to Staff/);
assert.match(app, /OWNER_PAGES = new Set\(\["dashboard","staff","settings"\]\)/);
assert.match(createUserFunction, /callerRole === "owner" && role !== "admin"/, "Owner must only create Admin accounts through create-user");
assert.match(createUserFunction, /callerRole === "admin" && role !== "staff"/, "Admin must only create Staff accounts");
assert.match(createUserFunction, /branchQuery = branchQuery\.eq\("owner_admin_id", callerId\)/, "Admin Staff branch assignments must remain within the Admin tenant");
assert.doesNotMatch(app, /admin-create-staff/, "The Website and PWA must not call the retired account-creation endpoint");
assert.match(retiredAdminCreateStaffFunction, /status:\s*410/);

assert.match(app, /const allowed = Boolean\(key && \(!isOwner\(\) \|\| OWNER_PAGES\.has\(el\.dataset\.page\)\) && hasPermission\(key\)\)/, "Owner Main Menu must be restricted to Dashboard, Admin Management and Settings; other roles require page permission");
assert.match(app, /staffNavLabel\.dataset\.i18n = isOwner\(\) \? "nav_admin_management" : "nav_staff"/, "Owner must see Admin Management instead of Staff & Roles");
assert.match(app, /t\(isOwner\(\) \? "nav_admin_management" : "nav_staff"\)/, "Owner Admin Management page heading must match its menu label");
assert.match(app, /Manage Admin accounts and their access/, "Owner management page must clearly describe Admin-only management");
assert.match(app, /let myPermissionsLoaded = false/);
assert.match(app, /if \(!myPermissionsLoaded\) return false/);
assert.match(app, /el\.hidden = !allowed/);
assert.match(app, /el\.setAttribute\("aria-hidden", allowed \? "false" : "true"\)/);
assert.match(styles, /#mainNav \.nav-link\[hidden\]\{display:none!important\}/);
assert.match(app, /if \(PAGE_PERMISSION\[next\] && !hasPermission\(PAGE_PERMISSION\[next\]\)\)/, "Direct page navigation must still enforce permissions");
assert.match(app, /STAFF_PERMISSIONS/);
assert.match(productTenants, /products_select_own_tenant/);
assert.match(productTenants, /owner_admin_id is not distinct from v_tenant/);
assert.match(productTenants, /Product tenant access denied/);
assert.match(productTenants, /pos_create_payment_intent/);
assert.match(productTenants, /pos_checkout/);
assert.ok(app.includes("const productId = saved || payload.p_id"));
assert.ok(!app.includes('.eq("sku", payload.p_sku)'));
// Add New Product numeric fields must start blank; editing an existing product restores saved values.
for (const id of ["pCostUsd", "pCostKhr", "pPriceUsd", "pPriceKhr", "pStock", "pMin"]) {
  const field = html.match(new RegExp('<input[^>]*\\bid="' + id + '"[^>]*>'))?.[0] || "";
  assert.ok(field && !/\bvalue=/.test(field), id + " must not have a hard-coded default value");
}
assert.match(app, /\$\("pCostUsd"\)\.value = p \?/);
assert.match(app, /\$\("pCostKhr"\)\.value = p \?/);
assert.match(app, /\$\("pPriceUsd"\)\.value = p \?/);
assert.match(app, /\$\("pPriceKhr"\)\.value = p \?/);
assert.match(app, /\$\("pStock"\)\.value = p \?/);
assert.match(app, /\$\("pMin"\)\.value = p \?/);

const productFormMarkup = html.slice(html.indexOf('<div class="form-grid product-fields-grid">'), html.indexOf('<div class="modal-actions">', html.indexOf('<div class="form-grid product-fields-grid">')));
assert.ok(productFormMarkup.indexOf("product-name-barcode-row") < productFormMarkup.indexOf("product-category-field"), "Product Name and Barcode must share the first horizontal row before Category");
assert.ok(productFormMarkup.indexOf("product-category-field") < productFormMarkup.indexOf("product-price-khr-row"), "Category must appear before pricing");
assert.ok(productFormMarkup.indexOf("product-price-khr-row") < productFormMarkup.indexOf("product-price-usd-row"), "KHR cost and price must appear together before USD cost and price");
assert.ok(productFormMarkup.indexOf("product-price-usd-row") < productFormMarkup.indexOf("product-stock-row"), "Stock and Minimum Stock must follow both price rows");
assert.match(productFormMarkup, /<span>Cost ៛<\/span>[\s\S]*?id="pCostKhr"[\s\S]*?<span>Price ៛<\/span>[\s\S]*?id="pPriceKhr"/);
assert.match(productFormMarkup, /<span>Cost \$<\/span>[\s\S]*?id="pCostUsd"[\s\S]*?<span>Price \$<\/span>[\s\S]*?id="pPriceUsd"/);
assert.match(productFormMarkup, /id="pStock"[\s\S]*?id="pMin"/);
assert.ok(/<div class="product-photo-layout">[\s\S]*?<div class="product-image-preview-stage">[\s\S]*?id="pImagePreview"[\s\S]*?<div class="product-photo-controls">[\s\S]*?id="pImage" class="product-photo-input" type="file"/.test(productFormMarkup), "Product image preview must be placed to the right of upload controls");
assert.match(styles, /#productDialog \.product-photo-layout\{[\s\S]*?flex-flow:row-reverse nowrap!important/);
assert.match(styles, /#productDialog \.product-photo-layout \.product-image-preview-stage\{[\s\S]*?flex:0 0 112px!important/);
assert.match(productFormMarkup, /<label class="product-photo-picker" for="pImage">[\s\S]*?<svg[\s\S]*?<span>Gallery<\/span>/, "Gallery picker must use an SVG icon and Gallery label");
assert.match(html, /id="cancelProduct"/);
assert.match(html, /class="btn primary product-modal-action" type="submit"/);
assert.match(styles, /\.product-name-barcode-row,[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
assert.match(styles, /\.product-photo-picker/);
assert.match(styles, /#productDialog \.product-photo-picker\{[\s\S]*?flex-direction:row!important[\s\S]*?min-height:42px!important[\s\S]*?height:42px!important/, "Photo picker must match the compact height of other form controls and align icon/text horizontally");
assert.match(styles, /#productDialog \.product-photo-picker \.ui-icon\{[\s\S]*?width:18px!important/);
assert.match(styles, /\.modal-actions \.product-modal-action[\s\S]*?flex:1 1 0/);

// Uploaded source photos are used for product recognition; image generation is always fresh and text-driven.
assert.ok(app.includes('$("pImage").onchange = async () =>'), "Direct product photo uploads must trigger AI enhancement");
assert.ok(app.includes('generateProductImageWithAI($("pName").value.trim(), requestId, barcode)'), "Uploaded photos must not be sent back as an image-generation reference");
assert.doesNotMatch(app, /referenceImageBase64|referenceImageMimeType/);
assert.match(app, /setProductImageLoading\("generate"\)/);
assert.match(app, /imageInput\.dataset\.imageSource = "ai"/);
assert.match(imageGenerationFunction, /if \(!productName\)/);
assert.match(imageGenerationFunction, /natural studio contact shadow toward the lower-right/);
assert.match(imageGenerationFunction, /very light cool blue-gray matte studio background/);
assert.match(imageGenerationFunction, /Create a fresh, photorealistic premium ecommerce product packshot/);
assert.doesNotMatch(imageGenerationFunction, /input_image_0|referenceImageBase64/);
assert.match(app, /function lookupProductDetailsByBarcode/);
assert.match(app, /function clearProductFieldsForBarcodeScan/);
assert.match(app, /clearProductFieldsForBarcodeScan\(\{ preserveDetectedFields \}\)/, "A new barcode scan must clear stale Add Product fields");
assert.match(app, /lookupProductDetailsByBarcode\(barcode, \{ preserveDetectedFields: true \}\)/, "Photo recognition must preserve its detected product details during barcode lookup");
assert.match(app, /el\.dataset\.status = status === "error" \? "error" : "success"/, "Toast notifications must expose success/error status");
assert.match(app, /toast\(error\?\.message[\s\S]*?, "error"\)/, "Caught failures must display red error alerts");
assert.match(app, /api\.upcitemdb\.com\/prod\/trial\/lookup/);
assert.ok(app.includes("world.openfoodfacts.org"), "Product lookup must retain the food catalog source");
assert.ok(app.includes("/api/v3/product/"), "Barcode lookup must include the universal Open Facts v3 endpoint");
assert.ok(app.includes("product_type=all"), "Barcode lookup must search across all Open Facts product types");
assert.ok(app.includes("Beauty & Personal Care"), "Universal catalog results must map beauty product types");
assert.match(app, /dataset\.barcodeAutofilled/);
assert.match(app, /lookupProductDetailsByBarcode\(\$\("pSku"\)\.value\)/);
assert.match(app, /180 \* 24 \* 60 \* 60/);
assert.match(app, /verify your local selling price/);
assert.match(app, /el\.showPopover\(\)/);
assert.match(app, /el\.hidePopover\(\)/);
assert.match(html, /id="toast" popover="manual" role="status" aria-live="polite" aria-atomic="true"/, "Toast must announce updates accessibly");
assert.match(styles, /#toast\.toast\{[\s\S]*?border-radius:17px!important[\s\S]*?backdrop-filter:blur\(28px\) saturate\(1\.65\)!important/);
assert.match(styles, /:root\[data-theme="dark"\] #toast\.toast/);
assert.match(styles, /#toast\.toast::before/);
assert.match(styles, /env\(safe-area-inset-bottom\)/);
assert.match(styles, /#toast\[popover\]:popover-open\.show/);
assert.match(app, /el\._toastTimer = setTimeout\([\s\S]*?\}, 5000\);/, "Toast alerts must remain visible for exactly five seconds");

assert.match(html, /id="inventoryBarcodeDialog"/, "Inventory barcode stock movement dialog must exist");
assert.match(html, /id="inventoryBarcodeInput"/);
assert.doesNotMatch(app, /applyMobileInputZoomGuard/, "No runtime listener may force editable fields below iOS Safari's 16px zoom threshold");
assert.match(styles, /iOS Safari: 16px editable text prevents focus zoom/);
assert.match(styles, /font-size:16px!important/);
assert.match(html, /id="inventoryCameraScan"/);
assert.match(app, /inventoryBarcodeCallback\?\.\(decodedText\)/, "Camera barcode scans must route to Inventory");
assert.match(app, /startBarcodeScanner\("inventory"\)/);
assert.match(app, /inventoryBarcodeClose"\)\.onclick = \(\) => dialog\.close\(\)/, "Inventory barcode dialog close button must work");
assert.match(app, /admin_record_stock_movement/);
assert.match(app, /p_movement_type: movementType/);
assert.match(html, /data-inventory-movement="stock_in"/);
assert.match(html, /data-inventory-movement="stock_out"/);
assert.match(styles, /\.inventory-barcode-dialog[\s\S]*?backdrop-filter:blur\(30px\) saturate\(175%\)!important/);
assert.match(inventoryBarcodeMigration, /p_movement_type NOT IN \('stock_in', 'stock_out'\)/);
assert.match(inventoryBarcodeMigration, /pending QR payments/);
assert.match(inventoryBarcodeValidationMigration, /p_movement_type IS NULL OR p_movement_type NOT IN/);
assert.match(inventoryBarcodeMigration, /REVOKE ALL ON FUNCTION public\.admin_record_stock_movement/);
assert.match(inventoryBarcodeMigration, /GRANT EXECUTE ON FUNCTION public\.admin_record_stock_movement[\s\S]*?TO authenticated/);

const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(m => m[1]);
const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
assert.deepEqual([...new Set(duplicates)], [], 'HTML static IDs must be unique');

assert.match(app, /function customersPage/);
assert.match(app, /function suppliersPage/);
assert.match(app, /function purchasesPage/);
assert.match(app, /function returnsPage/);
assert.match(app, /function shiftsPage/);
assert.match(app, /yukk_receive_purchase/);
assert.match(app, /yukk_create_sale_return/);
assert.match(app, /yukk_open_cashier_shift/);
assert.match(operations, /create table if not exists public.customers/);
assert.match(operations, /create table if not exists public.suppliers/);
assert.match(operations, /create table if not exists public.purchase_orders/);
assert.match(operations, /create table if not exists public.sale_returns/);
assert.match(operations, /create table if not exists public.cashier_shifts/);
assert.match(operations, /public.can_access_branch\(b\.id\)/);
assert.match(operations, /owner_admin_id is not distinct from v_tenant/);
assert.match(html, /data-page="customers"/);
assert.match(html, /data-page="purchases"/);

assert.match(stockHistory, /add column if not exists product_name_snapshot text/i);
assert.match(stockHistory, /alter column product_id drop not null/i);
assert.match(stockHistory, /on delete set null/i);
assert.match(stockHistory, /stock_movements_set_product_snapshot/i);
assert.match(stockHistory, /stock_movement_history_preserved',\s*true/i);

assert.ok(financePaymentIsolation.includes("public.can_access_branch(branch_id)"));
assert.ok(financePaymentIsolation.includes("public.has_permission('pos.use')"));
assert.ok(financePaymentIsolation.includes("public.yukk_can_operate_branch(branch_id)"));
assert.ok(financePaymentIsolation.includes("public.has_permission('finance.manage')"));
assert.ok(financePaymentIsolation.includes("created_by = auth.uid()"));

assert.match(activityLogIsolation, /activity_logs_select_tenant_scope/i);
assert.match(activityLogIsolation, /public\.admin_can_view_staff\(user_id\)/i);
assert.match(activityLogIsolation, /user_id = auth\.uid\(\)/i);
assert.match(activityLogIsolation, /product_deleted/i);
assert.match(activityLogIsolation, /product_deactivated/i);
assert.match(activityLogIsolation, /'branch_ids'/i);
assert.match(activityLogIsolation, /'owner_admin_id'/i);
assert.match(activityLogIsolation, /yukk_get_activity_logs/i);
assert.match(activityLogIsolation, /action = 'pos_checkout'/i);



// Cloudflare image errors are logged safely; only transient failures retry once.
assert.match(imageGenerationFunction, /async function callCloudflareImageModel/);
assert.match(imageGenerationFunction, /console\.error\("Cloudflare image provider rejected request:"/);
assert.match(imageGenerationFunction, /SAFETY_FILTER_BLOCKED/);
assert.match(imageGenerationFunction, /This request was not retried/);
assert.match(imageGenerationFunction, /providerResponse\.status === 429 \|\| providerResponse\.status >= 500/);
assert.match(imageGenerationFunction, /attempt < 2/);
assert.match(imageGenerationFunction, /providerKey \? rawBody\.split\(providerKey\)\.join\("\[redacted\]"\)/);
assert.match(imageGenerationFunction, /PROVIDER_RATE_LIMIT/);
assert.doesNotMatch(imageGenerationFunction, /reference-edit|input_image_0/, "Image generation must not use an existing image reference");
assert.match(imageGenerationFunction, /text-generation/);
assert.doesNotMatch(imageGenerationFunction, /console\.error\([^\n]*providerKey/);

// Front-end shell, mobile navigation, and cache integrity checks.
assert.ok(html.includes('href="styles.css?v='), 'Stylesheet cache version is missing');
assert.ok(html.includes('src="app.js?v='), 'Application script cache version is missing');
assert.ok(html.includes('<aside class="sidebar" id="sidebar">'));
assert.ok(html.includes('<nav id="mainNav">'));

assert.match(styles, /#sidebar,\s*#mainNav[\s\S]*?scrollbar-width:\s*none/i);
assert.match(styles, /#sidebar::\-webkit-scrollbar,\s*#mainNav::\-webkit-scrollbar[\s\S]*?display:\s*none/i);

assert.ok(html.includes('id="menuBtn"'));
assert.ok(app.includes('$("menuBtn").onclick = event => {') && app.includes("closeMobileSidebar"), "Mobile menu toggle must support outside-tap dismissal");
assert.ok(app.includes('$("sidebar").classList.remove("open")'));
assert.match(styles, /@media\s*\(max-width:\s*680px\)/);
assert.match(styles, /#appShell \.sidebar\.open\s*\{[^}]*transform:\s*translateX\(0\)/s);
assert.match(styles, /:root\[data-theme="dark"\] #appShell \.sidebar/);
assert.ok(manifest.includes('"start_url"'));
assert.match(html, /<meta name="application-version" content="4\.1">/);
assert.match(html, /<title>YUKK POS SYSTEM V4\.1<\/title>/);
assert.match(html, /class="version-label">VERSION V4\.1<\/small>/);
assert.match(html, /YUKK POS · CLOUD EDITION V4\.1/);
assert.match(html, /YUKK POS SYSTEM V4\.1/);
assert.match(app, /YUKK POS V4\.1 — Cloud Status/);
assert.match(manifest, /"version": "4\.1\.0"/);
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Service worker cache must be bumped for the PWA Native App V3 UI");
assert.ok(sw.includes("20261215-ios-focus-v36"), "Service worker shell asset query must match the Staff & Role UI");
const cachePaths = [...sw.matchAll(/"(\.\/[^"]+)"/g)].map(match => match[1]);
for (const path of cachePaths) {
  assert.ok(fs.existsSync(new URL(path.slice(2), root)), 'Service worker precache file is missing: ' + path);
}

assert.match(discountPresetsMigration, /add column if not exists discount_presets jsonb/i);
assert.match(discountPresetsMigration, /jsonb_array_length\(discount_presets\) <= 20/i);
assert.match(app, /select\("discount_enabled,customer_enabled,discount_presets"\)/);
assert.match(app, /id="cartDiscountTrigger"/, "Current Order discount must use a category-style preset trigger");
assert.doesNotMatch(app, /id="cartDiscount" type="number"/, "Cashiers must not type arbitrary discounts in Current Order");
assert.match(app, /data-discount-percent=/, "Current Order must list saved discount percentages");
assert.match(app, /Number\(option\.dataset\.discountPercent\)/, "Selecting a saved discount must update the applied percentage");
assert.match(app, /discountAmount = subtotal \* discountPercent \/ 100/, "Discount total must remain percentage-based");
assert.match(app, /document\.body\.appendChild\(cartDiscountPopover\)/, "Current Order discount menu must escape clipped panels");
assert.match(app, /cartDiscountPopover\.contains\(event\.target\)/, "Current Order discount popup must remain open while scrolling inside it");
assert.match(app, /cartDiscountTrigger\.setAttribute\("aria-expanded", "true"\)/, "Current Order discount trigger must expose expanded state");
assert.match(app, /discount-preset-add-outside/);
assert.match(app, /id="addDiscountPreset"/);
assert.ok(app.indexOf("discount-preset-add-outside") < app.indexOf("discount-preset-control"), "Add New discount input must appear before Saved discount presets");
assert.match(app, /data-remove-discount/);
assert.match(app, /discountPresetPopover\.style\.setProperty\("position", "fixed", "important"\)/);
assert.match(app, /document\.body\.appendChild\(discountPresetPopover\)/, "Discount presets dropdown must portal outside Current Order Settings layout");
assert.match(app, /triggerRect\.top - menuHeight - 6/);
assert.match(styles, /\.discount-preset-control\{[\s\S]*?z-index:100001!important/);
assert.match(app, /discount_presets: next/);
assert.match(app, /discountPercent\s*\}\);/);

assert.match(app, /print-icon-button/);
assert.match(read('styles.css'), /Current Order: show three product rows, then scroll within the item list/);
assert.match(read('styles.css'), /#cartLines\s*\{/);
assert.match(app, /class="cart-item-image"/);
assert.match(app, /window\.scrollTo\(\{ top: 0, left: 0, behavior: "auto" \}\)/);
assert.match(styles, /\.pos-layout\.current-order-page>\.cart-panel:not\(\.is-hidden\)[\s\S]*?bottom:auto!important/);
assert.match(app, /p\.image_url \? `<img src=/);
assert.match(read('styles.css'), /\.product-management-list/);
assert.match(read('styles.css'), /@media\(max-width:680px\)/);
assert.match(read('styles.css'), /data-theme="dark"/);
assert.match(app, /function syncNavigation\(\)/);
assert.match(app, /syncNavigation\(\);\s*await loadCore\(\)/);
assert.match(app, /button\.replaceChildren\(svg\)/);
assert.match(app, /class="btn primary pos-add-cart"[^>]*aria-label=/, "POS Add Cart action must have an accessible label");
assert.ok(app.includes('${svgIcon("cart")}'), "POS Add Cart action must use an SVG cart icon");
assert.match(styles, /#posProducts \.pos-product-card>\.pos-add-cart\{[\s\S]*?width:50%[\s\S]*?justify-self:end/);
assert.match(app, /low-stock-table/);
assert.match(app, /const actionIcons =/);
assert.match(app, /inventory-check-btn/);
assert.match(app, /class="toolbar inventory-toolbar"/);
assert.match(app, /class="inventory-toolbar-stack"/);


assert.match(app, /low-stock-table/);
assert.doesNotMatch(app, /lowStockFullscreenDialog|openLowStockFullscreen|closeLowStockFullscreen|low-stock-fullscreen-trigger/);


assert.match(app, /discountPresetPopover\.contains\(event\.target\)/, "Scrolling inside discount presets must not close the menu");
assert.match(styles, /body>\.discount-preset-popover\[data-floating="true"\][\s\S]*?overflow-y:auto!important/);
assert.match(styles, /body>\.discount-pos-popover\[data-floating="true"\][\s\S]*?overflow-y:auto!important/);
assert.match(styles, /body>\.discount-pos-popover\[data-floating="true"\] \.discount-pos-option\[aria-selected="true"\]/);
assert.match(app, /keepMenuOpen: true/, "Removing a discount preset must keep the saved-presets popup open");
assert.match(app, /triggerLabel\.textContent = `Saved discount presets/);
assert.match(app, /controls\.forEach\(control => \{ control\.disabled = false; \}\);\s*\} else if \(page === "settings" \|\| page === "pos"\)/, "Add New controls must be re-enabled after deleting a preset");


// Mobile Main Menu must layer above the full-page Current Order view.
assert.ok(styles.includes("z-index:2147483001!important"), "Mobile Main Menu must sit above Current Order");
assert.ok(styles.includes("transform:translateX(0)!important"), "Mobile Main Menu must retain its open state");

// Desktop POS must not show redundant Current Order SVG shortcut buttons; mobile keeps them.
assert.match(styles, /@media\s*\(min-width:\s*681px\)[\s\S]*?#pageContent\[data-page="pos"\] \.pos-cart-toggle[\s\S]*?display:\s*none!important/s);
assert.match(styles, /#pageContent\[data-page="pos"\] \.pos-cart-floating[\s\S]*?display:\s*none!important/s);
assert.match(styles, /@media\(max-width:680px\)\{\.pos-cart-floating/);

assert.match(html, /id="pImageCamera"[^>]*accept="image\/\*"[^>]*capture="environment"/, "Add Product must allow taking a product photo with the rear camera");
assert.match(html, /for="pImageCamera"/, "Product camera action must open the camera input");
assert.match(app, /productCameraInput\.files\?\.\[0\]/, "Captured product photos must enter the same image-processing flow as gallery uploads");
assert.match(app, /identifyProductFromPhoto\(capturedPhoto\)/, "Camera photo must be sent to AI visual product recognition");
assert.ok(app.includes('cloud.functions.invoke("identify-product-from-image"'), "AI product recognition must run securely through a Supabase Edge Function");
assert.match(app, /visualProduct\.product_name/, "AI visual recognition must fill the product name");
assert.match(app, /visualProduct\.category/, "AI visual recognition must fill the product category");
assert.match(app, /const aiBarcode = String\(visualProduct\?\.barcode/, "AI visual recognition barcode must be used when local decoding cannot read it");
assert.match(app, /findBarcodeForVisualProduct\(visualProduct\)/, "When barcode is not visible, search catalog by AI-recognized product name");
assert.ok(app.includes("api.upcitemdb.com/prod/trial/search?s="), "Visual product name should be searched in barcode catalog");
assert.match(app, /lookupProductDetailsByBarcode\(barcode, \{ preserveDetectedFields: true \}\)/, "Recognized barcode must trigger the existing catalog lookup without discarding visual AI recognition");
assert.match(app, /photoDecoder\.scanFile\(capturedPhoto, false\)/, "Camera photo must be decoded for a barcode before image processing");
assert.match(app, /AI could not identify this product/, "Unrecognized product photo must give the user a clear retake instruction");
assert.match(app, /dispatchEvent\(new Event\("change", \{ bubbles: true \}\)\)/, "Captured product photos must trigger the existing image preview and enhancement flow");
assert.match(html, /id="pImageLoading"/, "Product image area must include a loading status");
assert.match(html, /class="product-image-spinner"/, "Product image loading must use a circular spinner");
assert.match(app, /function setProductImageLoading/);
assert.match(app, /setProductImageLoading\("search"\)/, "Barcode product image lookup must show loading");
assert.match(app, /setProductImageLoading\("generate"\)/, "AI image generation must show loading");
assert.match(app, /finally \{[\s\S]*?setProductImageLoading\(""/, "Product image loading must clear when lookup completes");
assert.match(styles, /\.product-image-spinner[\s\S]*?border-radius:50%[\s\S]*?animation:product-image-spin/);
assert.match(app, /function setProductImageFromUrl/);
assert.ok(app.includes("item.images"));
assert.match(app, /image_front_url/);
assert.ok(app.includes('context.fillStyle = "#ffffff"'));
assert.ok(app.includes('$("pImage").files = transfer.files'));

const productImageFunction = read("supabase/functions/generate-product-image/index.ts");
assert.match(app, /generateProductImageWithAI/);
assert.ok(app.includes('cloud.functions.invoke("generate-product-image"'));
assert.ok(productImageFunction.includes("CLOUDFLARE_API_TOKEN"), "AI image generation must use the Cloudflare Workers AI token");
assert.ok(productImageFunction.includes("Only Admin / Owner"));
assert.ok(productImageFunction.includes("@cf/black-forest-labs/flux-2-klein-4b"));
assert.ok(!productImageFunction.includes("input_image_0"), "AI generation must not reuse an existing image as model input");
assert.ok(!productImageFunction.includes("referenceImageBase64"), "AI generation endpoint must not accept previous generated images as references");
assert.ok(productImageFunction.includes("text-generation"), "AI generation must create a fresh text-to-image result");
assert.ok(productImageFunction.includes("Barcode identifier for product disambiguation only"), "Barcode must inform product identity without being rendered");
assert.ok(productImageFunction.includes("Recognized original packaging details"), "Recognized original packaging details must guide fresh generation");
assert.ok(imageRecognitionFunction.includes("packaging_type"), "AI visual recognition must classify physical packaging type");
assert.ok(imageRecognitionFunction.includes("packaging_material"), "AI visual recognition must identify packaging material");
assert.ok(imageRecognitionFunction.includes("cap_or_closure"), "AI visual recognition must identify visible cap or closure details");
assert.ok(app.includes("packagingDetails"), "Recognized package details must be passed to AI image enhancement");
assert.ok(imageGenerationFunction.includes("natural studio contact shadow"), "AI product images must use a realistic product-specific studio grounding shadow");
assert.match(app, /referenceImageBlob/);
assert.match(app, /async function prepareProductPhotoForAI/);
assert.match(app, /canvas\.toBlob\(resolve, "image\/jpeg", 0\.78\)/, "Large photos must be compressed before AI requests");
assert.ok(app.includes('$("pImage").dataset.deferAiEnhancement = "true"'), "Camera photo enhancement must wait until recognition finishes");
assert.match(app, /enhancementRequestId = productBarcodeLookupSequence/, "Camera enhancement must run after the recognition request sequence completes");


// Typography restore: use the original per-component font sizing from before global normalization.
assert.match(styles, /font: 14px -apple-system/);
assert.match(styles, /button, input, select \{ font: inherit; \}/);
assert.doesNotMatch(styles, /YUKK POS — unified readable typography scale/);
assert.doesNotMatch(styles, /User-approved compact form control typography: 13px/);


// Inventory toolbar layout: search + scan row, then export + transfer + inventory check row.
assert.match(app, /inventory-toolbar-stack/);
assert.match(app, /inventory-search-toolbar[\s\S]*?id="inventorySearch"[\s\S]*?id="inventoryBarcodeAdjust"[\s\S]*?inventory-actions-toolbar/);
assert.match(app, /inventory-actions-toolbar[\s\S]*?id="exportInventory"[\s\S]*?id="stockTransfer"[\s\S]*?id="stockTake"/);
assert.match(styles, /Inventory tools arranged in two intentional horizontal rows/);
assert.match(styles, /\.inventory-search-toolbar > #inventorySearch/);
assert.match(styles, /\.inventory-actions-toolbar > button/);


// Add New Product barcode lookup searches category-specific product catalogs and preserves scanned codes when no catalog match exists.
assert.ok(app.includes("world.openfoodfacts.org"));
assert.ok(app.includes("product_type=all"), "Universal barcode lookup must cover food, beauty, pet food and general products");
assert.ok(app.includes("https://myproduct.guru/lookup/"), "ProductGuru broad retail barcode lookup must be included as an additional no-key fallback");
assert.ok(app.includes("data?.found === true"), "ProductGuru results must be accepted only when the API confirms an exact product record");
assert.ok(app.includes("data.category_name"), "ProductGuru category must be used when available");
assert.ok(app.includes("ProductGuru barcode lookup unavailable"), "ProductGuru lookup failures must not break the product form");
assert.match(app, /function renderBarcodeSuggestions\(barcode, visible, matches = \[\]\)/, "Unmatched barcodes must show safe inline product match suggestions");
assert.match(app, /https:\/\/api\.upcitemdb\.com\/prod\/trial\/search\?s=/, "Unmatched barcodes must trigger a no-key online catalog search");
assert.match(app, /renderBarcodeSuggestions\(barcode, true, onlineMatches\)/, "Possible online product matches must render inside Add New Product");
assert.match(app, /barcode-match-card/, "Online product matches must render as product cards");
assert.match(app, /Use this match/, "Each possible match must require an explicit selection before filling the form");
assert.match(app, /Possible match selected\. Verify all product details before saving/, "Selected online matches must be labelled for user verification");
assert.match(app, /These are possible matches, not verified barcode records/, "Unverified online matches must be clearly labelled");
assert.match(app, /const activeCode = panel\.dataset\.barcode \|\| code/, "Search links must follow the latest scanned barcode even after repeated scans");
assert.ok(app.includes("https://myproduct.guru/search?q="), "ProductGuru name/barcode search must remain available as a suggestion source");
assert.ok(app.includes('data-barcode-search="shopping"'), "Barcode fallback must offer Google Shopping search");
assert.ok(app.includes('site:foodpanda.com.kh'), "Barcode fallback must offer Cambodia Foodpanda retailer discovery");
assert.ok(app.includes('site:grab.com'), "Barcode fallback must offer Cambodia GrabMart retailer discovery");
assert.ok(app.includes('"8847113850045": {'), "Known Healthy Plus 1L barcode must prioritize its exact Cambodia retailer match");
assert.ok(app.includes('"8846000047773": {'), "User-confirmed Hi-Tech barcode must auto-fill its product details");
assert.ok(app.includes("Hi-Tech Drinking Water 1.5L"), "Hi-Tech barcode must resolve to its confirmed product name");
assert.ok(app.includes("if (exactRetailerMatch && mayFillName)"), "Exact Cambodia barcode matches must fill an empty product name even when generic catalogs return incomplete details");
assert.ok(app.includes("productCategory = exactRetailerMatch.category"), "Exact retailer barcode match must fill the product category");
assert.ok(app.includes("Foodpanda listed price $3.70 is reference only"), "Retailer price must be clearly identified as reference only");
assert.ok(app.includes('Healthy Plus 100% Soybean Oil 1L'), "Exact retailer match must show the listed product name and size");
assert.ok(app.includes('priceLabel: "Foodpanda listed price: $3.70 (reference only)"'), "Retailer price must be clearly marked as reference only");
assert.ok(app.includes('View Foodpanda Cambodia listing'), "Exact retailer match must link to the Foodpanda listing");
assert.ok(app.includes('if (match.priceLabel)'), "Retailer reference price must be shown in the inline product match card");
assert.ok(app.includes('if (match.sourceUrl)'), "Inline product match card must link to its retailer source");
assert.ok(app.includes("Foodpanda listed price $3.70 is reference only"), "Retailer reference price must remain informational and must not overwrite store pricing");
assert.match(html, /id="barcodeSuggestions"[^>]*hidden/, "Barcode suggestion panel must exist without changing the default form layout");
assert.match(styles, /Inline product match cards for barcode fallback results/);
assert.match(styles, /\.barcode-match-card/);

assert.ok(app.includes("https://world.openfoodfacts.org/api/v3/product/"), "Universal v3 barcode lookup must be attempted before category-specific catalog fallbacks");
assert.ok(app.includes("world.openbeautyfacts.org"));
assert.ok(app.includes("world.openproductsfacts.org"));
assert.ok(app.includes("world.openpetfoodfacts.org"));
assert.ok(app.includes("Promise.allSettled(catalogHosts"));
assert.ok(app.includes("if (!productName || !productImageUrl || !productCategory)"), "Catalog fallback must still search for category when name and image are already available");
assert.ok(app.includes("Barcode scanned and preserved"));
assert.ok(app.includes("productCategory = String(item.category || \"\").trim()"), "UPC catalog category must be read for barcode auto-fill");
assert.ok(app.includes("categories,categories_tags,categories_hierarchy,main_category,main_category_en,product_type"), "Open Facts category taxonomy fields must be requested");
assert.ok(app.includes("const mayFillCategory = !categoryInput.value.trim() || categoryInput.dataset.barcodeAutofilled === \"true\""), "Manual category selections must be preserved during barcode lookup");
assert.ok(app.includes("categoryInput.dataset.barcodeAutofilled = \"true\""), "Barcode-derived category must be marked as auto-filled");
assert.ok(app.includes("categorySelect.add(new Option(selectedCategory, selectedCategory))"), "Catalog category must be added to the Add Product category choices when absent");



// All editable controls use 16px text on mobile to prevent iOS focus zoom.
assert.match(styles, /iOS Safari: 16px editable text prevents focus zoom[\s\S]*?font-size:16px!important/);
assert.match(styles, /YUKK POS Global Typography: final control-size guard[\s\S]*?font-size:12px!important/);
assert.match(styles, /text-size-adjust:100%!important/);

// Both language switchers display Khmer in Khmer script while retaining the km language key.
assert.equal((html.match(/data-lang="km"/g) || []).length, 2, "Both language dropdowns must retain Khmer");
assert.match(html, /data-lang="km"[^>]*>ខ្មែរ/);
assert.doesNotMatch(html, /data-lang="km">KH<\/button>/);

// Site-wide horizontal swipe/scrollbar suppression must preserve vertical scrolling and pinch zoom.
assert.match(styles, /html,[\s\S]*?overflow-x:hidden!important[\s\S]*?touch-action:pan-y pinch-zoom!important/);
assert.match(styles, /#appShell,[\s\S]*?overflow-x:clip!important/);
assert.match(styles, /overscroll-behavior-x:none!important/);
assert.match(styles, /scrollbar-width:none!important/);
assert.match(styles, /::-webkit-scrollbar[\s\S]*?display:none!important/);


// Add Product dialog itself must suppress horizontal touch panning and contain overflow.
assert.match(styles, /#productDialog\{[\s\S]*?overflow-x:clip!important[\s\S]*?touch-action:pan-y pinch-zoom!important/);
assert.match(styles, /#productDialog #productForm\{[\s\S]*?max-width:100%!important[\s\S]*?overflow-x:clip!important[\s\S]*?touch-action:pan-y pinch-zoom!important/);

/* Staff & Role V2 Concept 03: responsive directory, details tabs and role-scoped permission updates. */
assert.ok(app.includes("const normalizeStaffSearchText = value =>"), "Staff search must normalize user input");
assert.match(app, /staff-v2-workspace/);
assert.match(app, /Staff Directory/);
assert.match(app, /Staff Details/);
assert.match(app, /data-sv-tab="permissions"/);
assert.match(app, /data-sv-tab="info"/);
assert.match(app, /data-sv-tab="activity"/);
assert.match(app, /yukk_get_activity_logs/);
assert.match(app, /data-sv-permission/);
assert.ok(app.includes("owner_set_user_permission") && app.includes("admin_set_staff_permission"), "Permission changes must retain secure Supabase RPCs");
assert.match(styles, /Staff & Role V2 Concept 03/);
assert.ok(styles.includes(".staff-v2-details.mobile-open"));

// Stock In / Stock Out Cancel action uses a consistent accessible SVG close icon.
assert.match(html, /id="inventoryBarcodeCancel"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"\/><\/svg><span>Cancel<\/span><\/button>/);


// Grand Total consistently uses the YUKK green accent in both themes.
assert.ok(styles.includes("#cartTotals .total-line.grand,\n#cartTotals .total-line.grand b{\n  color:var(--primary,#0d9b75)!important;"));
assert.ok(!styles.includes("color:var(--ink,#111827)!important;"));

// iPhone Current Order stays below the header and above the footer; only order items scroll internally.
assert.match(styles, /V5\.9\.78[\s\S]*?position:fixed!important;[\s\S]*?top:58px!important;right:10px!important;bottom:56px!important;left:10px!important;/);
assert.match(styles, /current-order-page > \.cart-panel:not\(\.is-hidden\) > #cartLines\{[\s\S]*?overflow-y:auto!important/);

assert.match(app, /async function generateProductImageWithAI\(productName, requestId, barcode, packagingDetails = null\)/, "Fresh image generation must accept only product identity and packaging details");
assert.doesNotMatch(app, /referenceImageBlob, 480|referenceImageBase64|referenceImageMimeType/, "Previous generated images must never be supplied as generation references");
assert.ok(imageGenerationFunction.includes("natural studio contact shadow toward the lower-right"), "Fresh AI product images must keep a realistic studio grounding shadow");


// OpenAI hosted web image search must return reviewable source-linked candidates, not silently generate fake packaging.
assert.ok(productImageSearchFunction.includes('OPENAI_API_KEY'), "OpenAI search key must remain server-side in Supabase secrets");
assert.ok(productImageSearchFunction.includes('search_content_types: ["image", "text"]'), "OpenAI web search must request image and supporting text results");
assert.ok(productImageSearchFunction.includes('include: ["web_search_call.results"]'), "Raw image result metadata must be returned for the candidate picker");
assert.ok(productImageSearchFunction.includes('source_website_url'), "Every candidate must retain its source page URL");
assert.ok(app.includes('cloud.functions.invoke("search-product-images"'), "Product image lookup must call the authenticated Supabase Edge Function");
assert.ok(app.includes('renderProductImageSearchResults(results, requestId, barcode)'), "Web image results must be shown for user review");
assert.ok(app.includes('Use this photo') || app.includes('"ប្រើរូបនេះ"'), "The user must explicitly select a web image");
assert.ok(app.includes('else if (mayFillImage && (productName || barcode)'), "Missing catalog images must trigger web image search");
assert.ok(!app.includes('AI generated an illustrative image, not verified original packaging'), "Do not silently replace missing real product photos with generated package art");
assert.match(html, /id="productImageSearchResults"[^>]*hidden/);
assert.match(styles, /\.product-image-search-grid/);


// Products page supports tapping cards to select multiple items and bulk delete for Admin / Owner.
assert.ok(app.includes('const selectedProductIds = new Set();'), "Product selection state must support multiple selected IDs");
assert.ok(app.includes('data-product-select-card="${p.id}"'), "Each product card must be tappable to select");
assert.ok(app.includes('toggleProductSelection(selectionCard.dataset.productSelectCard)'), "Tapping a product card must toggle its selection");
assert.ok(app.includes('id="productSelectionCount"'), "The selection toolbar must show selected product count");
assert.ok(app.includes('id="deleteSelectedProducts"'), "Admin / Owner must have a bulk delete action");
assert.ok(app.includes('for (const id of ids)') && app.includes('cloud.rpc("admin_delete_product", { p_product_id: id })'), "Bulk delete must call the existing protected product delete RPC for each selected product");
assert.ok(app.includes('Only Admin or Owner can delete products'), "Bulk delete must enforce Admin / Owner role");
assert.ok(app.includes('id="clearSelectedProducts"'), "Users must be able to clear product selection");
assert.match(styles, /\.product-management-row\.is-selected/);
assert.match(styles, /\.product-selection-toolbar/);


// Native numeric keyboards and iOS Liquid Glass KHR quick-entry keys.
assert.match(app, /field\.inputMode = integerOnly \? "numeric" : "decimal"/, "All number inputs must request the appropriate native numeric keyboard");
assert.match(app, /\["pCostKhr", "pPriceKhr"\]/, "KHR product cost and price must expose quick number keys");
assert.match(app, /data-number-insert="00"/, "KHR quick-entry accessory must include a 00 key");
assert.match(app, /data-number-insert="0"/, "KHR quick-entry accessory must include a 0 key");
assert.match(app, /field\.dispatchEvent\(new Event\("input", \{ bubbles: true \}\)\)/, "Quick keys must trigger the normal input update flow");
assert.match(styles, /\.yukk-number-accessory[\s\S]*?backdrop-filter:blur\(28px\)/, "Numeric accessory must use a Liquid Glass blur treatment");
assert.match(styles, /\.yukk-number-accessory \.yukk-number-done/, "Numeric accessory must provide a Done action");


// Product photos retain the familiar rounded corners from the original cards.
assert.match(styles, /#pageContent\[data-page="pos"\] #posProducts \.pos-product-card \.tile-image,[\s\S]*?border-radius:10px!important;[\s\S]*?overflow:hidden!important;/, "POS product photos must retain the original rounded corners");
assert.match(styles, /#pageContent\[data-page="products"\] \.product-category-group \.product-management-image img\{\s*border-radius:inherit!important;/, "Product management photos must inherit the rounded image frame");
assert.match(styles, /@media\(max-width:680px\)\{[\s\S]*?#pageContent\[data-page="products"\] \.product-category-group \.product-management-image\{\s*border-radius:8px!important;/, "Mobile product photos must keep the compact rounded corners");


// AI-generated product image previews must clip square source pixels to rounded card corners.
assert.match(styles, /#productDialog #productForm \.product-image-preview-stage\{[\s\S]*?border-radius:10px!important;[\s\S]*?overflow:hidden!important;[\s\S]*?clip-path:inset\(0 round 10px\)!important;/);
assert.match(styles, /#productDialog #productForm \.product-image-preview-stage #pImagePreview\{[\s\S]*?border-radius:inherit!important;[\s\S]*?clip-path:inset\(0 round 10px\)!important;/);
assert.match(styles, /@media\(max-width:680px\)\{[\s\S]*?#productDialog #productForm \.product-image-preview-stage,[\s\S]*?clip-path:inset\(0 round 8px\)!important;/);


// Product card photos themselves must be clipped to rounded corners on mobile and desktop.
assert.match(styles, /\.product-management-row \.product-management-image img\{[\s\S]*?border-radius:12px!important;[\s\S]*?clip-path:inset\(0 round 12px\)!important;/);
assert.match(styles, /@media\(max-width:680px\)\{[\s\S]*?\.product-management-row \.product-management-image img\{[\s\S]*?clip-path:inset\(0 round 10px\)!important;/);
assert.ok(html.includes("20261215-ios-focus-v36"), "Product image corner CSS cache version must be refreshed");


// #pageContent has no data-page attribute; target its actual Products card markup.
assert.match(styles, /#pageContent \.product-category-group \.product-management-row \.product-management-image img\{[\s\S]*?clip-path:inset\(0 round 12px\)!important;/);
assert.match(styles, /@media\(max-width:680px\)\{[\s\S]*?#pageContent \.product-category-group \.product-management-row \.product-management-image img\{[\s\S]*?clip-path:inset\(0 round 10px\)!important;/);
assert.ok(html.includes("20261215-ios-focus-v36"), "Corrected product image CSS cache version must be refreshed");


// Product card photos use an explicit nested clipping wrapper for reliable iOS rounded corners.
assert.match(app, /product-management-image-clip[\s\S]*?clip-path:inset\(0 round 12px\)/);
assert.match(styles, /\.product-management-image \.product-management-image-clip\{[\s\S]*?overflow:hidden!important;[\s\S]*?clip-path:inset\(0 round 12px\)!important;/);
assert.ok(html.includes("20261215-ios-focus-v36"), "Product photo clipping CSS cache must be refreshed");


// AI-generated product images are saved as real transparent rounded PNG files, and upload preserves alpha.
assert.ok(app.includes('const isAiGenerated = source === "ai";'), "AI-generated photos must use their own transparent PNG pipeline");
assert.ok(app.includes('context.globalCompositeOperation = "destination-in";'), "AI-generated image corners must be alpha-masked");
assert.ok(app.includes('const radius = 36;'), "AI-generated PNG must have rounded outer corners");
assert.ok(app.includes('const outputMime = isAiGenerated ? "image/png" : "image/jpeg";'), "AI-generated rounded image must be encoded as PNG");
assert.ok(app.includes('const isAiGenerated = $("pImage").dataset.imageSource === "ai" && file.type === "image/png";'), "Product upload must preserve AI-generated PNG alpha");
assert.ok(app.includes('blob = file;\n      extension = "png";\n      contentType = "image/png";'), "AI-generated product image upload must not re-encode transparent PNG to JPEG");


// Branch action buttons must remain fully pill-shaped on every viewport.
assert.match(styles, /#pageContent \.branch-card \.branch-actions > button\{\s*border-radius:9999px!important;/, "Branch action buttons must use fully rounded pill corners");


// Branch action controls use semantic SVG icons and matching color classes.
assert.match(app, /branch-action-switch[\s\S]*?svgIcon\("branch"\)/);
assert.match(app, /branch-action-edit[\s\S]*?svgIcon\("edit"\)/);
assert.match(app, /branch-action-deactivate[\s\S]*?svgIcon\("ban"\)/);
assert.match(app, /branch-action-activate[\s\S]*?svgIcon\("check"\)/);
assert.match(styles, /branch-action-activate \.ui-icon\{color:#059669!important\}/);
assert.match(styles, /branch-action-deactivate \.ui-icon\{color:#dc2626!important\}/);
assert.match(styles, /branch-action-edit \.ui-icon\{color:#2563eb!important\}/);


// Branch Management uses a top-right Add New Branch toolbar button and equal-height pill actions.
assert.match(html, /id="pageEyebrow">YUKK POS · MULTI-BRANCH/);
assert.match(html, /<h1 id="pageTitle">Dashboard<\/h1>/);
assert.match(app, /section-row branch-page-toolbar[\s\S]*?branch-add-button[\s\S]*?id="addBranch"[\s\S]*?\$\{svgIcon\("basket"\)\}[\s\S]*?Add New Branch/);
assert.doesNotMatch(app, /branch-add-floating|pos-cart-floating[^\n]*id="addBranch"/);
assert.match(styles, /\.branch-page-toolbar\{[\s\S]*?justify-content:flex-end!important/);
assert.match(styles, /\.branch-add-button\{[\s\S]*?height:36px!important[\s\S]*?border-radius:9999px!important/);
assert.match(styles, /\.branch-card \.branch-actions > button\{[\s\S]*?height:36px!important[\s\S]*?border-radius:9999px!important/);
assert.match(app, /\$\("branchDialog"\)\.showModal\(\)/);
assert.match(app, /\$\("branchForm"\)\.addEventListener\("submit"/);
assert.match(html, /id="branchDialog"[\s\S]*?id="branchForm"[\s\S]*?id="branchName"[\s\S]*?id="branchAddress"[\s\S]*?id="branchPhone"/);
assert.ok(html.includes("20261215-ios-focus-v36"), "App cache version must be refreshed");
assert.match(app, /document\.addEventListener\("pointerdown", event => \{[\s\S]*?mobileSidebar\?\.classList\.contains\("open"\)[\s\S]*?event\.target\.closest\("#sidebar"\)[\s\S]*?closeMobileSidebar\(\)/, "Tapping the page outside an open mobile Main Menu must close it");
assert.match(app, /document\.addEventListener\("keydown", event => \{\s*if \(event\.key === "Escape"\) closeMobileSidebar\(\)/, "Escape must close the mobile Main Menu");
assert.match(styles, /\.pos-cart-floating\{[\s\S]*?width:54px!important;height:54px!important;[\s\S]*?border-radius:18px!important/);


assert.match(styles, /#appShell #mainNav \.nav-link\[hidden\],[\s\S]*?#appShell #mainNav \.nav-link\.hidden\{display:none!important\}/, "Permission-hidden Main Menu links must override app-shell flex display");
assert.match(styles, /Main Menu compact-row layout v37[\s\S]*?#appShell #mainNav \.nav-link\{[\s\S]*?height:46px!important;min-height:46px!important;max-height:46px!important/, "Main Menu links must use equal compact row heights");

// Branches must always appear in creation order: oldest first, newest last.
assert.match(app, /select\("id,name,address,phone,is_active,created_at"\)\.order\("created_at", \{ ascending: true \}\)/, "Branch data must be fetched in creation order");
assert.match(app, /branches = allBranches\.filter\([\s\S]*?\)\.sort\(\(a, b\) =>[\s\S]*?createdA - createdB/, "Accessible branches must be sorted oldest to newest");

// Current Branch uses an anchored category-style popup menu instead of a native select.
assert.match(html, /class="current-branch-picker"/);
assert.match(html, /id="currentBranchTrigger"[\s\S]*?aria-haspopup="listbox"/);
assert.match(html, /id="currentBranchMenu"[\s\S]*?role="listbox"/);
assert.match(app, /currentBranchMenu.*innerHTML = branches\.map/);
assert.match(app, /data-current-branch/);
assert.match(app, /currentBranchTrigger.*onclick/);
assert.match(app, /closeCurrentBranchMenu/);
assert.match(styles, /\.branch-box \.current-branch-menu\{position:absolute/);
assert.ok(html.includes("20261215-ios-focus-v36"), "Current Branch popup cache version must be refreshed");


// Phase 1 security remediation: privileged AI endpoints must reject inactive accounts.
for (const [name, source] of [
  ["generate-product-image", imageGenerationFunction],
  ["identify-product-from-image", imageRecognitionFunction],
  ["search-product-images", productImageSearchFunction]
]) {
  assert.match(source, /profiles\?select=role,is_active&id=eq\./, name + " must fetch account active status");
  assert.match(source, /if \(!profile \|\| profile\.is_active !== true\) return json\(\{ error: "Active account required" \}, 403\)/, name + " must reject inactive or missing profiles");
  assert.match(source, /\["admin", "owner"\]\.includes\(role\)/, name + " must preserve Admin / Owner role restrictions");
}
assert.ok(imageRecognitionFunction.includes("CLOUDFLARE_ACCOUNT_ID"), "Repository must track the deployed Cloudflare product recognition implementation");
assert.ok(!imageRecognitionFunction.includes("gen.pollinations.ai"), "Stale Pollinations source must not replace the deployed Cloudflare recognition function");

// Phase 1 database migration must guard both KHR cost writes and null cashier closing cash.
assert.ok(phase1SecurityMigration.includes("v_cost_khr"), "KHR cost must be gated by finance.view");
assert.ok(phase1SecurityMigration.includes("cost_price_khr=case when public.has_permission('finance.view') then v_cost_khr else cost_price_khr end"), "Unauthorized edits must preserve the existing KHR cost");
assert.ok(phase1SecurityMigration.includes("p_closing_cash is null or p_closing_cash < 0"), "Cashier shift close must reject NULL and negative cash");


// Standard POS checkout must reuse the same idempotency key for retries of an unchanged cart.
assert.ok(app.includes("let checkoutAttempt = null;"), "Checkout attempt state must persist while a request is retried");
assert.ok(app.includes("p_idempotency_key: checkoutAttempt.key"), "Standard POS checkout must send the stable idempotency key");
assert.ok(app.includes("checkoutAttempt = null;"), "Successful checkout must clear the previous attempt key");
assert.ok(checkoutIdempotencyMigration.includes("private.pos_checkout_idempotency"), "Checkout idempotency records must remain in the private schema");
assert.ok(checkoutIdempotencyMigration.includes("pg_advisory_xact_lock"), "Concurrent checkout retries must serialize on the idempotency key");
assert.ok(checkoutIdempotencyMigration.includes("Checkout idempotency key was already used for a different request"), "Reusing a key for a different cart must be rejected");
assert.match(checkoutIdempotencyMigration, /p_currency\s*,\s*gen_random_uuid\(\)/, "Legacy checkout calls must remain backward compatible");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Service worker cache must be refreshed for the new PWA UI client");

assert.ok(app.includes("staff-v2-workspace") && app.includes("staff-v2-details"), "Staff & Role V2 must render the directory and detail panel");
assert.ok(app.includes("owner_set_user_permission") && app.includes("admin_set_staff_permission"), "Permission updates must preserve secure role-specific RPCs");
assert.ok(styles.includes("Staff & Role V2 Concept 03"), "Staff & Role V2 must include responsive styles");
assert.ok(html.includes("20261215-ios-focus-v36") && sw.includes("yukk-pos-20261215-ios-focus-v36"), "Permission loading fix must use refreshed asset and service-worker caches");


// Staff & Role V2 Concept 03 regression coverage.
assert.match(app, /staff-v2-workspace/);
assert.match(app, /Staff Directory/);
assert.match(app, /Staff Details/);
assert.match(app, /data-sv-tab="permissions"/);
assert.match(app, /data-sv-tab="info"/);
assert.match(app, /data-sv-tab="activity"/);
assert.match(app, /yukk_get_activity_logs/);
assert.match(app, /data-sv-permission/);
assert.match(styles, /Staff & Role V2 Concept 03/);
assert.match(styles, /staff-v2-details\.mobile-open/);


// Permission loading must not be mistaken for a confirmed zero-permission account.
assert.match(app, /if \(!isOwner\(\) && !myPermissionsLoaded\) \{[\s\S]*?Loading account permissions/);
assert.match(app, /Do not treat an unfinished permission request as an account with zero access/);
assert.match(app, /Permission state is unknown until Supabase returns the signed-in user's rows/);


// Staff & Role full-page controls: Search + Clear share one row; all three filters stay compact.
assert.match(app, /staff-v2-search-row[\s\S]*?id="svSearch"[\s\S]*?id="svClear"/);
assert.match(app, /<select id="svRole"/);
assert.match(app, /<select id="svBranch"/);
assert.match(app, /<select id="svStatus"/);
assert.match(styles, /staff-v2-search-row/);
assert.match(styles, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
assert.match(styles, /staff-v2-details/);
assert.ok(html.includes("20261215-ios-focus-v36"), "Staff & Role UI assets must use the refreshed cache version");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Service worker cache must be refreshed for Staff & Role UI");

// Staff Directory must render compact horizontal rows rather than the legacy table.
assert.match(app, /class="staff-v2-list"/);
assert.match(app, /class="staff-v2-list-row/);
assert.doesNotMatch(app, /class="staff-v2-table-wrap"/);
assert.match(styles, /staff-v2-list-row/);


// Staff Details horizontal facts, 3-column permission switches and accessible SVG actions.
assert.match(app, /staff-v2-profile-grid/);
assert.match(app, /staff-v2-info-grid/);
assert.match(app, /role="switch" aria-label="Toggle /);
assert.match(app, /owner_set_user_permission/);
assert.match(app, /admin_set_staff_permission/);
assert.match(app, /staff-v2-icon-btn/);
assert.match(app, /aria-label="Close staff details"/);
assert.match(styles, /staff-v2-profile-grid[\s\S]*?grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
assert.match(styles, /staff-v2-permissions[\s\S]*?grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
assert.match(styles, /staff-v2-switch\.is-on/);
assert.match(styles, /staff-v2-icon-btn/);
assert.ok(html.includes("20261215-ios-focus-v36"), "Staff Details UI cache must be refreshed");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Staff Details service worker cache must be refreshed");


// Staff Details V7 modal: editable identity, expandable permission switches and account actions.
assert.match(app, /id="staffV7Dialog" class="staff-v7-dialog"/);
assert.match(app, /id="staffV7FullName"/);
assert.match(app, /id="staffV7Username"/);
assert.match(app, /<details class="staff-v7-dropdown">/);
assert.match(app, /staff-v7-dropdown[\s\S]*?data-sv-permission=/);
assert.match(app, /data-sv-reset=/);
assert.match(app, /data-sv-delete=/);
assert.match(app, /id="staffV7Save"/);
assert.match(app, /\.\.\.\(!isOwner\(\)\?\{branch_ids:\[selectedBranchId\]\}:\{\}\)/, "Staff Details assigns one branch for Staff and preserves Admin branches for Owner edits");
assert.match(styles, /\.staff-v7-dropdown \.staff-v7-permissions[\s\S]*?grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
assert.match(styles, /\.staff-v7-account-actions[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
assert.ok(html.includes("20261215-ios-focus-v36"));
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"));


// Global Typography Standard V1 — shared tokens and semantic scale across the app.
assert.match(styles, /--type-page-title:\s*20px/);
assert.match(styles, /--type-section-title:\s*15px/);
assert.match(styles, /--type-card-title:\s*13px/);
assert.match(styles, /--type-body:\s*12px/);
assert.match(styles, /--type-control:\s*12px/);
assert.match(styles, /--type-button:\s*11px/);
assert.match(styles, /--type-table:\s*11px/);
assert.match(styles, /--type-label:\s*10px/);
assert.match(styles, /--type-caption:\s*9px/);
assert.match(styles, /--type-badge:\s*9px/);
assert.ok(styles.includes("YUKK POS Global Typography Standard V1"));
assert.ok(html.includes("20261215-ios-focus-v36"), "Global typography asset version must be refreshed");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Global typography service worker cache must be refreshed");


// Staff Directory shows the exact range and hides controls when one page is sufficient.
assert.match(app, /const pageSize = 8/);
assert.match(app, /class="staff-v2-pagination-range">Showing[\s\S]*?matches\.length>pageSize\?[\s\S]*?class="staff-v2-pagination-controls"[\s\S]*?id="svPrev"[\s\S]*?class="staff-v2-pagination-current"[\s\S]*?id="svNext"/);
assert.ok(app.includes('Showing ${matches.length?(pageNo-1)*pageSize+1:0}–${Math.min(pageNo*pageSize,matches.length)} of ${matches.length}'), "Staff pagination range must interpolate runtime values");
assert.ok(!app.includes('Showing \\${matches.length?'), "Staff pagination must not escape template interpolation");
assert.match(app, /svgIcon\("chevron-left"\)[\s\S]*?svgIcon\("chevron-right"\)/);
const staffPageSource = app.slice(app.indexOf("function staffPage(root)"), app.indexOf("// 10."));
assert.doesNotMatch(staffPageSource, /[＋›‹]/, "Staff Directory must not use text glyphs for icons");
assert.match(styles, /\.staff-v2-pagination-range[\s\S]*?border-radius:999px!important/);
assert.match(styles, /\.staff-v2-pagination-controls[\s\S]*?border-radius:999px!important/);
assert.match(styles, /\.staff-v2-pagination-current[\s\S]*?font-variant-numeric:tabular-nums!important/);
assert.ok(html.includes("20261215-ios-focus-v36"), "Staff pagination assets must use the refreshed cache version");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Staff pagination service worker cache must be refreshed");


// Shared SVG icon registry covers quantity, navigation and activity actions.
assert.match(app, /minus:\s*'<path d="M5 12h14"\/>/);
for (const iconName of ["plus","minus","chevron-left","chevron-right","chevron-down","refresh","arrow-up-right","arrows-up-down","layers","circle-dot","check"]) {
  assert.ok(app.includes('svgIcon("' + iconName + '"') || app.includes(iconName + ': \'<') || app.includes(iconName + '": \'<'), "Missing SVG icon usage or definition: " + iconName);
}
assert.match(app, /icon=svgIcon\(iconName,"activity-svg-icon"\)/);
assert.match(app, /id="refreshActivity">\$\{svgIcon\("refresh"\)\}<span>Refresh<\/span>/);
assert.match(app, /live-dot-indicator/);
assert.match(styles, /activity-action-icon \.activity-svg-icon/);
assert.match(styles, /activity-details>summary \.ui-icon/);

// Staff permission switch must stay at text-line height in both states.
assert.match(styles, /\.staff-v2-switch[\s\S]*?height:10px!important[\s\S]*?max-height:10px!important/);
assert.match(styles, /\.staff-v2-switch>span[\s\S]*?width:6px!important[\s\S]*?height:6px!important/);
assert.match(styles, /\.staff-v2-switch\.is-on>span\{transform:translateX\(8px\)!important\}/);
assert.ok(html.includes("20261215-ios-focus-v36"), "Permission switch asset cache must be refreshed");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Permission switch service worker cache must be refreshed");


// Approved Staff & Role mockup: section headings are unnumbered and all filters share one row on mobile and desktop.
assert.ok(app.includes('class="staff-v7-section-title">Personal Information'), "Personal Information heading must not be numbered");
assert.ok(app.includes('class="staff-v7-section-title">Permissions'), "Permissions heading must not be numbered");
assert.ok(app.includes('class="staff-v7-section-title">Account Actions'), "Account Actions heading must not be numbered");
assert.ok(!/staff-v7-section-title[^\\n]*0[1-3] —/.test(app), "Staff Details section headings must not include numbering");
assert.ok(styles.includes("Approved Staff & Role final refinements: unnumbered modal sections and one-row filters"));
assert.ok(styles.includes("grid-template-columns:repeat(3,minmax(0,1fr))!important"));
assert.ok(styles.includes("@media(max-width:680px){\n  #appShell .staff-v2-filters{\n    grid-template-columns:repeat(3,minmax(0,1fr))!important;"), "All three Staff filters must remain on one row on mobile");
assert.ok(html.includes("20261215-ios-focus-v36"), "Staff & Role asset cache must be refreshed");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Service worker cache must be refreshed for approved Staff & Role UI");


// Staff filter CSS hotfix: dedicated selector enforces three equal columns on all viewports.
assert.ok(app.includes('class="staff-v2-filters staff-v2-filters-one-row"'), "Staff filters must use the dedicated one-row class");
assert.ok(app.includes('<option value="">All Role</option>'), "Role filter label must match the approved mockup");
assert.ok(styles.includes("#appShell .staff-v2-directory > .staff-v2-filters.staff-v2-filters-one-row"));
assert.ok(styles.includes("grid-template-columns:repeat(3,minmax(0,1fr))!important"));
assert.ok(html.includes("20261215-ios-focus-v36"));
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"));


assert.match(styles, /#appShell \.staff-v2-switch\{[\s\S]*?background:rgba\(239,68,68/);
assert.match(styles, /#appShell \.staff-v2-switch\.is-on\{[\s\S]*?background:rgba\(34,197,94/);
assert.match(styles, /:root\[data-theme="dark"\] #appShell \.staff-v2-switch\.is-on\{[\s\S]*?background:rgba\(74,222,128/);
assert.ok(html.includes("20261215-ios-focus-v36"), "Permission switch red/green asset cache must be refreshed");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Permission switch red/green service worker cache must be refreshed");


// iOS Safari Staff Details permission switches must use a horizontal native-button reset and fixed 18x10 geometry.
assert.match(styles, /staff-v7-dropdown \.staff-v2-permission > button\.staff-v2-switch[\s\S]*?writing-mode:horizontal-tb!important[\s\S]*?flex-flow:row nowrap!important[\s\S]*?width:18px!important[\s\S]*?height:10px!important/);
assert.match(styles, /staff-v7-dropdown \.staff-v2-permission > button\.staff-v2-switch > span[\s\S]*?width:6px!important[\s\S]*?height:6px!important/);
assert.ok(html.includes("20261215-ios-focus-v36"), "Staff switch horizontal fix must refresh the app asset cache");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Staff switch horizontal fix must refresh the service worker cache");


// Staff Details V9 branch assignment is a compact single-select popup.
assert.ok(app.includes('class="staff-v8-branch-dropdown"'), "Staff Details must include the Assigned Branch dropdown");
assert.ok(app.includes('name="staffV8Branch"'), "Staff Details must use a single-select branch radio group");
assert.ok(app.includes("...(!isOwner()?{branch_ids:[selectedBranchId]}:{})"), "Staff Details must assign one branch for Staff and preserve Admin branches for Owner edits");
assert.ok(app.includes("Select one assigned branch"), "Staff Details must require one assigned branch");
assert.ok(app.includes("Retain Admin branch memberships"), "Owner branch membership data must remain available");
assert.ok(styles.includes("#appShell .staff-v8-branch-dropdown{") && styles.includes("border-radius:11px"), "Assigned Branch dropdown must retain its rounded border");
assert.ok(styles.includes(".staff-v8-branch-options-single{grid-template-columns:1fr}"), "Assigned Branch options must use a single-column list");
assert.ok(html.includes("20261215-ios-focus-v36"), "Staff Details V9 must refresh app assets");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Staff Details V9 must refresh service worker cache");


// Create Staff/Admin: single-branch popup and authenticated Supabase invocation.
assert.ok(html.includes('id="staffCreateBranchDropdown"'), "Create Staff/Admin must render Assigned Branch as a popup dropdown");
assert.ok(app.includes('type="radio" name="staffBranches"'), "Create Staff/Admin must allow exactly one selected branch");
assert.ok(app.includes("Please select one branch."), "Create Staff/Admin must require one branch for Staff");
assert.ok(!app.includes("invokeAuthenticatedFunction"), "No undefined authenticated invocation helper may remain");
assert.ok(app.includes('cloud.functions.invoke(fnName, { body: payload })'), "Create account must invoke the authenticated Supabase Edge Function through the client");
assert.ok(app.includes('cloud.functions.invoke("manage-user", { body: payload })'), "Manage user must use the authenticated Supabase client invocation");
assert.ok(app.includes("async function getFunctionErrorMessage(error)"), "Edge Function errors must be handled without an undefined helper");
assert.equal((app.match(/function openStaffModal\(\)/g) || []).length, 1, "Only one Staff modal implementation may exist");
assert.equal((app.match(/async function createStaffAccount\(e\)/g) || []).length, 1, "Only one Staff account creation implementation may exist");
assert.ok(!app.includes('input type="checkbox" name="staffBranches"'), "Legacy multi-select branch picker must not override the single-select popup");

assert.ok(styles.includes(".staff-create-branch-dropdown{"), "Create Staff/Admin branch popup must have dedicated compact styling");
assert.ok(styles.includes("Global Typography: final control-size guard") && styles.includes("font-size:12px!important;"), "Desktop editable text fields must retain the compact 12px scale");
assert.match(styles, /iOS mobile override only[\s\S]*?font-size:16px!important/);

assert.ok(html.includes("20261215-ios-focus-v36"), "Create Staff/Admin UI fix must refresh app assets");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Create Staff/Admin UI fix must refresh service worker cache");


// Language V4: compact iOS dropdowns and centralized Khmer / English / Simplified Chinese dictionaries.
assert.equal((html.match(/<details class="(?:login-language-picker|topbar-language-picker) language-picker"/g) || []).length, 2, "Login and Topbar must each have one language dropdown");
assert.equal((html.match(/data-lang="zh"/g) || []).length, 2, "Both language dropdowns must offer Simplified Chinese");
assert.equal((html.match(/data-lang="km"/g) || []).length, 2, "Both language dropdowns must retain Khmer");
assert.equal((html.match(/data-lang="en"/g) || []).length, 2, "Both language dropdowns must retain English");
assert.match(app, /const savedLanguage = localStorage\.getItem\("yukk_pos_lang"\)/);
assert.match(app, /\["km", "en", "zh"\]\.includes\(savedLanguage\)/);
assert.match(app, /zh: \{/);
assert.match(app, /const ZH_UI_TEXT = \{/);
assert.match(app, /zh: new Map\(UI_TEXT_PAIRS\.flatMap/);
const uiPairsSource = app.slice(app.indexOf("const UI_TEXT_PAIRS"), app.indexOf("const UI_TRANSLATION_MAP"));
const zhDictionarySource = app.slice(app.indexOf("const ZH_UI_TEXT"), app.indexOf("const UI_TRANSLATION_MAP"));
const uiPairKeys = [...uiPairsSource.matchAll(/\["((?:\\.|[^"\\])*)","((?:\\.|[^"\\])*)"\]/g)].map(match => match[1]);

assert.equal(uiPairKeys.length, new Set(uiPairKeys).size, "Literal UI translation keys must be unique and unambiguous");
for (const key of ["+ Add Customer","+ Add Supplier","Add Customer","Add Supplier","+ Receive Stock / New Purchase","+ Process Return / Refund","+ Open Cashier Shift"]) {
  assert.ok(uiPairKeys.includes(key), "Missing Khmer translation pair: " + key);
}
const zhDictionaryKeys = new Set([...zhDictionarySource.matchAll(/"((?:\\.|[^"\\])*)"\s*:/g)].map(match => match[1]));
assert.deepEqual(uiPairKeys.filter(key => !zhDictionaryKeys.has(key)), [], "Every literal UI translation pair must have a Simplified Chinese translation");
assert.match(app, /function applyLanguage\(newLang\)/);
assert.match(app, /data-language-label/);
assert.match(app, /document\.querySelectorAll\("\.language-picker \[data-lang\]"\)/);
assert.match(styles, /YUKK POS Language V4 — compact iOS minimal dropdown/);
assert.match(styles, /\.language-picker-menu\{/);
assert.match(styles, /:lang\(zh\)/);
assert.ok(html.includes("20261215-ios-focus-v36"));
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"));


// Language V4 regression: allow switching back from Chinese-translated DOM text.
assert.match(app, /const EN_TO_KM = new Map\(UI_TEXT_PAIRS\)/);
assert.match(app, /const KM_TO_EN = new Map\(UI_TEXT_PAIRS\.map/);
assert.match(app, /const ZH_TO_EN = new Map\(Object\.entries\(ZH_UI_TEXT\)/);
assert.match(app, /const ZH_TO_KM = new Map\(Object\.entries\(ZH_UI_TEXT\)/);
assert.match(app, /km: new Map\(\[\.\.\.UI_TEXT_PAIRS, \.\.\.ZH_TO_KM\]\)/);
assert.match(app, /en: new Map\(\[\.\.\.KM_TO_EN, \.\.\.ZH_TO_EN\]\)/);
assert.ok(html.includes("20261215-ios-focus-v36"));
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"));


// UX/UI V1: native in-app prompt dialogs replace browser prompt chrome.
assert.match(app, /async function yukkPrompt\(message, defaultValue = ""\)/);
assert.ok(!app.includes("prompt("), "Native browser prompt calls must not remain");
assert.match(app, /await yukkPrompt\(/, "Interactive data-entry flows must use the in-app prompt dialog");
assert.match(app, /yukk-prompt-dialog/);
assert.match(styles, /UX\/UI V1 — shared iOS-style form foundation/);
assert.match(styles, /\.yukk-prompt-dialog::backdrop/);
assert.match(styles, /\.yukk-prompt-form input:focus/);
assert.ok(styles.includes("@media(prefers-reduced-motion:reduce)") && styles.includes(".yukk-prompt-dialog"), "Prompt dialog must respect reduced-motion preferences");
assert.ok(html.includes("20261215-ios-focus-v36"), "UX/UI V1 must refresh stylesheet and application asset versions");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "UX/UI V1 must refresh the service worker cache");


// UX/UI V1: destructive confirmations also use the shared in-app dialog.
assert.match(app, /async function yukkConfirm\(message\)/);
assert.ok(!app.includes("confirm("), "Native browser confirm calls must not remain");
assert.match(app, /await yukkConfirm\(/);
assert.match(app, /className = destructive \? "btn danger" : "btn primary"/);
assert.match(styles, /\.yukk-prompt-actions \.btn\.danger/);
assert.ok(html.includes("20261215-ios-focus-v36"));
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"));


// Language dropdown UX audit: valid toggle semantics, translated accessible labels,
// outside-click dismissal, single-open behavior, and Escape-to-close focus return.
assert.equal((html.match(/aria-pressed=/g) || []).length >= 6, true);
assert.equal((html.match(/aria-checked=/g) || []).length, 0, "Language options must not use aria-checked on buttons");
assert.match(app, /btn\.setAttribute\("aria-pressed", selected \? "true" : "false"\)/);
assert.match(app, /document\.querySelectorAll\("\.language-picker > summary"\)/);
assert.match(app, /summary\.setAttribute\("aria-label", \(\{ km:/);
assert.ok(app.includes('const activePicker = target?.closest(".language-picker");'), "Outside clicks must be detected for language dropdowns");
assert.match(app, /document\.querySelectorAll\("\.language-picker\[open\]"\)/);
assert.ok(app.includes('document.addEventListener("keydown", event => {') && app.includes('if (event.key !== "Escape") return;'), "Escape must close the language dropdown");
assert.match(app, /openPicker\.querySelector\("summary"\)\?\.focus\(\)/);
assert.ok(html.includes("20261215-ios-focus-v36"));
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"));


// Dropdown Fix V5: prevent literal SVG template text and keep language/branch options on one line.
assert.ok(app.includes('class="current-branch-check" aria-hidden="true">${svgIcon("check")}</span>'), "Selected branch must render its checkmark through a nested template literal");
assert.ok(!app.includes(String.fromCharCode(39) + "<span class=\"current-branch-check\">${svgIcon(\"check\")}</span>" + String.fromCharCode(39)), "Branch checkmark must not remain inside a plain quoted string");
assert.match(styles, /\.language-picker-menu\{[\s\S]*?width:max-content!important[\s\S]*?max-width:calc\(100vw - 24px\)!important/);
assert.match(styles, /\.language-picker-menu \.language-option\{[\s\S]*?flex-flow:row nowrap!important[\s\S]*?white-space:nowrap!important/);
assert.match(styles, /\.language-picker-menu \.language-option>span\{[\s\S]*?white-space:nowrap!important/);
assert.match(styles, /\.branch-box \.current-branch-option\{[\s\S]*?flex-flow:row nowrap!important[\s\S]*?white-space:nowrap!important/);
assert.match(styles, /\.branch-box \.current-branch-option>span:not\(\.current-branch-option-icon\):not\(\.current-branch-check\)\{[\s\S]*?text-overflow:ellipsis!important/);
assert.match(styles, /\.branch-box \.current-branch-check svg\{[\s\S]*?width:14px!important[\s\S]*?height:14px!important/);
assert.ok(html.includes("20261215-ios-focus-v36"), "HTML must load Dropdown Fix V5 assets");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Service worker must use Dropdown Fix V5 cache");


// Language Dropdown V6: override legacy fixed 34–39px topbar button sizing.
const languageDropdownV6Start = styles.indexOf("/* Language Dropdown V6 —");
const languageDropdownV6 = styles.slice(languageDropdownV6Start);
assert.ok(languageDropdownV6Start >= 0, "Language Dropdown V6 CSS block must exist");
assert.ok(languageDropdownV6.includes("grid-template-columns:minmax(0,1fr)!important"));
assert.ok(languageDropdownV6.includes("width:224px!important"));
assert.ok(languageDropdownV6.includes("#langToggle .language-picker-menu>.lang-btn"));
assert.ok(languageDropdownV6.includes("flex-basis:auto!important"));
assert.ok(languageDropdownV6.includes("min-height:38px!important"));
assert.ok(languageDropdownV6.includes("max-width:none!important"));
assert.ok(languageDropdownV6.includes("white-space:nowrap!important"));
assert.ok(languageDropdownV6.includes("max-width:calc(100vw - 20px)!important"));
assert.ok(html.includes("20261215-ios-focus-v36"), "HTML must load Language Dropdown V6 stylesheet");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Service worker must use Language Dropdown V6 cache");


// Staff Runtime Fix V1: safe pagination controls, Owner Admin edits without branch access,
// and handled errors for account state/password actions.
assert.match(app, /\$\("svPrev"\)\?\.addEventListener\("click"/, "Staff pagination must tolerate hidden controls when there are eight or fewer matches");
assert.match(app, /\$\("svNext"\)\?\.addEventListener\("click"/, "Staff pagination next control must tolerate hidden controls");
assert.match(app, /staff-v7-branch-section \$\{isOwner\(\) \? "hidden" : ""\}/, "Owner editing Admin accounts must not expose Admin branch membership");
assert.match(app, /if\(!isOwner\(\)&&!selectedBranchId\)/, "Only Admin editing Staff must require branch selection");
assert.match(app, /\.\.\.\(!isOwner\(\)\?\{branch_ids:\[selectedBranchId\]\}:\{\}\)/, "Owner profile updates must omit branch_ids and preserve Admin branch memberships");
assert.match(app, /data-sv-toggle[\s\S]*?try\{await manageUser\(\{action:"set_active"/, "Activate/deactivate errors must be caught and shown");
assert.match(app, /data-sv-reset[\s\S]*?try\{await manageUser\(\{action:"reset_password"/, "Reset-password errors must be caught and shown");
assert.ok(html.includes("20261215-ios-focus-v36"), "Staff Runtime Fix V1 must refresh app asset cache");
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"), "Staff Runtime Fix V1 must refresh service worker cache");


// Language Dropdown V8: native modal dialogs must remain above the topbar language picker.
assert.doesNotMatch(app, /syncLanguagePickerModalLayer|languagePickerModalObserver/);
assert.doesNotMatch(styles, /#langToggle\[popover\]|language-picker-modal-top/);
assert.match(app, /document\.querySelectorAll\("\.language-picker\[open\]"\)/);
assert.ok(html.includes("20261215-ios-focus-v36"));
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"));

// Staff Details iOS V1: defer native dialog opening until the freshly rendered
// dialog is attached and the current tap event has completed.
assert.match(app, /const openStaffDetails = id =>/);
assert.match(app, /window\.requestAnimationFrame\(showDialog\)/);
assert.match(app, /dialog\.showModal\(\)/);
assert.match(styles, /\.staff-v7-dialog\{[\s\S]*?-webkit-overflow-scrolling:touch!important/);
assert.match(styles, /#appShell \.staff-v2-list-row\{[\s\S]*?touch-action:manipulation!important/);
assert.ok(html.includes("20261215-ios-focus-v36"));
assert.ok(sw.includes("yukk-pos-20261215-ios-focus-v36"));


// V4.1 visual restoration: keep the original light UI while retaining current app logic.
assert.ok(styles.includes("YUKK POS V4.1 UI restoration"));
assert.ok(styles.includes("YUKK POS Dual UI Mode V1"));
assert.doesNotMatch(styles, /YUKK POS Full Website V[345]/);
assert.ok(app.includes("cloud.functions.invoke(fnName, { body: payload })"));
assert.ok(app.includes("function dashboardPage(root)"));
assert.ok(app.includes("function applyLanguage(newLang)"));

// SVG Registry V1: all rendered icons resolve from one shared path registry.
// Automatic button icons must not maintain a second copy of SVG path data.
const svgRegistryMatch = app.match(/function svgIcon\(name, extraClass = ""\) \{\s*const paths = \{([\s\S]*?)\n\s*\};/);
assert.ok(svgRegistryMatch, "Shared SVG icon registry must be discoverable");
const svgRegistryNames = new Set(
  [...svgRegistryMatch[1].matchAll(/^\s*(?:"([^"]+)"|([A-Za-z_$][\w$]*)):\s*'/gm)]
    .map(match => match[1] || match[2])
);
const literalSvgIconCalls = [...app.matchAll(/svgIcon\(\s*["']([^"']+)["']/g)].map(match => match[1]);
for (const iconName of literalSvgIconCalls) {
  assert.ok(svgRegistryNames.has(iconName), "svgIcon call must resolve to a registered path: " + iconName);
}
for (const iconName of ["download", "view"]) {
  assert.ok(svgRegistryNames.has(iconName), "Automatic button icon must exist in the shared registry: " + iconName);
}
assert.match(app, /function createIconElement\(name, extraClass = "button-auto-icon"\)/);
const autoIconFunction = app.match(/function ensureButtonSvgIcons\(root = document\) \{([\s\S]*?)\n  \}\n  ensureButtonSvgIcons\(\);/);
assert.ok(autoIconFunction, "Automatic button icon handler must exist");
assert.doesNotMatch(autoIconFunction[1], /<path|<circle/, "Automatic button icons must not duplicate SVG path definitions");
assert.match(autoIconFunction[1], /createIconElement\(icons\.print\)/);
assert.match(autoIconFunction[1], /createIconElement\(icons\[iconName\]\)/);
assert.match(autoIconFunction[1], /createIconElement\(actionIcons\[iconName\]\)/);

// Code Safety Rule V1: duplicate function declarations are rejected.
const declaredFunctions = [...app.matchAll(/^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map(match => match[1]);
const duplicateFunctionNames = declaredFunctions.filter((name, index) => declaredFunctions.indexOf(name) !== index);
assert.deepEqual([...new Set(duplicateFunctionNames)], [], "JavaScript function declarations must not be duplicated");


// Database migration V1: verified non-destructive indexes for all three uncovered FKs.
const foreignKeyIndexMigration = read("supabase/migrations/20261214064607_add_missing_foreign_key_indexes.sql");
assert.match(foreignKeyIndexMigration, /create index if not exists pos_checkout_idempotency_branch_id_idx/i);
assert.match(foreignKeyIndexMigration, /create index if not exists pos_checkout_idempotency_sale_id_idx/i);
assert.match(foreignKeyIndexMigration, /create index if not exists admin_pos_settings_updated_by_idx/i);
assert.ok(!/drop\s+(table|column|index)|truncate|delete\s+from/i.test(foreignKeyIndexMigration), "FK optimization migration must not delete existing data or indexes");
assert.ok(!/:root(?:\[data-theme="dark"\]|:not\(\[data-theme="dark"\]\)) html body/.test(styles), "Theme selectors must not target html as a descendant of :root");


// Current asset URLs and static document IDs must remain in sync and unique.
const currentCacheVersion = "20261215-ios-focus-v36";
assert.ok(html.includes(currentCacheVersion), "HTML must use the current design cache version");
assert.ok(sw.includes("yukk-pos-" + currentCacheVersion), "Service worker cache name must match HTML");
assert.ok(sw.includes("./styles.css?v=" + currentCacheVersion) && sw.includes("./app.js?v=" + currentCacheVersion), "Service worker precache URLs must match the current asset version");
const staticHtmlIds = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
const duplicateStaticHtmlIds = staticHtmlIds.filter((id, index) => staticHtmlIds.indexOf(id) !== index);
assert.deepEqual([...new Set(duplicateStaticHtmlIds)], [], "Static HTML IDs must be unique");
for (const selector of [".category-permission-popover", ".discount-pos-popover", ".discount-preset-popover", ".current-branch-menu", ".staff-v7-dropdown", '[role="listbox"]']) {
  assert.ok(styles.includes(selector), "All custom dropdown and popover types must be included in the unified design system: " + selector);
}


// Dashboard cards V1: revenue is paid-only, date boundaries use local device time,
// stock buckets are mutually exclusive, and all six cards have explicit identities.
assert.match(app, /const localDateKey = value => \{[\s\S]*?date\.toLocaleDateString\("en-CA"\)/, "Dashboard dates must be evaluated in local device time");
assert.match(app, /const daySales = sales\.filter\(s => s\.branch_id === currentBranch[\s\S]*?localDateKey\(s\.created_at\) === today\(\)[\s\S]*?s\.payment_status !== "void"/, "Today's invoice count must use local date and exclude void sales");
assert.match(app, /const paidDaySales = daySales\.filter\(s => s\.payment_status === "paid"\)/, "Today's revenue must include only successfully paid sales");
assert.match(app, /const revenue = paidDaySales[\s\S]*?s\.currency \|\| "USD"\) === displayCurrency[\s\S]*?Number\(sale\.total \|\| 0\)/, "Today's revenue must preserve the selected currency without mixing USD and KHR");
assert.match(app, /const out = inv\.filter\(x => Number\(x\.quantity\) <= 0\)\.length/, "Zero and negative stock must be counted as out of stock");
assert.match(app, /Number\(x\.quantity\) <= 0 \? '<span class="pill out">Out<\/span>'/, "Negative stock must be labelled Out in the low-stock table");
assert.match(app, /function stat\(label, value, icon, foot, extraClass = ""\)/, "Stat cards must support explicit component identities");
for (const className of ["dashboard-stat-today-sales","dashboard-stat-orders","dashboard-stat-products","dashboard-stat-branches","dashboard-stat-low-stock","dashboard-stat-out-of-stock"]) {
  assert.ok(app.includes(className), "Dashboard card identity must exist: " + className);
}
assert.ok(styles.includes("V4.1 UI restoration"), "Original dashboard visual layer must be restored");
assert.ok(styles.includes("grid-template-columns:repeat(2,minmax(0,1fr))!important"), "Mobile dashboard cards must use a 2-column grid");
assert.ok(styles.includes("V4.1 UI restoration"), "Today's Sales card must retain the original white card design");
assert.ok(styles.includes("border-radius:24px!important"), "Dashboard cards must preserve the 24px radius");


// V4.1 clean light UI restoration: white cards, original emerald accents, 24px surfaces.
assert.ok(styles.includes("YUKK POS V4.1 UI restoration"));
assert.doesNotMatch(styles, /YUKK POS Global Page Contrast V1|Dashboard Cards V1/);
assert.ok(styles.includes("border-radius:24px!important"));
assert.ok(styles.includes("YUKK POS Dual UI Mode V1"));

/* Dual UI Mode V1: standalone detection and app-only navigation. */
assert.match(html, /display-mode.*standalone/);
assert.match(html, /navigator\.standalone===true/);
assert.match(html, /class="pwa-tabbar" id="pwaTabbar"/);
assert.match(app, /function syncAppNavigation\(\)/);
assert.match(app, /\$\("pwaTabbar"\)\.onclick/);
assert.match(styles, /YUKK POS Dual UI Mode V1/);
assert.match(styles, /env\(safe-area-inset-bottom\)/);
assert.match(manifest, /"display": "standalone"/);


// PWA App UI V2: the redesigned dashboard and shell are standalone-only.
// Browser Website UI, permissions, routing, and existing live data sources stay intact.
assert.match(html, /data-app-page="dashboard"[\s\S]*?data-app-page="pwa-explore"[\s\S]*?data-app-page="settings"/);
assert.match(html, /data-app-page="dashboard" aria-label="Dashboard"[\s\S]*?<small data-i18n="nav_dashboard">Dashboard<\/small>/, "PWA Dashboard tab must use the translated label");
assert.match(app, /if \(document\.documentElement\.classList\.contains\("yukk-pwa-app"\)\) \{[\s\S]*?const pwaRecentSales = canViewSales \? sales\.filter\(s => s\.branch_id === currentBranch\)/);
assert.match(app, /class="pwa-home"/);
assert.match(app, /class="pwa-start-section"/);
const dashboardStart = app.indexOf("function dashboardPage(root)");
const pwaDashboardStart = app.indexOf('if (document.documentElement.classList.contains("yukk-pwa-app"))', dashboardStart);
const stockTableStart = app.indexOf("function stockTable(rows)", dashboardStart);
assert.ok(pwaDashboardStart > dashboardStart && pwaDashboardStart < stockTableStart, "PWA dashboard rendering must stay inside dashboardPage scope");
assert.match(app, /const canViewSales = hasPermission\("sales\.view"\)/);
assert.match(app, /const canUsePos = hasPermission\("pos\.use"\)/);
assert.match(app, /canViewSales \? sales\.filter\(s => s\.branch_id === currentBranch\)/);
assert.match(styles, /iOS Safari: 16px editable text prevents focus zoom/);
assert.match(styles, /font-size:16px!important/);

assert.match(app, /class="panel pwa-recent-panel"/);
assert.match(app, /class="panel pwa-stock-panel"/);
assert.match(app, /data-pwa-go="pos"/);
assert.match(app, /data-pwa-go="sales"/);
assert.match(app, /root\.querySelectorAll\("\[data-pwa-go\]"\)/);
assert.match(app, /function setPage\(next\)/);
assert.match(app, /const PAGE_PERMISSION =/);
assert.match(styles, /YUKK POS PWA App UI V2 — installed app only; browser Website UI is untouched/);
assert.match(styles, /html\.yukk-pwa-app #appShell \.pwa-stats-grid/);
assert.match(styles, /html\.yukk-pwa-app \.pwa-tabbar button>span svg/);
assert.match(styles, /html\.yukk-pwa-app\[data-theme="dark"\]/);
assert.match(styles, /border-radius:24px!important/);
assert.match(sw, /yukk-pos-20261215-ios-focus-v36/);
assert.ok(html.includes("20261215-ios-focus-v36"));


// YUKK POS simple PWA icon: iOS Home Screen PNG and cross-platform SVG must match the new identity.
assert.match(html, /apple-touch-icon[^>]+assets\/yukk-pos-icon-180\.png/);
assert.match(manifest, /assets\/yukk-pos-icon-180\.png/);
assert.match(manifest, /assets\/yukk-pos-icon\.svg/);
assert.match(sw, /assets\/yukk-pos-icon-180\.png/);
assert.match(html, /assets\/yukk-pos-icon\.svg/);


// YUKK Logo Shape V1: Login and Website logo wrappers are clipped to the approved
// 25% iOS rounded-square shape; the PWA icon asset references remain unchanged.
assert.match(styles, /\.yukk-logo-wrap\s*\{[^}]*border-radius:\s*25%\s*!important[^}]*overflow:\s*hidden\s*!important/s);
assert.match(styles, /\.yukk-logo-wrap \.yukk-logo-svg\s*\{[^}]*border-radius:\s*inherit\s*!important/s);
assert.equal((html.match(/class="yukk-logo-wrap(?: large)?"/g) || []).length, 2, "Both Login and Website logo wrappers must remain present");
assert.equal((html.split('src="assets/yukk-pos-icon.svg"').length - 1), 2, "Both Website and Login must keep the original logo asset");
assert.ok(html.includes('assets/yukk-pos-icon-180.png'), "iOS Home Screen icon reference must remain present");
assert.ok(manifest.includes("assets/yukk-pos-icon-180.png"), "PWA manifest icon must remain present");


// Khmer shaping V51: use the complete local Mondulkiri family for Khmer grapheme shaping.
assert.match(styles, /@font-face\s*\{[^}]*font-family:\s*["']Mondulkiri["'][^}]*Mondulkiri-R\.ttf/s);
assert.match(styles, /@font-face\s*\{[^}]*font-family:\s*["']Mondulkiri["'][^}]*Mondulkiri-B\.ttf/s);
assert.match(styles, /html:lang\(km\)(?::not\(\[data-khmer-font="system"\]\))? body[\s\S]*?font-family:\s*"Mondulkiri",\s*-apple-system/, "Khmer graphemes must stay in one local Mondulkiri family when selected");
assert.doesNotMatch(styles, /font-family:\s*["']AKbalthom KhmerNew["']/, "Legacy partial Khmer font must not override Mondulkiri");
assert.match(styles, /line-height:\s*1\.75/);
assert.ok(sw.includes("./fonts/Mondulkiri-R.ttf") && sw.includes("./fonts/Mondulkiri-B.ttf"), "PWA must precache both Mondulkiri font weights");
assert.ok(html.includes("ios-focus-v36") && sw.includes("ios-focus-v36"), "Asset and service worker cache must use the synchronized iOS focus-zoom V36 version");
assert.match(app, /yukk_pos_khmer_font/);
assert.match(app, /data-khmer-font-value="mondulkiri"/);
assert.match(app, /data-khmer-font-value="system"/);
assert.match(app, /setKhmerFontPreference\(button\.dataset\.khmerFontValue\)/);
assert.match(styles, /html:lang\(km\)\[data-khmer-font="system"\] body/);
assert.match(styles, /font-style-options/);
assert.ok(fs.existsSync(new URL("fonts/Mondulkiri-R.ttf", root)), "Mondulkiri Regular font asset is missing");
assert.ok(fs.existsSync(new URL("fonts/Mondulkiri-B.ttf", root)), "Mondulkiri Bold font asset is missing");
assert.ok(app.includes("document.documentElement.lang = lang;"), "Language selection must update the document language for font scoping");
assert.doesNotMatch(styles, /html:lang\((?:en|zh)\) body/, "English and Chinese must retain the existing native system font stack");
assert.match(styles, /font-kerning:\s*normal/);
assert.match(app, /value\.normalize\("NFC"\)/, "Rendered Khmer text must be normalized to NFC");
assert.match(app, /new MutationObserver\(records =>/);
assert.match(app, /normalizeKhmerTextTree\(document\.body\)/, "Existing and dynamically rendered Khmer text must be normalized");
assert.match(app, /textarea,\[contenteditable="true"\]/, "Unicode normalization must not modify editable text fields");
assert.match(app, /authDiagnostic\("login-submit"\)/, "Login attempts must emit safe diagnostics");
assert.match(app, /authDiagnostic\("login-failed", \{ stage: loginStage, errorCode:/, "Login failures must record the failed stage without credentials");
assert.match(app, /authDiagnostic\("startup-initial-session", \{ hasSession:/, "PWA startup must record whether an initial persisted session exists");
assert.match(cloudClient, /hasDedicatedStorageKey: Boolean\(authOptions\.storageKey\)/, "Auth diagnostics must expose whether PWA isolation is active without exposing the key");


// PWA Native App V3: a standalone-only full-app presentation layer is loaded and precached.
const pwaAppStyles = read('pwa-app.css');
assert.match(html, /pwa-app\.css\?v=20261215-ios-focus-v36/);
assert.match(sw, /yukk-pos-20261215-ios-focus-v36/);
assert.match(sw, /\.\/pwa-app\.css/);
assert.match(pwaAppStyles, /html\.yukk-pwa-app #appShell \.sidebar/);
assert.match(pwaAppStyles, /html\.yukk-pwa-app \.pwa-tabbar/);
assert.match(pwaAppStyles, /html\.yukk-pwa-app #pageContent \.pos-layout/);
assert.match(pwaAppStyles, /Global iOS no-focus-zoom guard[\s\S]*?:focus[\s\S]*?font-size:16px!important/, "Every editable field must use the Staff & Role 16px focus behavior on mobile");
assert.match(pwaAppStyles, /html\.yukk-pwa-app\[data-theme="dark"\]/);
assert.match(pwaAppStyles, /dialog::backdrop/);
assert.match(pwaAppStyles, /^html\.yukk-pwa-app/m, "PWA styles must be scoped to installed PWA mode");
assert.doesNotMatch(pwaAppStyles, /^(?:body|#appShell|#pageContent)\s*\{/m, "PWA styles must not alter the browser Website");


// PWA V13: Home / Explore / Settings workflow navigation is standalone-only and permission-aware.
assert.match(html, /data-app-page="pwa-explore"/, "Installed PWA must expose the Explore workspace tab");
assert.match(html, /data-app-page="settings"/, "Installed PWA must expose Settings in the bottom navigation");
assert.match(app, /function pwaExplorePage\(root\)/, "PWA Explore page must be implemented");
assert.match(app, /#mainNav \.nav-link/);
assert.match(app, /data-explore-go/);
assert.match(app, /document\.documentElement\.classList\.contains\("yukk-pwa-app"\) && page === "pwa-explore"/, "Explore must only be available in installed PWA mode");
assert.match(app, /data-pwa-scan/, "PWA Home must provide a barcode scan shortcut");
assert.match(pwaAppStyles, /html\.yukk-pwa-app #pageContent \.pwa-home/);
assert.match(pwaAppStyles, /html\.yukk-pwa-app #pageContent \.pwa-explore/);
assert.match(pwaAppStyles, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
assert.doesNotMatch(pwaAppStyles, /^\.pwa-home|^\.pwa-explore/m, "V13 workspace styles must remain scoped to installed PWA mode");


// PWA V35 Soft Mint Workspace: five permission-aware workspaces and app-only styling.
assert.match(html, /data-app-page="dashboard"[\s\S]*?data-app-page="pos"[\s\S]*?data-app-page="products"[\s\S]*?data-app-page="pwa-explore"[\s\S]*?data-app-page="settings"/);
assert.match(app, /root\.querySelector\("\[data-pwa-logout\]"\)\?\.addEventListener\("click", event => logout\(event\)\.catch\(fail\)\)/);
assert.ok(svgRegistryNames.has("logout"), "PWA Settings logout icon must use the shared SVG registry");
assert.match(app, /nav_explore:\s*"ស្វែងរក"/);
assert.match(app, /nav_explore:\s*"Explore"/);
assert.match(app, /nav_explore:\s*"探索"/);
assert.match(pwaAppStyles, /YUKK POS PWA V35 — SOFT MINT WORKSPACE/);
assert.match(pwaAppStyles, /grid-template-columns:repeat\(5,minmax\(0,1fr\)\)!important/);
assert.match(pwaAppStyles, /\.pwa-settings-logout/);
assert.match(pwaAppStyles, /html\.yukk-pwa-app\[data-theme="dark"\]/);
assert.match(sw, /yukk-pos-20261215-ios-focus-v36/);
assert.ok(html.includes("20261215-ios-focus-v36"));
