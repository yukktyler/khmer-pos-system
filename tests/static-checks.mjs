import fs from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const read = (name) => fs.readFileSync(new URL(name, root), 'utf8');
const app = read('app.js');
const html = read('index.html');
const cfg = read('cloud-config.js');
const sql = read('supabase/migrations/20261209_v4_inventory_storage.sql');
const permissions = read('permissions-v2-security.sql');
const hardening = read('permissions-v3-hardening.sql');
const exchangeRates = read('supabase/migrations/20261210_v5_admin_exchange_rate_isolation.sql');

execFileSync('node', ['--check', new URL('app.js', root).pathname]);
execFileSync('node', ['--check', new URL('cloud-client.js', root).pathname]);
execFileSync('node', ['--check', new URL('cloud-config.js', root).pathname]);
execFileSync('node', ['--check', new URL('sw.js', root).pathname]);

assert.match(app, /usernameLoginEdgeFunction\s*\|\|\s*"username-login"/);
assert.match(app, /functions\.invoke\("manage-user"/);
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

const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(m => m[1]);
const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
assert.deepEqual([...new Set(duplicates)], [], 'HTML static IDs must be unique');

console.log('YUKK POS V4 static checks passed');
