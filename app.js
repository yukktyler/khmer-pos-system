(() => {
  "use strict";

  const cloud = window.YUKK_POS_CLOUD?.client;
  const cfg = window.YUKK_POS_CLOUD_CONFIG || {};
  const $ = id => document.getElementById(id);
  let exchangeRate = 4100;
  let displayCurrency = localStorage.getItem("yukk_pos_currency") === "KHR" ? "KHR" : "USD";
  const currencySymbol = () => displayCurrency === "KHR" ? "៛" : "$";
  const displayAmount = n => displayCurrency === "KHR" ? String(Math.round(Number(n || 0))) : Number(n || 0).toFixed(2);
  const fromDisplayAmount = n => Number(n || 0);
  const priceOf = p => Number(displayCurrency === "KHR" ? (p?.selling_price_khr ?? 0) : (p?.selling_price_usd ?? p?.selling_price ?? 0));
  const costOf = p => Number(displayCurrency === "KHR" ? (p?.cost_price_khr ?? 0) : (p?.cost_price_usd ?? p?.cost_price ?? 0));
  const formatMoney = (n, currency = displayCurrency) => currency === "KHR" ? "៛" + Math.round(Number(n || 0)).toLocaleString("en-US") : "$" + Number(n || 0).toFixed(2);
  const money = n => formatMoney(n);
  const dualPrice = (usd, khr) => '<span class="dual-price"><b>៛' + Math.round(Number(khr || 0)).toLocaleString("en-US") + '</b><small>$' + Number(usd || 0).toFixed(2) + '</small></span>';
  const currencyLabel = key => t(key).replace(/\(\$\)/g, "(" + currencySymbol() + ")");
  const today = () => new Date().toLocaleDateString("en-CA");

  // App State
  let lang = localStorage.getItem("yukk_pos_lang") || "km";
  let profile = null;
  let branches = [];
  let allBranches = [];
  let userBranchIds = [];
  let products = [];
  let inventory = [];
  let sales = [];
  let saleItems = [];
  let stockMovements = [];
  let expenseRecords = [];
  let customerRows = [], supplierRows = [], purchaseRows = [], returnRows = [], shiftRows = [];
  let staffList = [];
  let staffBranchMap = [];
  let userPermissionRows = [];
  let myPermissionRows = [];
  const PERMISSIONS = [["dashboard.view","Dashboard"],["pos.use","POS / Checkout"],["products.view","View Products"],["products.manage","Add / Edit Products"],["inventory.view","View Inventory"],["inventory.adjust","Adjust Stock"],["inventory.transfer","Stock Transfer"],["sales.view","Sales History"],["reports.view","Reports"],["branches.manage","Manage Branches"],["staff.manage","Manage Staff"],["settings.manage","Settings"],["finance.view","View Finance"],["finance.manage","Record Income / Expenses"],["customers.view","View Customers"],["customers.manage","Manage Customers"],["suppliers.view","View Suppliers"],["suppliers.manage","Manage Suppliers"],["purchases.view","View Purchases"],["purchases.manage","Receive Purchases"],["returns.view","View Returns"],["returns.manage","Process Returns"],["shifts.view","View Cashier Shifts"],["shifts.manage","Manage Cashier Shifts"]];
  const STAFF_PERMISSIONS = [["dashboard.view","Dashboard"],["pos.use","POS / Checkout"],["products.view","View Products"],["inventory.view","View Inventory"],["inventory.adjust","Adjust Stock"],["sales.view","Sales History"],["reports.view","Reports"],["customers.view","View Customers"],["customers.manage","Manage Customers"],["shifts.view","View Cashier Shifts"],["shifts.manage","Manage Cashier Shifts"]];
  const OWNER_PAGES = new Set(["dashboard","staff","settings"]);
  function hasPermission(key) {
    if (isOwner()) return true;
    if (key.endsWith(".view")) {
      const manageKey = key.replace(".view", ".manage");
      if (myPermissionRows.some(x => x.permission_key === manageKey && x.enabled === true)) return true;
    }
    const row = myPermissionRows.find(x => x.permission_key === key);
    if (row) return row.enabled === true;
    if (profile?.role === "admin") return key !== "finance.manage" && PERMISSIONS.some(([permission]) => permission === key);
    return profile?.role === "cashier" && ["dashboard.view","pos.use","products.view","inventory.view"].includes(key);
  }
  let currentBranch = null;
  let cart = [];
  let discountAmount = 0;
  let page = "dashboard";
  let html5QrScanner = null;
  let scanTargetMode = "pos"; // "pos" or "product"
  let activeAbaPayment = null;
  let abaPaymentPollTimer = null;

  // Persistent Light / Dark / System appearance preference.
  let themePreference = ["light","dark","system"].includes(localStorage.getItem("yukk_pos_theme")) ? localStorage.getItem("yukk_pos_theme") : "system";
  const systemThemeQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
  function applyTheme() {
    const effectiveTheme = themePreference === "system"
      ? (systemThemeQuery?.matches ? "dark" : "light")
      : themePreference;
    document.documentElement.dataset.theme = effectiveTheme;
    document.documentElement.style.colorScheme = effectiveTheme;
    document.querySelectorAll("[data-theme-value]").forEach(button => {
      const selected = button.dataset.themeValue === themePreference;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", selected ? "true" : "false");
    });
  }
  function setThemePreference(value) {
    if (!["light", "dark", "system"].includes(value)) return;
    themePreference = value;
    localStorage.setItem("yukk_pos_theme", value);
    applyTheme();
  }
  systemThemeQuery?.addEventListener?.("change", () => {
    if (themePreference === "system") applyTheme();
  });

  // Bilingual Dictionary (Khmer / English)
  const I18N = {
    km: {
      appearance: "រូបរាង", appearance_desc: "ជ្រើសរើសរូបរាងដែលអ្នកចូលចិត្ត", exchange_rate_title: "អត្រាប្តូរប្រាក់", exchange_rate_desc: "កំណត់តម្លៃរៀលសម្រាប់ 1 ដុល្លារ", exchange_rate_label: "1 USD ស្មើនឹង (KHR)", save_exchange_rate: "រក្សាទុកអត្រាប្តូរប្រាក់", exchange_rate_saved: "បានរក្សាទុកអត្រាប្តូរប្រាក់", exchange_rate_example: "ឧទាហរណ៍៖ កំណត់អត្រារៀលសម្រាប់ 1 USD", exchange_rate_owner_notice: "Admin នីមួយៗកំណត់អត្រាប្តូរប្រាក់ដោយឡែកពីគ្នា", exchange_rate_readonly: "អត្រាប្តូរប្រាក់តាម Admin ដែលគ្រប់គ្រងគណនីនេះ", theme_light: "ភ្លឺ", theme_dark: "ងងឹត", theme_system: "តាមប្រព័ន្ធ",
      login_title: "ចូលប្រើប្រព័ន្ធ",
      login_sub: "ចូលប្រើដោយប្រើគណនី YUKK POS Cloud របស់អ្នក",
      email_label: "អ៊ីមែល Owner / Username បុគ្គលិក",
      username_label: "ឈ្មោះអ្នកប្រើប្រាស់ (Username)",
      password_label: "ពាក្យសម្ងាត់ / Password",
      sign_in_btn: "ចូលប្រើប្រព័ន្ធ / Sign In",
      login_note: "Owner ចូលដោយ Email។ Admin និង Staff ចូលដោយ Username។",
      current_branch: "សាខាបច្ចុប្បន្ន",
      nav_dashboard: "ផ្ទាំងគ្រប់គ្រង",
      nav_pos: "លក់ទំនិញ (POS)",
      nav_products: "មុខទំនិញ",
      nav_inventory: "គ្រប់គ្រងស្តុក",
      nav_sales: "ប្រវត្តិលក់",
      nav_reports: "របាយការណ៍",
      nav_branches: "សាខាហាង",
      nav_staff: "បុគ្គលិក & សិទ្ធិ",
      nav_settings: "ការកំណត់",
      cloud_online: "ភ្ជាប់ Cloud",
      loading_data: "កំពុងទាញយកទិន្នន័យ...",
      prod_name: "ឈ្មោះទំនិញ",
      prod_sku: "បាកូដ / SKU",
      prod_cat: "ប្រភេទទំនិញ",
      prod_cost: "តម្លៃដើម ($)",
      prod_price: "តម្លៃលក់ ($)",
      prod_stock: "ចំនួនស្តុក",
      prod_min: "ស្តុកអប្បបរមា",
      prod_branch: "សាខា",
      cancel: "បោះបង់",
      save: "រក្សាទុក",
      close: "បិទ",
      scan_barcode_title: "ស្កេនបាកូដទំនិញ",
      scan_hint: "ដាក់បាកូដឱ្យចំកាមេរ៉ា ឬប្រើម៉ាស៊ីនស្កេន USB/Bluetooth ដោយផ្ទាល់។",
      add_staff_title: "បង្កើតគណនីបុគ្គលិកថ្មី",
      staff_fullname: "ឈ្មោះពេញ",
      staff_role: "តួនាទី (Role)",
      assign_branches: "ជ្រើសរើសសាខាដែលអាចប្រើបាន",
      create_account_btn: "បង្កើតគណនី",
      receipt_title: "វិក្កយបត្រលក់ទំនិញ",
      print_receipt: "បោះពុម្ពវិក្កយបត្រ",
      today_sales: "ចំណូលលក់ថ្ងៃនេះ",
      orders_today: "វិក្កយបត្រថ្ងៃនេះ",
      active_products: "មុខទំនិញសកម្ម",
      accessible_branches: "សាខាដែលអាចប្រើ",
      low_stock: "ទំនិញជិតអស់ស្តុក",
      out_of_stock: "ទំនិញអស់ស្តុក",
      inv_alerts: "ការជូនដំណឹងស្តុកទាប",
      recent_tx: "ប្រតិបត្តិការថ្មីៗ",
      view_all: "មើលទាំងអស់",
      add_product_btn: "បន្ថែមទំនិញ",
      scan_btn: "ស្កេនបាកូដ",
      current_order: "បញ្ជីកុម្ម៉ង់បច្ចុប្បន្ន",
      clear_cart: "សម្អាត",
      discount_label: "បញ្ចុះតម្លៃ ($)",
      subtotal_label: "សរុបរង",
      total_label: "សរុបត្រូវបង់",
      payment_method: "វិធីសាស្ត្រទូទាត់",
      complete_sale: "បញ្ចប់ការលក់ & ចេញវិក្កយបត្រ",
      cart_empty: "មិនទាន់មានទំនិញក្នុងកន្ត្រកទេ",
      no_data: "មិនមានទិន្នន័យទេ",
      staff_only_notice: "គណនី Staff អាចប្រើមុខងារលក់ (POS) និងមើលស្តុកតាមសាខាដែលបានកំណត់ប៉ុណ្ណោះ។"
    },
    en: {
      appearance: "Appearance", appearance_desc: "Choose your preferred appearance", exchange_rate_title: "Exchange Rate", exchange_rate_desc: "Set how many Khmer riel equal one US dollar", exchange_rate_label: "1 USD equals (KHR)", save_exchange_rate: "Save Exchange Rate", exchange_rate_saved: "Exchange rate saved", exchange_rate_example: "Example: Set the KHR rate for 1 USD", exchange_rate_owner_notice: "Each Admin manages a separate exchange rate.", exchange_rate_readonly: "Exchange rate set by your managing Admin.", theme_light: "Light", theme_dark: "Dark", theme_system: "System",
      login_title: "System Sign In",
      login_sub: "Sign in with your YUKK POS Cloud account",
      email_label: "Owner Email / Staff Username",
      username_label: "Username",
      password_label: "Password",
      sign_in_btn: "Sign In",
      login_note: "Owner signs in with email. Admin and Staff sign in with username.",
      current_branch: "Current Branch",
      nav_dashboard: "Dashboard",
      nav_pos: "POS / Checkout",
      nav_products: "Products",
      nav_inventory: "Inventory",
      nav_sales: "Sales History",
      nav_reports: "Reports",
      nav_branches: "Branches",
      nav_staff: "Staff & Roles",
      nav_settings: "Settings",
      cloud_online: "CLOUD",
      loading_data: "Loading cloud data...",
      prod_name: "Product Name",
      prod_sku: "Barcode / SKU",
      prod_cat: "Category",
      prod_cost: "Cost Price ($)",
      prod_price: "Selling Price ($)",
      prod_stock: "Stock Quantity",
      prod_min: "Minimum Stock",
      prod_branch: "Target Branch",
      cancel: "Cancel",
      save: "Save",
      close: "Close",
      scan_barcode_title: "Scan Product Barcode",
      scan_hint: "Point camera at barcode or use a USB/Bluetooth barcode scanner.",
      add_staff_title: "Create New Staff / Admin Account",
      staff_fullname: "Full Name",
      staff_role: "Account Role",
      assign_branches: "Assigned Branches",
      create_account_btn: "Create Account",
      receipt_title: "Sales Receipt",
      print_receipt: "Print Receipt",
      today_sales: "Today's Sales",
      orders_today: "Orders Today",
      active_products: "Active Products",
      accessible_branches: "Accessible Branches",
      low_stock: "Low Stock",
      out_of_stock: "Out of Stock",
      inv_alerts: "Low Stock Alerts",
      recent_tx: "Recent Transactions",
      view_all: "View All",
      add_product_btn: "Add Product",
      scan_btn: "Scan Barcode",
      current_order: "Current Order",
      clear_cart: "Clear",
      discount_label: "Discount ($)",
      subtotal_label: "Subtotal",
      total_label: "Grand Total",
      payment_method: "Payment Method",
      complete_sale: "Complete Sale & Receipt",
      cart_empty: "Cart is empty",
      no_data: "No records found",
      staff_only_notice: "Staff accounts can process POS sales and view inventory for assigned branches."
    }
  };


  function svgIcon(name, extraClass = "") {
    const paths = {
      trend: '<path d="M3 17 9 11l4 4L21 7"/><path d="M15 7h6v6"/>',
      cart: '<path d="M3 3h2l2.2 11.2a2 2 0 0 0 2 1.6h8.9a2 2 0 0 0 1.9-1.4L22 8H6"/><circle cx="10" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/>',
      basket: '<path d="M2.5 3.5h2l2.4 12h12.2l3-9H6"/><path d="M7.5 9h13.2M8.2 12.5h11.1M11 6.5l1 9m4-9-.3 9"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/>',
      more: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
      pause: '<path d="M8 5h3v14H8zM15 5h3v14h-3z"/>',
      play: '<path d="M8 5v14l11-7-11-7Z"/>',
      shield: '<path d="M12 3 20 6v5c0 5-3.4 8.2-8 10-4.6-1.8-8-5-8-10V6l8-3Z"/><path d="m9 12 2 2 4-4"/>',
      box: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 8 9 5 9-5M3 13l9 5 9-5M3 8v9l9 5 9-5V8"/>',
      store: '<path d="M3 21V8l9-5 9 5v13M3 10h18M8 21v-7h8v7"/>',
      alert: '<path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5m0 3h.01"/>',
      ban: '<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>',
      scan: '<path d="M4 7V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v2M4 17v2a1 1 0 0 0 1 1h3m8 0h3a1 1 0 0 0 1-1v-2"/><path d="M7 12h10"/>',
      close: '<path d="m6 6 12 12M18 6 6 18"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      trash: '<path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/>'
    };
    return `<svg class="ui-icon ${extraClass}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name] || paths.box}</svg>`;
  }

  function t(key) {
    return I18N[lang]?.[key] || I18N.en[key] || key;
  }

  function applyCurrency() {
    document.querySelectorAll("[data-currency]").forEach(button => {
      const selected = button.dataset.currency === displayCurrency;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", selected ? "true" : "false");
    });
    const step = displayCurrency === "KHR" ? "1" : "0.01";
    ["pCostUsd", "pPriceUsd", "pCostKhr", "pPriceKhr"].forEach(id => { if ($(id)) $(id).step = id.endsWith("Khr") ? "1" : "0.01"; });
    if ($("cartDiscount")) $("cartDiscount").step = step;
  }

  function setDisplayCurrency(next) {
    if (!["USD", "KHR"].includes(next) || next === displayCurrency) return;
    displayCurrency = next;
    localStorage.setItem("yukk_pos_currency", displayCurrency);
    applyCurrency();
    if (profile) render();
  }

  function applyLanguage(newLang) {
    lang = newLang;
    localStorage.setItem("yukk_pos_lang", lang);
    document.querySelectorAll("[data-i18n]").forEach(el => {
      const k = el.getAttribute("data-i18n");
      if (I18N[lang]?.[k]) el.textContent = I18N[lang][k];
    });
    document.querySelectorAll(".lang-btn, .lang-chip").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.lang === lang);
    });
    applyCurrency();
    if (profile) {
      updatePageHeader();
      render();
    }
  }

  // Role Helpers
  function isOwner() { return profile?.role === "owner"; }
  function isAdminOrOwner() { return profile?.role === "owner" || profile?.role === "admin"; }

  function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 3000);
  }

  function fail(error) {
    console.error(error);
    toast(error?.message || (lang === "km" ? "មានបញ្ហា សូមព្យាយាមម្ដងទៀត" : "An error occurred"));
  }

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function branchName(id = currentBranch) {
    return branches.find(b => b.id === id)?.name || "Branch";
  }

  function branchInventory() {
    return inventory.filter(x => x.branch_id === currentBranch);
  }

  function qty(productId) {
    return Number(branchInventory().find(x => x.product_id === productId)?.quantity || 0);
  }

  function activeProducts() {
    return products.filter(p => p.is_active);
  }


  function exportCsv(filename, rows) {
    if (!rows.length) return toast(lang === "km" ? "គ្មានទិន្នន័យសម្រាប់ Export" : "No data to export");
    const csv = rows.map(row => row.map(value => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }

  async function logActivity(action, entity = "app", metadata = {}) {
    try {
      const { error } = await cloud.rpc("yukk_log_activity", {
        p_action: action, p_entity: entity, p_entity_id: null, p_metadata: metadata
      });
      if (error) console.warn("Activity log unavailable:", error.message);
    } catch (error) { console.warn("Activity log unavailable:", error); }
  }

  function parseCsv(text) {
    const rows = []; let row = [], value = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i], n = text[i + 1];
      if (quoted) {
        if (c === '"' && n === '"') { value += '"'; i++; }
        else if (c === '"') quoted = false;
        else value += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(value); value = ""; }
      else if (c.charCodeAt(0) === 10) { row.push(value.replace(/\r$/, "")); rows.push(row); row = []; value = ""; }
      else value += c;
    }
    if (value.length || row.length) { row.push(value.replace(/\r$/, "")); rows.push(row); }
    return rows.filter(r => r.some(v => String(v).trim()));
  }

  async function uploadProductImage(productId) {
    const file = $("pImage")?.files?.[0];
    if (!file) return null;
    if (!file.type.startsWith("image/")) throw new Error("Please choose an image file");
    if (file.size > 8 * 1024 * 1024) throw new Error("Image must be 8 MB or smaller");
    const image = await new Promise((resolve, reject) => {
      const img = new Image(); img.onload = () => resolve(img); img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const sx = Math.floor((image.naturalWidth - side) / 2), sy = Math.floor((image.naturalHeight - side) / 2);
    const canvas = document.createElement("canvas"); canvas.width = 800; canvas.height = 800;
    canvas.getContext("2d").drawImage(image, sx, sy, side, side, 0, 0, 800, 800);
    URL.revokeObjectURL(image.src);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) throw new Error("Could not process image");
    const path = `${productId}/${Date.now()}.jpg`;
    const { error: uploadError } = await cloud.storage.from("product-images").upload(path, blob, { contentType: "image/jpeg", upsert: true });
    if (uploadError) throw uploadError;
    const { data } = cloud.storage.from("product-images").getPublicUrl(path);
    const { error: updateError } = await cloud.rpc("admin_set_product_image", { p_product_id: productId, p_image_path: path, p_image_url: data.publicUrl });
    if (updateError) throw updateError;
    return data.publicUrl;
  }

  function printBarcodeLabel(product) {
    const win = window.open("", "_blank", "width=500,height=350");
    if (!win) return toast("Allow pop-ups to print barcode labels");
    const safeName = esc(product.name), safeSku = esc(product.sku);
    win.document.write(`<!doctype html><html><head><title>Barcode Label</title><style>@page{size:50mm 30mm;margin:2mm}body{font-family:Arial;text-align:center;margin:0}.name{font-size:11pt;font-weight:bold;white-space:nowrap;overflow:hidden}.sku{font-size:9pt;margin-top:2mm}svg{width:44mm;height:12mm}</style></head><body><div class="name">${safeName}</div><svg id="barcode"></svg><div class="sku">${safeSku}</div><script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js"><\/script><script>JsBarcode('#barcode', ${JSON.stringify(product.sku)}, {format:'CODE128',displayValue:false,margin:0});window.onload=()=>window.print();<\/script></body></html>`);
    win.document.close();
  }

  function heldOrdersKey() {
    return `yukk_pos_held_${profile?.id || "guest"}_${currentBranch || "none"}`;
  }

  function getHeldOrders() {
    try { return JSON.parse(localStorage.getItem(heldOrdersKey()) || "[]"); }
    catch { return []; }
  }

  function saveHeldOrder() {
    if (!cart.length) return toast(t("cart_empty"));
    const held = getHeldOrders();
    held.unshift({ id: crypto.randomUUID(), created_at: new Date().toISOString(), cart: cart.map(x => ({...x})), discount: discountAmount });
    localStorage.setItem(heldOrdersKey(), JSON.stringify(held.slice(0, 30)));
    cart = []; discountAmount = 0; drawCart();
    toast(lang === "km" ? "បានរក្សាទុក Order រង់ចាំ" : "Order held");
  }

  function resumeHeldOrder() {
    const held = getHeldOrders();
    if (!held.length) return toast(lang === "km" ? "គ្មាន Order រង់ចាំទេ" : "No held orders");
    const item = held.shift();
    localStorage.setItem(heldOrdersKey(), JSON.stringify(held));
    cart = item.cart || []; discountAmount = Number(item.discount || 0);
    drawCart();
    const discount = $("cartDiscount"); if (discount) discount.value = discountAmount;
    toast(lang === "km" ? "បានបន្ត Order" : "Order resumed");
  }

  // Data Loading with Branch Security Enforcement
  async function loadCore() {
    const [bRes, ubRes] = await Promise.all([
      cloud.from("branches").select("id,name,address,phone,is_active").order("name"),
      cloud.from("user_branches").select("branch_id").eq("user_id", profile.id)
    ]);
    for (const r of [bRes, ubRes]) {
      if (r.error) throw r.error;
    }

    allBranches = bRes.data || [];
    userBranchIds = (ubRes.data || []).map(x => x.branch_id);

    // Branch access is tenant-scoped: Admin sees only owned branches,
    // Staff sees only assigned branches, and Owner sees no Admin branches.
    branches = allBranches.filter(b => b.is_active && userBranchIds.includes(b.id));

    const allowedBranchIds = branches.map(b => b.id);
    if (allowedBranchIds.length === 0) {
      currentBranch = null;
      $("branchSelect").innerHTML = "";
      products = []; inventory = []; sales = [];
      return;
    }
    const productColumns = hasPermission("finance.view")
      ? "id,name,sku,category,cost_price,selling_price,cost_price_usd,cost_price_khr,selling_price_usd,selling_price_khr,min_stock,is_active,image_path,image_url"
      : "id,name,sku,category,selling_price,selling_price_usd,selling_price_khr,min_stock,is_active,image_path,image_url";
    const inventoryProductColumns = hasPermission("finance.view")
      ? "name,sku,selling_price,cost_price,cost_price_usd,cost_price_khr,selling_price_usd,selling_price_khr,min_stock"
      : "name,sku,selling_price,selling_price_usd,selling_price_khr,min_stock";
    const [pRes, iRes, sRes, mRes, eRes] = await Promise.all([
      cloud.from("products").select(productColumns).eq("is_active", true).order("name"),
      allowedBranchIds.length
        ? cloud.from("branch_inventory").select(`branch_id,product_id,quantity,products(${inventoryProductColumns})`).in("branch_id", allowedBranchIds).order("updated_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      allowedBranchIds.length && (hasPermission("sales.view") || hasPermission("reports.view"))
        ? cloud.from("sales").select("id,invoice_no,branch_id,subtotal,discount,total,currency,payment_method,payment_status,created_at").in("branch_id", allowedBranchIds).order("created_at", { ascending: false }).limit(400)
        : Promise.resolve({ data: [], error: null }),
      allowedBranchIds.length
        ? cloud.from("stock_movements").select("id,branch_id,product_id,movement_type,quantity_delta,reference,created_at").in("branch_id", allowedBranchIds).order("created_at", { ascending: false }).limit(500)
        : Promise.resolve({ data: [], error: null }),
      allowedBranchIds.length && (hasPermission("reports.view") || hasPermission("finance.view") || hasPermission("finance.manage"))
        ? cloud.from("expense_records").select("id,branch_id,entry_type,category,description,amount,currency,payment_method,created_at,created_by").in("branch_id", allowedBranchIds).order("created_at", { ascending: false }).limit(1000)
        : Promise.resolve({ data: [], error: null })
    ]);
    for (const r of [pRes, iRes, sRes]) {
      if (r.error) throw r.error;
    }

    products = pRes.data || [];
    inventory = iRes.data || [];
    sales = sRes.data || [];
    stockMovements = mRes.error ? [] : (mRes.data || []);
    expenseRecords = eRes.error ? [] : (eRes.data || []);

    if (!currentBranch || !branches.some(x => x.id === currentBranch)) {
      currentBranch = branches[0]?.id || null;
    }

    $("branchSelect").innerHTML = branches.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
    $("branchSelect").value = currentBranch || "";
  }

  async function loadSaleItems() {
    if (!sales.length) { saleItems = []; return; }
    const ids = sales.map(s => s.id);
    const columns = hasPermission("finance.view") ? "id,sale_id,product_id,product_name,quantity,unit_price,unit_cost" : "id,sale_id,product_id,product_name,quantity,unit_price";
    const { data, error } = await cloud.from("sale_items").select(columns).in("sale_id", ids);
    if (error) throw error;
    saleItems = data || [];
  }

  async function loadStaffData() {
    if (!isAdminOrOwner()) return;
    const [profRes, ubAllRes, permRes] = await Promise.all([
      cloud.from("profiles").select("id,full_name,username,role,is_active,created_at").order("created_at", { ascending: false }),
      cloud.from("user_branches").select("user_id,branch_id"),
      cloud.from("user_permissions").select("user_id,permission_key,enabled")
    ]);
    if (profRes.error) throw profRes.error;
    if (ubAllRes.error) throw ubAllRes.error;
    if (permRes.error) throw permRes.error;
    staffList = profRes.data || [];
    staffBranchMap = ubAllRes.data || [];
    userPermissionRows = permRes.data || [];
    if (isOwner()) {
      // Owner manages Admin accounts only. Staff belongs exclusively to its Admin tenant.
      staffList = staffList.filter(user => user.role === "admin");
      staffBranchMap = [];
    } else {
      const myBranches = new Set(staffBranchMap.filter(x => x.user_id === profile.id).map(x => x.branch_id));
      staffList = staffList.filter(user => {
        if (user.role !== "cashier") return false;
        const assigned = staffBranchMap.filter(x => x.user_id === user.id).map(x => x.branch_id);
        return assigned.length > 0 && assigned.every(id => myBranches.has(id));
      });
    }
    const visibleStaffIds = new Set(staffList.map(user => user.id));
    userPermissionRows = userPermissionRows.filter(row => visibleStaffIds.has(row.user_id));
  }

  function stat(label, value, icon, foot) {
    return `<div class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${svgIcon(icon)}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></div>`;
  }

  function updatePageHeader() {
    const titles = {
      dashboard: t("nav_dashboard"),
      pos: t("nav_pos"),
      products: t("nav_products"),
      inventory: t("nav_inventory"),
      sales: t("nav_sales"),
      reports: t("nav_reports"),
      branches: t("nav_branches"),
      staff: t("nav_staff"),
      settings: t("nav_settings"), customers:"Customers", suppliers:"Suppliers", purchases:"Purchases", returns:"Sales Returns", shifts:"Cashier Shifts"
    };
    $("pageTitle").textContent = titles[page] || "Dashboard";
  }

  function setPage(next) {
    if (isOwner() && !OWNER_PAGES.has(next)) return toast(lang === "km" ? "Owner មិនអាចចូលមើលទិន្នន័យ Branch របស់ Admin បានទេ" : "Owner cannot access Admin business pages");
    const pagePermission = { dashboard:"dashboard.view", pos:"pos.use", products:"products.view", inventory:"inventory.view", sales:"sales.view", reports:"reports.view", branches:"branches.manage", staff:"staff.manage", settings:"settings.manage", customers:"customers.view", suppliers:"suppliers.view", purchases:"purchases.view", returns:"returns.view", shifts:"shifts.view" };
    if (pagePermission[next] && !hasPermission(pagePermission[next])) return toast(lang === "km" ? "អ្នកមិនមានសិទ្ធិប្រើមុខងារនេះទេ" : "You do not have permission to access this page");
    page = next;
    document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.page === page));
    updatePageHeader();
    $("sidebar").classList.remove("open");
    render();
  }

  function render() {
    const root = $("pageContent");
    const pages = {
      dashboard: dashboardPage,
      pos: posPage,
      products: productsPage,
      inventory: inventoryPage,
      sales: salesPage,
      reports: reportsPage,
      branches: branchesPage,
      staff: staffPage,
      settings: settingsPage,
      customers: customersPage,
      suppliers: suppliersPage,
      purchases: purchasesPage,
      returns: returnsPage,
      shifts: shiftsPage
    };
    const pagePermission = { dashboard:"dashboard.view", pos:"pos.use", products:"products.view", inventory:"inventory.view", sales:"sales.view", reports:"reports.view", branches:"branches.manage", staff:"staff.manage", settings:"settings.manage", customers:"customers.view", suppliers:"suppliers.view", purchases:"purchases.view", returns:"returns.view", shifts:"shifts.view" };
    if (isOwner() && !OWNER_PAGES.has(page)) { root.innerHTML = `<div class="notice">${lang === "km" ? "Owner មិនអាចមើល ឬប្រើទិន្នន័យអាជីវកម្ម/Branch របស់ Admin បានទេ។" : "Owner cannot view or use Admin business or branch data."}</div>`; return; }
    if (page === "no-access") { root.innerHTML = `<div class="notice">${lang === "km" ? "Owner មិនទាន់បើក Permission ឱ្យគណនីនេះទេ។ សូមទាក់ទង Owner។" : "No permissions have been enabled for this account. Please contact the Owner."}</div>`; return; }
    if (pagePermission[page] && !hasPermission(pagePermission[page])) { root.innerHTML = `<div class="notice">${lang === "km" ? "អ្នកមិនមានសិទ្ធិប្រើមុខងារនេះទេ" : "You do not have permission to access this page."}</div>`; return; }
    (pages[page] || dashboardPage)(root);
  }

  // 1. DASHBOARD PAGE
  function dashboardPage(root) {
    if (isOwner()) {
      const admins = staffList.filter(user => user.role === "admin");
      root.innerHTML = `<div class="stats-grid">${stat(lang === "km" ? "ចំនួន Admin" : "Admin Accounts", admins.length, "users", "Business accounts")}${stat(lang === "km" ? "Admin សកម្ម" : "Active Admins", admins.filter(user => user.is_active).length, "shield", "Currently active")}${stat(lang === "km" ? "សិទ្ធិគ្រប់គ្រង" : "Access Scope", lang === "km" ? "Admin ប៉ុណ្ណោះ" : "Admins only", "shield", "Staff is managed by each Admin")}</div><div class="panel"><h2>${lang === "km" ? "ការគ្រប់គ្រងប្រព័ន្ធ" : "System Administration"}</h2><p class="muted">${lang === "km" ? "Owner អាចគ្រប់គ្រងតែគណនី Admin ប៉ុណ្ណោះ។ Staff និង Branch របស់ Admin នីមួយៗត្រូវបានបំបែកដាច់ដោយឡែក។" : "Owner manages Admin accounts only. Each Admin exclusively manages their own Staff and branches."}</p><button class="btn primary" id="ownerOpenStaff">${lang === "km" ? "គ្រប់គ្រង Admin" : "Manage Admins"}</button></div>`;
      $("ownerOpenStaff").onclick = () => setPage("staff");
      return;
    }
    const inv = branchInventory();
    const daySales = sales.filter(s => s.branch_id === currentBranch && s.created_at.slice(0, 10) === today() && s.payment_status !== "void");
    const revenue = daySales.filter(s => (s.currency || "USD") === displayCurrency).reduce((a, s) => a + Number(s.total), 0);
    const low = inv.filter(x => Number(x.quantity) > 0 && Number(x.quantity) <= Number(x.products?.min_stock || 0)).length;
    const out = inv.filter(x => Number(x.quantity) === 0).length;

    root.innerHTML = `
      <div class="stats-grid">
        ${stat(t("today_sales"), formatMoney(revenue, displayCurrency), "trend", esc(branchName()))}
        ${stat(t("orders_today"), daySales.length, "cart", today())}
        ${stat(t("active_products"), activeProducts().length, "box", "Catalog")}
        ${stat(t("accessible_branches"), branches.length, "store", profile.role.toUpperCase())}
        ${stat(t("low_stock"), low, "alert", "Needs reorder")}
        ${stat(t("out_of_stock"), out, "ban", "Zero stock")}
      </div>
      <div class="panel">
        <div class="section-row"><h2>${t("inv_alerts")}</h2><span class="muted">${esc(branchName())}</span></div>
        ${stockTable(inv.filter(x => Number(x.quantity) <= Number(x.products?.min_stock || 0)))}
      </div>
      <div class="panel dashboard-recent-panel">
        <div class="section-row"><h2>${t("recent_tx")}</h2><button class="btn ghost" data-go="sales">${t("view_all")}</button></div>
        ${recentSales(sales.filter(s => s.branch_id === currentBranch).slice(0, 6))}
      </div>
    `;
    root.querySelector("[data-go]")?.addEventListener("click", () => setPage("sales"));
  }

  function stockTable(rows) {
    return `<div class="table-wrap"><table class="data-table"><thead><tr><th>PRODUCT</th><th>BARCODE / SKU</th><th>STOCK</th><th>MIN</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>${
      rows.map(x => `<tr><td><b>${esc(x.products?.name || "")}</b></td><td>${esc(x.products?.sku || "")}</td><td><b>${x.quantity}</b></td><td>${x.products?.min_stock ?? 0}</td><td>${Number(x.quantity) === 0 ? '<span class="pill out">Out</span>' : '<span class="pill low">Low</span>'}</td></tr>`).join("") ||
      `<tr><td colspan="${profile?.role === "admin" ? 7 : 6}" class="empty">${t("no_data")}</td></tr>`
    }</tbody></table></div>`;
  }

  function recentSales(rows) {
    return rows.map(s => `<div class="activity"><div><b>${esc(s.invoice_no)}</b><span class="muted">${new Date(s.created_at).toLocaleString()} · ${esc(s.payment_method)}</span></div><strong>${formatMoney(s.total, s.currency || "USD")}</strong></div>`).join("") || `<div class="empty">${t("no_data")}</div>`;
  }

  // 2. POS & BARCODE SCANNER PAGE
  function posPage(root) {
    root.innerHTML = `
      <div class="pos-layout">
        <div>
          <div class="barcode-bar">
            <input id="barcodeInput" placeholder="${lang === "km" ? "ស្កេនបាកូដ ឬវាយ SKU រួចចុច Enter..." : "Scan barcode or enter SKU & press Enter..."}" autofocus>
            <button type="button" class="btn outline" id="openPosScanner">${t("scan_btn")}</button>
          </div>
          <div class="toolbar pos-toolbar">
            <input id="posSearch" placeholder="${lang === "km" ? "ស្វែងរកឈ្មោះទំនិញ ឬប្រភេទ..." : "Filter by product name or category..."}">
            <button type="button" class="pos-cart-toggle" id="toggleCurrentOrder" aria-label="Show Current Order" aria-expanded="false" title="Current Order">
              ${svgIcon("basket")}
              <span class="pos-cart-count" id="posCartCount">0</span>
            </button>
          </div>
          <div id="posProducts" class="product-grid"></div>
        </div>

        <div class="panel cart-panel is-hidden">
          <div class="section-row">
            <h2>${t("current_order")}</h2>
            <div class="row-actions"><button type="button" class="mini current-order-action hold" id="holdCart"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h3v14H8zM15 5h3v14h-3z"/></svg><span>Hold</span></button><button type="button" class="mini current-order-action resume" id="resumeCart"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7-11-7Z"/></svg><span>Resume</span></button><button type="button" class="mini current-order-action clear" id="clearCart"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg><span>${t("clear_cart")}</span></button></div>
          </div>
          <div id="cartLines"></div>
          ${hasPermission("customers.view") ? `<label class="field-label" for="posCustomer">Customer (optional)</label><select id="posCustomer" style="width:100%"><option value="">Walk-in Customer</option></select>` : ""}\n          <div class="discount-row">
            <span class="muted">${currencyLabel("discount_label")}</span>
            <input id="cartDiscount" type="number" min="0" step="${displayCurrency === "KHR" ? "1" : "0.01"}" value="${displayAmount(discountAmount)}">
          </div>
          <div id="cartTotals"></div>
          <label class="field-label">${t("payment_method")}</label>
          <select id="payMethod" style="width:100%">
            <option value="cash">Cash (សាច់ប្រាក់)</option>
            <option value="khqr">KHQR / Bakong</option>
            <option value="aba payway">ABA PayWay</option>
            <option value="bank transfer">Bank Transfer</option>
            <option value="card">Card</option>
          </select>
          <button class="btn primary full" id="checkoutBtn">${t("complete_sale")}</button>
        </div>
      </div>
    `;

    const drawProducts = () => {
      const q = $("posSearch").value.toLowerCase();
      const filtered = activeProducts().filter(p => (p.name + p.sku + p.category).toLowerCase().includes(q));
      $("posProducts").innerHTML = filtered.map(p => {
        const stock = qty(p.id);
        return `
          <button class="product-tile pos-product-card" data-add="${p.id}" ${stock <= 0 ? "disabled" : ""}>
            <span class="tile-image">${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">` : svgIcon("box")}</span>
            <span class="tile-info">
              <b>${esc(p.name)}</b>
              <small>Barcode / SKU: ${esc(p.sku || "—")}</small>
            </span>
            <strong class="pos-product-price">${money(priceOf(p))}</strong>
            <span class="pos-stock-line"><small>Stock</small><span class="pill ${stock <= 0 ? "out" : stock <= p.min_stock ? "low" : ""}">${stock}</span></span>
          </button>
        `;
      }).join("") || `<div class="empty">${t("no_data")}</div>`;
    };

    if (hasPermission("customers.view")) { cloud.from("customers").select("id,name,phone").eq("branch_id",currentBranch).order("name").then(({data,error}) => { if (!error && $("posCustomer")) $("posCustomer").innerHTML = `<option value="">Walk-in Customer</option>` + (data||[]).map(c=>`<option value="${c.id}">${esc(c.name)}${c.phone ? " · "+esc(c.phone) : ""}</option>`).join(""); }); }
    drawProducts();
    $("posSearch").oninput = drawProducts;

    // Hardware Barcode Scanner / Enter key support
    $("barcodeInput").addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        const code = $("barcodeInput").value.trim();
        if (code) {
          addProductByBarcode(code);
          $("barcodeInput").value = "";
        }
      }
    });

    $("openPosScanner").onclick = () => startBarcodeScanner("pos");
    $("toggleCurrentOrder").onclick = () => {
      const panel = document.querySelector(".cart-panel");
      const isOpening = panel.classList.contains("is-hidden");
      panel.classList.toggle("is-hidden", !isOpening);
      document.querySelector(".pos-layout")?.classList.toggle("current-order-open", isOpening);
      $("toggleCurrentOrder").setAttribute("aria-expanded", String(isOpening));
      $("toggleCurrentOrder").setAttribute("aria-label", isOpening ? "Hide Current Order" : "Show Current Order");
      $("toggleCurrentOrder").classList.toggle("active", isOpening);
    };

    $("posProducts").onclick = e => {
      const id = e.target.closest("[data-add]")?.dataset.add;
      if (id) addToCart(id);
    };

    $("cartDiscount").oninput = () => {
      discountAmount = Math.max(0, fromDisplayAmount($("cartDiscount").value));
      drawCart();
    };

    $("clearCart").onclick = () => { cart = []; discountAmount = 0; $("cartDiscount").value = 0; drawCart(); };
    $("holdCart").onclick = saveHeldOrder;
    $("resumeCart").onclick = resumeHeldOrder;
    $("checkoutBtn").onclick = () => checkout().catch(fail);
    drawCart();
  }

  function addProductByBarcode(code) {
    const clean = code.trim().toLowerCase();
    const match = activeProducts().find(p => p.sku.toLowerCase() === clean);
    if (!match) {
      toast(lang === "km" ? `រកមិនឃើញបាកូដ: ${code}` : `Barcode not found: ${code}`);
      return false;
    }
    addToCart(match.id);
    toast(`+1 ${match.name}`);
    return true;
  }

  function addToCart(productId) {
    const p = products.find(x => x.id === productId);
    if (!p) return;
    const available = qty(productId);
    const line = cart.find(x => x.id === productId);
    if ((line?.quantity || 0) + 1 > available) {
      return toast(lang === "km" ? "ស្តុកមិនគ្រប់គ្រាន់ទេ!" : "Insufficient stock!");
    }
    if (line) line.quantity++;
    else cart.push({ id: productId, quantity: 1 });
    drawCart();
  }

  function drawCart() {
    const lines = $("cartLines");
    if (!lines) return;
    const countBadge = $("posCartCount");
    if (countBadge) countBadge.textContent = String(cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0));
    lines.innerHTML = cart.map(c => {
      const p = products.find(x => x.id === c.id);
      return `
        <div class="cart-line">
          <div class="cart-item-info">
            <b class="cart-item-name">${esc(p.name)}</b>
            <div class="cart-item-unit-price">${money(priceOf(p))}</div>
          </div>
          <div class="cart-item-summary">
            <b class="cart-item-total">${money(priceOf(p) * c.quantity)}</b>
            <div class="qty-control cart-item-actions">
              <button type="button" aria-label="Decrease quantity" data-q="${p.id}" data-d="-1">−</button>
              <input aria-label="Quantity" class="cart-qty-input" type="number" min="1" max="${qty(p.id)}" value="${c.quantity}" data-qty-input="${p.id}">
              <button type="button" aria-label="Increase quantity" data-q="${p.id}" data-d="1">+</button>
              <button type="button" class="mini danger" title="Remove" aria-label="Remove item" data-remove="${p.id}">${svgIcon("trash")}</button>
            </div>
          </div>
        </div>
      `;
    }).join("") || `<div class="empty">${t("cart_empty")}</div>`;

    const subtotal = cart.reduce((a, c) => a + priceOf(products.find(p => p.id === c.id)) * c.quantity, 0);
    const grand = Math.max(0, subtotal - discountAmount);

    $("cartTotals").innerHTML = `
      <div class="total-line"><span>${t("subtotal_label")}</span><span>${money(subtotal)}</span></div>
      <div class="total-line grand"><span>${t("total_label")}</span><b>${money(grand)}</b></div>
    `;

    lines.querySelectorAll("[data-q]").forEach(b => b.onclick = () => {
      const c = cart.find(x => x.id === b.dataset.q);
      c.quantity += Number(b.dataset.d);
      if (c.quantity <= 0) cart = cart.filter(x => x !== c);
      if (c && c.quantity > qty(c.id)) {
        c.quantity = qty(c.id);
        toast(lang === "km" ? "ដល់កម្រិតស្តុកអតិបរមា" : "Max stock reached");
      }
      drawCart();
    });
    lines.querySelectorAll("[data-qty-input]").forEach(input => input.onchange = () => {
      const line = cart.find(x => x.id === input.dataset.qtyInput);
      if (!line) return;
      const wanted = Math.floor(Number(input.value || 1));
      line.quantity = Math.max(1, Math.min(wanted, qty(line.id)));
      drawCart();
    });
    lines.querySelectorAll("[data-remove]").forEach(button => button.onclick = () => {
      cart = cart.filter(x => x.id !== button.dataset.remove); drawCart();
    });
  }

  async function finishAbaPayment(payment) {
    if (!payment || activeAbaPayment?.payment_transaction_id !== payment.payment_transaction_id) return;
    activeAbaPayment = null;
    if (abaPaymentPollTimer) clearTimeout(abaPaymentPollTimer);
    abaPaymentPollTimer = null;
    if ($("abaPaymentDialog")?.open) $("abaPaymentDialog").close();
    await refresh();
    await logActivity("checkout", "sale", {
      invoice_no: payment.invoice_no,
      branch_id: payment.branch_id,
      payment_method: "aba payway",
      payment_status: "paid",
      total: payment.total,
      currency: payment.currency || displayCurrency
    });
    toast((lang === "km" ? "ទូទាត់ជោគជ័យ៖ " : "Payment successful: ") + payment.invoice_no);
    openReceiptModal({
      invoice_no: payment.invoice_no,
      date: new Date().toLocaleString(),
      branch: payment.branch,
      cashier: payment.cashier,
      method: "aba payway",
      payment_status: "paid",
      items: payment.items,
      subtotal: payment.subtotal,
      discount: payment.discount,
      total: payment.total,
      currency: payment.currency || displayCurrency
    });
  }

  async function pollAbaPayment() {
    const current = activeAbaPayment;
    if (!current) return;
    try {
      const { data, error } = await cloud.functions.invoke("aba-payway-check", {
        body: { payment_transaction_id: current.payment_transaction_id }
      });
      if (error) throw error;
      if (data?.paid) {
        await finishAbaPayment(current);
        return;
      }
      if (data?.status === "expired" || data?.status === "cancelled" || data?.status === "failed") {
        activeAbaPayment = null;
        if ($("abaPaymentDialog")?.open) $("abaPaymentDialog").close();
        await refresh();
        toast(lang === "km" ? "QR ផុតកំណត់។ សូមបង្កើតការទូទាត់ថ្មី។" : "QR expired. Please create a new payment.");
        return;
      }
      if ($("abaPaymentStatus")) {
        $("abaPaymentStatus").textContent = lang === "km"
          ? "កំពុងរង់ចាំការទូទាត់... សូមកុំបិទផ្ទាំងនេះ"
          : "Waiting for payment... Keep this screen open.";
      }
    } catch (error) {
      console.warn("ABA PayWay status check:", error);
      if ($("abaPaymentStatus")) {
        $("abaPaymentStatus").textContent = lang === "km"
          ? "កំពុងពិនិត្យស្ថានភាពឡើងវិញ..."
          : "Rechecking payment status...";
      }
    }
    if (activeAbaPayment) abaPaymentPollTimer = setTimeout(pollAbaPayment, 3000);
  }

  function showAbaPaymentQr(data, payment) {
    activeAbaPayment = payment;
    const image = $("abaPaymentQrImage");
    if (image && String(data.qr_image || "").startsWith("data:image/")) {
      image.src = data.qr_image;
      image.hidden = false;
    } else if (image) {
      image.hidden = true;
    }
    $("abaPaymentInvoice").textContent = data.invoice_no || payment.invoice_no;
    $("abaPaymentAmount").textContent = data.currency === "KHR"
      ? "៛" + Math.round(Number(data.amount)).toLocaleString("en-US")
      : "$" + Number(data.amount).toFixed(2);
    $("abaPaymentStatus").textContent = lang === "km"
      ? "កំពុងរង់ចាំការទូទាត់... សូមស្កេន QR"
      : "Waiting for payment... Scan the QR code.";
    const deeplink = $("abaPaymentDeeplink");
    if (data.abapay_deeplink) {
      deeplink.href = data.abapay_deeplink;
      deeplink.hidden = false;
    } else {
      deeplink.hidden = true;
    }
    if (!$("abaPaymentDialog").open) $("abaPaymentDialog").showModal();
    if (abaPaymentPollTimer) clearTimeout(abaPaymentPollTimer);
    abaPaymentPollTimer = setTimeout(pollAbaPayment, 2500);
  }

  async function createAbaPaywayPayment(rpcItems, itemsSnapshot, subtotal, total, savedDiscount) {
    const { data, error } = await cloud.functions.invoke("aba-payway-create-qr", {
      body: {
        branch_id: currentBranch,
        currency: displayCurrency,
        items: rpcItems,
        discount: savedDiscount
      }
    });
    if (error) throw error;
    if (!data?.success) throw new Error(data?.error || "Could not create ABA PayWay QR");
    const payment = {
      payment_transaction_id: data.payment_transaction_id,
      invoice_no: data.invoice_no,
      branch_id: currentBranch,
      branch: branchName(),
      cashier: profile.full_name,
      items: itemsSnapshot,
      subtotal,
      discount: savedDiscount,
      total,
      currency: displayCurrency
    };
    cart = [];
    discountAmount = 0;
    await refresh();
    showAbaPaymentQr(data, payment);
  }

  async function checkout() {
    if (!hasPermission("pos.use")) return toast("POS permission required");
    if (!cart.length) return toast(t("cart_empty"));
    if (activeAbaPayment) return toast(lang === "km" ? "សូមបញ្ចប់ការទូទាត់បច្ចុប្បន្នជាមុន" : "Please finish the current payment first");
    const method = $("payMethod").value;
    const itemsSnapshot = cart.map(c => {
      const p = products.find(x => x.id === c.id);
      return { product_id: c.id, name: p.name, quantity: c.quantity, price: priceOf(p) };
    });
    const subtotal = itemsSnapshot.reduce((a, i) => a + i.price * i.quantity, 0);
    const total = Math.max(0, subtotal - discountAmount);
    const rpcItems = cart.map(c => ({ product_id: c.id, quantity: c.quantity }));
    const savedDiscount = discountAmount;

    if (method === "aba payway") {
      await createAbaPaywayPayment(rpcItems, itemsSnapshot, subtotal, total, savedDiscount);
      return;
    }

    const { data, error } = await cloud.rpc("pos_checkout", {
      p_branch_id: currentBranch,
      p_payment_method: method,
      p_items: rpcItems,
      p_discount: discountAmount,
      p_currency: displayCurrency
    });
    if (error) throw error;
    const selectedCustomer = $("posCustomer")?.value || null;
    if (selectedCustomer && hasPermission("customers.view")) { const linked = await cloud.rpc("yukk_attach_sale_customer", { p_sale_id: data.sale_id, p_customer_id: selectedCustomer }); if (linked.error) toast("Sale completed; customer link failed: " + linked.error.message); }

    const invoiceNo = data?.invoice_no || "INV-" + Date.now();
    cart = [];
    discountAmount = 0;

    await refresh();
    await logActivity("checkout", "sale", { invoice_no: invoiceNo, branch_id: currentBranch, payment_method: method, payment_status: data?.payment_status || "unknown", total });
    const paymentStatus = data?.payment_status || (["cash", "bank transfer", "card"].includes(method) ? "paid" : "pending");
    toast(paymentStatus === "paid" ? `${lang === "km" ? "លក់ជោគជ័យ" : "Sale completed"}: ${invoiceNo}` : `${invoiceNo} — ${lang === "km" ? "រង់ចាំការបញ្ជាក់ការទូទាត់" : "Payment pending verification"}`);
    openReceiptModal({
      invoice_no: invoiceNo,
      date: new Date().toLocaleString(),
      branch: branchName(),
      cashier: profile.full_name,
      method,
      payment_status: paymentStatus,
      items: itemsSnapshot,
      subtotal,
      discount: savedDiscount,
      total,
      currency: displayCurrency
    });
  }

  // 3. CAMERA BARCODE SCANNER (html5-qrcode)
  function startBarcodeScanner(mode) {
    scanTargetMode = mode;
    $("scannerDialog").showModal();
    if (!window.Html5Qrcode) {
      $("qrReader").innerHTML = `<div class="empty" style="color:#fff">Camera scanner library offline. Use USB scanner.</div>`;
      return;
    }
    html5QrScanner = new Html5Qrcode("qrReader");
    html5QrScanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 250, height: 150 } },
      decodedText => {
        stopBarcodeScanner();
        if (scanTargetMode === "pos") {
          addProductByBarcode(decodedText);
        } else if (scanTargetMode === "product") {
          $("pSku").value = decodedText.trim();
          toast(`Barcode: ${decodedText.trim()}`);
        }
      },
      () => {}
    ).catch(err => {
      console.warn(err);
      $("qrReader").innerHTML = `<div class="empty" style="color:#fff">Camera permission denied or unavailable.</div>`;
    });
  }

  function stopBarcodeScanner() {
    if (html5QrScanner) {
      html5QrScanner.stop().then(() => html5QrScanner.clear()).catch(() => {});
      html5QrScanner = null;
    }
    if ($("scannerDialog").open) $("scannerDialog").close();
  }

  // 4. PRODUCTS PAGE
  function productsPage(root) {
    const canEdit = hasPermission("products.manage");
    const canViewCost = hasPermission("finance.view");
    root.innerHTML = `
      ${!canEdit ? `<div class="notice">${t("staff_only_notice")}</div>` : ""}
      <div class="toolbar">
        <input id="productSearch" placeholder="${lang === "km" ? "ស្វែងរកឈ្មោះទំនិញ ឬបាកូដ..." : "Search product or barcode..."}">
        ${canEdit ? `<button class="btn outline" id="exportProducts">Export CSV</button><button class="btn outline" id="importProducts">Import CSV</button><button class="btn outline" id="manageCategories">Categories</button><input id="productCsvFile" type="file" accept=".csv,text/csv" hidden><button class="btn primary" id="addProduct">${t("add_product_btn")}</button>` : ""}
      </div>
      <div id="productRows"></div>
    `;

    const draw = () => {
      const q = $("productSearch").value.toLowerCase();
      const rows = activeProducts().filter(p => (p.name + p.sku + p.category).toLowerCase().includes(q));
      $("productRows").innerHTML = `
        <div class="product-management-list">
          ${rows.map(p => `
            <article class="product-management-row">
              <div class="tile-image product-management-image">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : svgIcon("box")}</div>
              <div class="tile-info product-management-info">
                <b>${esc(p.name)}</b>
                <small>${esc(p.sku)} <span class="product-meta-dot">•</span> ${esc(p.category || "General")}</small>
              </div>
              <div class="product-management-numbers">
                ${canViewCost ? `<span class="product-cost"><small>COST</small>${dualPrice(p.cost_price_usd ?? p.cost_price,p.cost_price_khr)}</span>` : ""}
                <span class="product-price"><small>PRICE</small>${dualPrice(p.selling_price_usd ?? p.selling_price,p.selling_price_khr)}</span>
                <span class="product-stock"><small>STOCK</small><b class="pill ${qty(p.id) <= 0 ? "out" : qty(p.id) <= p.min_stock ? "low" : ""}">${qty(p.id)}</b></span>
              </div>
              ${canEdit ? `<div class="product-management-actions"><button class="mini" data-edit="${p.id}">Edit</button><button class="mini" data-label="${p.id}">Label</button><button class="mini danger" data-product-disable="${p.id}">Deactivate</button></div>` : ""}
            </article>
          `).join("") || `<div class="empty">${t("no_data")}</div>`}
        </div>
      `;
    };

    draw();
    $("productSearch").oninput = draw;
    if (canEdit) {
      $("addProduct").onclick = () => openProduct();
      $("exportProducts").onclick = () => exportCsv("yukk-products.csv", [["Name","SKU","Category","Cost USD","Cost KHR","Price USD","Price KHR","Min Stock","Active"], ...products.map(p => [p.name,p.sku,p.category,p.cost_price_usd ?? p.cost_price,p.cost_price_khr,p.selling_price_usd ?? p.selling_price,p.selling_price_khr,p.min_stock,p.is_active])]);
      $("importProducts").onclick = () => $("productCsvFile").click();
      $("manageCategories").onclick = async () => {
        const categories = [...new Set(products.map(p => String(p.category || "General").trim()).filter(Boolean))].sort();
        if (!categories.length) return toast("No categories found");
        const chosen = prompt(`Categories:\n${categories.map((c,i)=>`${i+1}. ${c}`).join("\n")}\nEnter category number to manage:`);
        const oldName = categories[Number(chosen)-1]; if (!oldName) return;
        const action = prompt(`Manage "${oldName}". Type R to rename or D to move products to General:`);
        if (!action) return;
        try {
          if (action.toLowerCase() === "r") { const newName = prompt("New category name:", oldName); if (!newName?.trim()) return; const { error } = await cloud.rpc("admin_update_product_category", { p_old_category: oldName, p_new_category: newName.trim() }); if (error) throw error; }
          else if (action.toLowerCase() === "d") { if (!confirm(`Move all products in ${oldName} to General?`)) return; const { error } = await cloud.rpc("admin_update_product_category", { p_old_category: oldName, p_new_category: "General" }); if (error) throw error; }
          else return;
          await refresh(); render(); toast("Category updated");
        } catch (err) { fail(err); }
      };
      $("productCsvFile").onchange = async e => {
        const file = e.target.files?.[0]; if (!file) return;
        try {
          const data = parseCsv(await file.text());
          if (data.length < 2) throw new Error("CSV must contain a header row and at least one product");
          const headers = data[0].map(x => x.trim().toLowerCase());
          const col = (...names) => headers.findIndex(h => names.includes(h));
          const idx = { name: col("name","product name"), sku: col("sku","barcode"), category: col("category"), cost: col("cost","cost_price"), price: col("price","selling_price"), min: col("min stock","min_stock") };
          if (idx.name < 0 || idx.sku < 0 || idx.price < 0) throw new Error("CSV headers must include Name, SKU and Price");
          let count = 0;
          for (const r of data.slice(1)) {
            if (!r[idx.name]?.trim() || !r[idx.sku]?.trim()) continue;
            const sku = r[idx.sku].trim();
            const existing = products.find(x => x.sku.toLowerCase() === sku.toLowerCase());
            const payload = { p_id: existing?.id || null, p_name: r[idx.name].trim(), p_sku: sku, p_category: idx.category >= 0 ? (r[idx.category] || "General") : "General", p_cost_usd: idx.cost >= 0 ? Number(r[idx.cost] || 0) : 0, p_cost_khr: existing?.cost_price_khr || 0, p_price_usd: Number(r[idx.price]), p_price_khr: existing?.selling_price_khr || 0, p_min_stock: idx.min >= 0 ? Number(r[idx.min] || 0) : 0, p_branch_id: currentBranch, p_quantity: existing ? qty(existing.id) : 0 };
            if (!Number.isFinite(payload.p_price_usd) || payload.p_price_usd < 0 || !Number.isFinite(payload.p_price_khr) || payload.p_price_khr < 0) continue;
            const { error } = await cloud.rpc("admin_upsert_product", payload); if (error) throw error; count++;
          }
          await refresh(); render(); toast(`Imported ${count} products`);
        } catch (err) { fail(err); } finally { e.target.value = ""; }
      };
      $("productRows").onclick = async e => {
        const labelId = e.target.closest("[data-label]")?.dataset.label;
        if (labelId) { const product = products.find(p => p.id === labelId); if (product) printBarcodeLabel(product); return; }
        const editId = e.target.closest("[data-edit]")?.dataset.edit;
        if (editId) openProduct(products.find(p => p.id === editId));
        const disableId = e.target.closest("[data-product-disable]")?.dataset.productDisable;
        if (disableId && confirm("Deactivate this product? Existing sales history will be preserved.")) {
          const { error } = await cloud.rpc("admin_set_product_active", { p_product_id: disableId, p_is_active: false });
          if (error) return fail(error);
          await refresh(); render(); toast("Product deactivated");
        }
      };
    }
  }

  function openProduct(p = null) {
    if (!hasPermission("products.manage")) return toast("Product management permission required");
    $("productForm").reset();
    $("productId").value = p?.id || "";
    $("productModalTitle").textContent = p ? (lang === "km" ? "កែប្រែទំនិញ" : "Edit Product") : (lang === "km" ? "បន្ថែមទំនិញថ្មី" : "Add New Product");
    $("pName").value = p?.name || "";
    $("pSku").value = p?.sku || "";
    $("pCategory").value = p?.category || "General";
    $("productCategories").innerHTML = [...new Set(products.map(x => x.category).filter(Boolean))].sort().map(x => `<option value="${esc(x)}"></option>`).join("");
    $("pCostUsd").value = Number(hasPermission("finance.view") ? (p?.cost_price_usd ?? p?.cost_price ?? 0) : 0).toFixed(2);
    $("pCostKhr").value = String(Math.round(hasPermission("finance.view") ? (p?.cost_price_khr ?? 0) : 0));
    $("pCostUsd").disabled = !hasPermission("finance.view");
    $("pCostKhr").disabled = !hasPermission("finance.view");
    $("pCostUsd").closest("label")?.classList.toggle("hidden", !hasPermission("finance.view"));
    $("pCostKhr").closest("label")?.classList.toggle("hidden", !hasPermission("finance.view"));
    $("pPriceUsd").value = Number(p?.selling_price_usd ?? p?.selling_price ?? 1).toFixed(2);
    $("pPriceKhr").value = String(Math.round(p?.selling_price_khr ?? 0));
    $("pMin").value = p?.min_stock ?? 5;
    $("pStock").value = p ? qty(p.id) : 0;
    $("pBranch").innerHTML = branches.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join("");
    $("pBranch").value = currentBranch || "";
    const preview = $("pImagePreview"); preview.src = p?.image_url || ""; preview.style.display = p?.image_url ? "block" : "none";
    $("pImage").onchange = () => { const f = $("pImage").files?.[0]; if (!f) return; preview.src = URL.createObjectURL(f); preview.style.display = "block"; };
    $("productDialog").showModal();
  }

  async function saveProduct(e) {
    e.preventDefault();
    if (!hasPermission("products.manage")) return toast("Product management permission required");
    const existingProduct = products.find(p => p.id === $("productId").value);
    if (!hasPermission("inventory.adjust") && Number($("pStock").value || 0) !== (existingProduct ? qty(existingProduct.id) : 0)) return toast("Stock adjustment permission required");
    const payload = {
      p_id: $("productId").value || null,
      p_name: $("pName").value.trim(),
      p_sku: $("pSku").value.trim(),
      p_category: $("pCategory").value.trim() || "General",
      p_cost_usd: hasPermission("finance.view") ? Number($("pCostUsd").value || 0) : 0,
      p_cost_khr: hasPermission("finance.view") ? Number($("pCostKhr").value || 0) : 0,
      p_price_usd: Number($("pPriceUsd").value || 0),
      p_price_khr: Number($("pPriceKhr").value || 0),
      p_min_stock: Number($("pMin").value),
      p_branch_id: $("pBranch").value,
      p_quantity: Number($("pStock").value)
    };
    const { data: saved, error } = await cloud.rpc("admin_upsert_product", payload);
    if (error) throw error;
    // The secure RPC returns the exact product ID; avoid a global SKU lookup
    // that could be ambiguous when different Admin tenants reuse the same SKU.
    const productId = saved || payload.p_id;
    if (!productId) throw new Error("Product was saved but its ID was not returned");
    await uploadProductImage(productId);
    await logActivity(payload.p_id ? "product_updated" : "product_created", "product", { product_id: productId, sku: payload.p_sku, branch_id: payload.p_branch_id });
    $("productDialog").close();
    await refresh();
    toast(lang === "km" ? "រក្សាទុកទំនិញជោគជ័យ!" : "Product saved to Cloud");
  }

  // 5. INVENTORY PAGE
  function inventoryPage(root) {
    const canAdjust = hasPermission("inventory.adjust");
    const canTransfer = hasPermission("inventory.transfer");
    const canEdit = canAdjust || canTransfer;
    const rows = branchInventory();
    root.innerHTML = `
      <div class="toolbar"><input id="inventorySearch" placeholder="Search product / SKU"><button class="btn outline" id="exportInventory">Export CSV</button>${canTransfer ? `<button class="btn outline" id="stockTransfer">Stock Transfer</button>` : ""}${canAdjust ? `<button class="btn outline" id="stockTake">Stock Take</button>` : ""}</div>
      <div class="notice">${canEdit
        ? (lang === "km" ? "ការកែតម្រូវស្តុកត្រូវបានកត់ត្រាដោយស្វ័យប្រវត្តិទៅក្នុង stock_movements។" : "Stock adjustments are protected by RLS and logged in stock_movements.")
        : t("staff_only_notice")}</div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>PRODUCT</th><th>BARCODE</th><th>ON HAND</th><th>MIN STOCK</th>${canAdjust ? "<th>QUICK ADJUST</th>" : ""}</tr></thead>
          <tbody>
            ${rows.map(x => `
              <tr>
                <td><b>${esc(x.products?.name || "")}</b></td>
                <td><code>${esc(x.products?.sku || "")}</code></td>
                <td><b>${x.quantity}</b></td>
                <td>${x.products?.min_stock ?? 0}</td>
                ${canAdjust ? `<td>
                  <div class="row-actions quick-adjust">
                    <input class="quick-adjust-input" type="number" step="1" inputmode="numeric" placeholder="+ / −" aria-label="Stock adjustment for ${esc(x.products?.name || "")}" data-adjust-input="${x.product_id}">
                    <button class="mini primary quick-adjust-save" data-adjust-save="${x.product_id}">Save</button>
                  </div>
                </td>` : ""}
              </tr>
            `).join("") || `<tr><td colspan="${profile?.role === "admin" ? 7 : 6}" class="empty">${t("no_data")}</td></tr>`}
          </tbody>
        </table>
      </div>
    `;

    $("exportInventory").onclick = () => { const finance=hasPermission("finance.view"); const header=["Product","SKU","Branch","Quantity","Minimum",...(finance?["Unit Cost USD","Unit Cost KHR","Stock Value USD","Stock Value KHR"]:[])]; exportCsv("yukk-inventory.csv",[header,...rows.map(x=>[x.products?.name,x.products?.sku,branchName(x.branch_id),x.quantity,x.products?.min_stock,...(finance?[x.products?.cost_price_usd ?? x.products?.cost_price,x.products?.cost_price_khr,Number(x.quantity)*(x.products?.cost_price_usd ?? x.products?.cost_price ?? 0),Number(x.quantity)*(x.products?.cost_price_khr ?? 0)]:[])])]); };
    if (canTransfer) {
      $("stockTransfer").onclick = async () => {
        const targets = branches.filter(b => b.id !== currentBranch);
        if (!targets.length) return toast("No other accessible branch available");
        const target = prompt(`Transfer to branch:\n${targets.map((b,i)=>`${i+1}. ${b.name}`).join("\n")}\nEnter number:`);
        const dest = targets[Number(target)-1]; if (!dest) return;
        const sku = prompt("Enter product SKU / barcode:"); if (!sku) return;
        const product = products.find(p => p.sku.toLowerCase() === sku.trim().toLowerCase()); if (!product) return toast("Product not found");
        const n = Number(prompt(`Quantity to transfer (available ${qty(product.id)}):`, "1"));
        if (!Number.isInteger(n) || n <= 0 || n > qty(product.id)) return toast("Invalid quantity / insufficient stock");
        const note = prompt("Reference / note (optional):", "Branch transfer") || "Branch transfer";
        try { const { error } = await cloud.rpc("yukk_stock_transfer", { p_from_branch_id: currentBranch, p_to_branch_id: dest.id, p_product_id: product.id, p_quantity: n, p_reference: note }); if (error) throw error; await logActivity("stock_transfer", "inventory", { product_id: product.id, quantity: n, from_branch_id: currentBranch, to_branch_id: dest.id }); await refresh(); render(); toast("Stock transferred"); } catch (err) { fail(err); }
      };
    }
    if (canAdjust) {
      $("stockTake").onclick = async () => {
        const sku = prompt("Enter product SKU / barcode to count:"); if (!sku) return;
        const product = products.find(p => p.sku.toLowerCase() === sku.trim().toLowerCase()); if (!product) return toast("Product not found");
        const counted = Number(prompt(`Physical counted quantity for ${product.name}:`, String(qty(product.id))));
        if (!Number.isInteger(counted) || counted < 0) return toast("Enter a valid whole number");
        const note = prompt("Stock take note (optional):", "Stock take") || "Stock take";
        try { const { error } = await cloud.rpc("yukk_stock_take", { p_branch_id: currentBranch, p_product_id: product.id, p_counted_quantity: counted, p_note: note }); if (error) throw error; await logActivity("stock_take", "inventory", { product_id: product.id, counted_quantity: counted, branch_id: currentBranch }); await refresh(); render(); toast("Stock take saved"); } catch (err) { fail(err); }
      };
    }
    $("inventorySearch").oninput = () => {
      const term = $("inventorySearch").value.toLowerCase();
      root.querySelectorAll("tbody tr").forEach(tr => tr.hidden = !tr.textContent.toLowerCase().includes(term));
    };
    if (canAdjust) {
      const adjustStock = async (productId, delta, note) => {
        const { error } = await cloud.rpc("admin_adjust_stock", { p_branch_id: currentBranch, p_product_id: productId, p_delta: delta, p_note: note });
        if (error) throw error;
        await logActivity("stock_adjustment", "inventory", { product_id: productId, quantity_delta: delta, branch_id: currentBranch, note });
        await refresh(); render(); toast(lang === "km" ? "បានកែប្រែចំនួនស្តុក" : "Stock updated");
      };
      root.querySelectorAll("[data-adjust-save]").forEach(b => b.onclick = async () => {
        const productId = b.dataset.adjustSave;
        const input = root.querySelector('[data-adjust-input="' + productId + '"]');
        const delta = Number(input?.value);
        if (!Number.isInteger(delta) || delta === 0) return toast(lang === "km" ? "សូមបញ្ចូលចំនួនវិជ្ជមាន ឬអវិជ្ជមាន" : "Enter a non-zero whole number");
        if (qty(productId) + delta < 0) return toast(lang === "km" ? "ស្តុកមិនគ្រប់គ្រាន់" : "Insufficient stock");
        b.disabled = true;
        try { await adjustStock(productId, delta, "Manual adjustment"); }
        catch (err) { fail(err); b.disabled = false; }
      });
    }
    const history = stockMovements.filter(m => m.branch_id === currentBranch);
    const inventoryValue = rows.reduce((sum, x) => sum + Number(x.quantity || 0) * costOf(x.products), 0);
    root.insertAdjacentHTML("beforeend", `
      ${hasPermission("finance.view") ? `<div class="stat-card" style="margin-top:16px"><div class="stat-top"><span>Inventory Value · ${esc(branchName())}</span><span class="stat-icon">${currencySymbol()}</span></div><div class="stat-value">${money(inventoryValue)}</div><div class="stat-foot">Quantity × Cost Price</div></div>` : ""}
      <div class="panel" style="margin-top:18px"><div class="section-row"><h2>Inventory History</h2><div class="row-actions"><input id="movementSearch" placeholder="Filter movement history"><button class="btn outline" id="exportMovements">Export CSV</button></div></div>
        <div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Product</th><th>Type</th><th>Change</th><th>Reference</th></tr></thead><tbody>
          ${history.map(m => { const product = products.find(p => p.id === m.product_id); return `<tr><td>${new Date(m.created_at).toLocaleString()}</td><td>${esc(product?.name || m.product_id)}</td><td>${esc(m.movement_type || "adjustment")}</td><td>${Number(m.quantity_delta) > 0 ? "+" : ""}${m.quantity_delta}</td><td>${esc(m.reference || "—")}</td></tr>`; }).join("") || `<tr><td colspan="5" class="empty">${t("no_data")}</td></tr>`}
        </tbody></table></div>
      </div>`);
    $("exportMovements").onclick = () => exportCsv("yukk-stock-movements.csv", [["Date","Product","Movement","Quantity Delta","Reference"], ...history.map(m => [m.created_at, products.find(p => p.id === m.product_id)?.name, m.movement_type, m.quantity_delta, m.reference])]);
    $("movementSearch").oninput = () => { const term = $("movementSearch").value.toLowerCase(); root.querySelectorAll(".panel:last-child tbody tr").forEach(tr => tr.hidden = !tr.textContent.toLowerCase().includes(term)); };
  }

  // 6. SALES HISTORY & PRINTABLE RECEIPT
  function salesPage(root) {
    const rows = sales.filter(s => s.branch_id === currentBranch);
    root.innerHTML = `
      <div class="toolbar">
        <input id="salesSearch" placeholder="${lang === "km" ? "ស្វែងរកលេខវិក្កយបត្រ..." : "Search invoice number..."}">
        <button class="btn outline" id="exportSales">Export CSV</button>
      </div>
      <div id="salesRows"></div>
    `;
    const draw = () => {
      const q = $("salesSearch").value.toLowerCase();
      const list = rows.filter(s => s.invoice_no.toLowerCase().includes(q));
      $("salesRows").innerHTML = `
        <div class="table-wrap staff-table-scroll">
          <table class="data-table">
            <thead><tr><th>INVOICE</th><th>DATE</th><th>PAYMENT</th><th>STATUS</th><th>TOTAL</th><th>RECEIPT</th>${profile?.role === "admin" ? "<th>ACTION</th>" : ""}</tr></thead>
            <tbody>
              ${list.map(s => `
                <tr>
                  <td><b>${esc(s.invoice_no)}</b></td>
                  <td>${new Date(s.created_at).toLocaleString()}</td>
                  <td>${esc(s.payment_method)}</td>
                  <td><span class="pill ${s.payment_status === "pending" ? "low" : ""}">${esc(s.payment_status)}</span></td>
                  <td><b>${formatMoney(s.total, s.currency || "USD")}</b></td>
                  <td><button class="mini" data-print-sale="${s.id}">🖨 Print</button></td>
                  ${profile?.role === "admin" ? `<td>${s.payment_status !== "void" ? `<button class="mini danger" data-void-sale="${s.id}">${lang === "km" ? "បោះបង់" : "Void"}</button>` : `<span class="muted">—</span>`}</td>` : ""}
                </tr>
              `).join("") || `<tr><td colspan="6" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      `;
      $("salesRows").querySelectorAll("[data-void-sale]").forEach(btn => {
        btn.onclick = async () => {
          const sale = rows.find(x => x.id === btn.dataset.voidSale);
          if (!sale || profile?.role !== "admin" || sale.payment_status === "void") return;
          const warning = lang === "km"
            ? `តើអ្នកប្រាកដថាចង់បោះបង់ Order ${sale.invoice_no} មែនទេ? ស្តុកនឹងត្រឡប់ទៅវិញ។ ប្រសិនបើបានទទួលប្រាក់រួច ត្រូវសងប្រាក់អតិថិជនដោយដៃ។`
            : `Void order ${sale.invoice_no}? Stock will be restored. If money was already collected, refund the customer manually.`;
          if (!confirm(warning)) return;
          const reason = prompt(lang === "km" ? "មូលហេតុនៃការបោះបង់ Order:" : "Reason for voiding this order:");
          if (reason === null || !reason.trim()) return toast(lang === "km" ? "សូមបញ្ចូលមូលហេតុ" : "A reason is required");
          btn.disabled = true;
          try {
            const { error } = await cloud.rpc("yukk_admin_void_sale", { p_sale_id: sale.id, p_reason: reason.trim() });
            if (error) throw error;
            toast(lang === "km" ? "បានបោះបង់ Order និងស្តារស្តុកវិញរួចរាល់" : "Order voided and stock restored");
            await refresh();
            setPage("sales");
          } catch (err) { fail(err); btn.disabled = false; }
        };
      });
      $("salesRows").querySelectorAll("[data-print-sale]").forEach(btn => {

        btn.onclick = () => {
          const sale = sales.find(x => x.id === btn.dataset.printSale);
          if (!sale) return;
          const items = saleItems.filter(i => i.sale_id === sale.id).map(i => ({
            name: i.product_name,
            quantity: i.quantity,
            price: Number(i.unit_price)
          }));
          openReceiptModal({
            invoice_no: sale.invoice_no,
            date: new Date(sale.created_at).toLocaleString(),
            branch: branchName(sale.branch_id),
            cashier: profile.full_name,
            method: sale.payment_method,
            payment_status: sale.payment_status,
            items,
            subtotal: Number(sale.subtotal || sale.total),
            discount: Number(sale.discount || 0),
            total: Number(sale.total),
            currency: sale.currency || "USD"
          });
        };
      });
    };
    draw();
    $("salesSearch").oninput = draw;
    $("exportSales").onclick = () => exportCsv("yukk-sales.csv", [["Invoice","Date","Branch","Payment","Status","Subtotal","Discount","Total"], ...rows.map(s => [s.invoice_no,s.created_at,branchName(s.branch_id),s.payment_method,s.payment_status,s.subtotal,s.discount,s.total])]);
  }

  function openReceiptModal(receipt) {
    $("receiptPrintArea").innerHTML = `
      <div class="receipt-header">
        <h3>YUKK POS</h3>
        <div>${esc(receipt.branch)}</div>
      </div>
      <div class="receipt-meta">
        <div>Invoice: <b>${esc(receipt.invoice_no)}</b></div>
        <div>Date: ${esc(receipt.date)}</div>
        <div>Staff: ${esc(receipt.cashier)}</div>
        <div>Payment: ${esc(receipt.method.toUpperCase())}</div>
        <div>Status: <b>${esc((receipt.payment_status || "unknown").toUpperCase())}</b></div>
      </div>
      <table class="receipt-table">
        <thead><tr><th>Item</th><th>Qty</th><th style="text-align:right">Total</th></tr></thead>
        <tbody>
          ${receipt.items.map(i => `<tr><td>${esc(i.name)}</td><td>x${i.quantity}</td><td style="text-align:right">${formatMoney(i.price * i.quantity, receipt.currency || "USD")}</td></tr>`).join("")}
        </tbody>
      </table>
      <div class="receipt-totals">
        <div><span>Subtotal:</span><span>${formatMoney(receipt.subtotal, receipt.currency || "USD")}</span></div>
        ${receipt.discount > 0 ? `<div><span>Discount:</span><span>-${formatMoney(receipt.discount, receipt.currency || "USD")}</span></div>` : ""}
        <div style="font-weight:bold;font-size:15px"><span>TOTAL:</span><span>${formatMoney(receipt.total, receipt.currency || "USD")}</span></div>
      </div>
      <div class="receipt-footer">
        អរគុណសម្រាប់ការគាំទ្រ!<br>Thank you for your business!
      </div>
    `;
    $("receiptDialog").showModal();
  }

  // 7. REPORTS PAGE — sales, other income, expenses and cash/bank ledger
  function reportsPage(root) {
    const canManageFinance = hasPermission("finance.manage");
    let fromDate = "";
    let toDate = "";
    const toUSD = e => Number(e.amount || 0);
    const originalAmount = e => e.currency === "KHR"
      ? "៛" + Math.round(Number(e.amount || 0)).toLocaleString("en-US")
      : "$" + Number(e.amount || 0).toFixed(2);
    const label = (km, en) => lang === "km" ? km : en;

    function draw() {
      const salesRows = sales.filter(s => s.branch_id === currentBranch && s.payment_status !== "void"
        && (!fromDate || s.created_at.slice(0,10) >= fromDate)
        && (!toDate || s.created_at.slice(0,10) <= toDate));
      const paidSales = salesRows.filter(s => s.payment_status === "paid");
      const salesRevenue = paidSales.filter(s => (s.currency || "USD") === displayCurrency).reduce((a,s) => a + Number(s.total || 0), 0);
      const ids = new Set(salesRows.map(s => s.id));
      const items = saleItems.filter(i => ids.has(i.sale_id) && (salesRows.find(s => s.id === i.sale_id)?.currency || "USD") === displayCurrency);
      const totalCost = items.reduce((a,i) => a + Number(i.unit_cost || 0) * Number(i.quantity || 0), 0);
      const entries = expenseRecords.filter(e => e.branch_id === currentBranch
        && (!fromDate || e.created_at.slice(0,10) >= fromDate)
        && (!toDate || e.created_at.slice(0,10) <= toDate));
      const otherIncome = entries.filter(e => e.entry_type === "income" && e.currency === displayCurrency).reduce((a,e) => a + toUSD(e), 0);
      const expenses = entries.filter(e => e.entry_type === "expense" && e.currency === displayCurrency).reduce((a,e) => a + toUSD(e), 0);
      const net = salesRevenue + otherIncome - totalCost - expenses;
      const paymentSummary = [["cash","USD"],["cash","KHR"],["bank","USD"],["bank","KHR"]].map(([method,currency]) => {
        const group = entries.filter(e => e.payment_method === method && e.currency === currency);
        const income = group.filter(e => e.entry_type === "income").reduce((a,e) => a + Number(e.amount || 0),0);
        const expense = group.filter(e => e.entry_type === "expense").reduce((a,e) => a + Number(e.amount || 0),0);
        const format = value => currency === "KHR" ? "៛" + Math.round(value).toLocaleString("en-US") : "$" + value.toFixed(2);
        return '<tr><td><b>' + (method === "bank" ? "Bank" : "Cash") + ' · ' + currency + '</b></td><td>' + format(income) + '</td><td>' + format(expense) + '</td><td><b>' + format(income-expense) + '</b></td></tr>';
      }).join("");

      let html = '<div class="report-filter-toolbar">' +
        '<label class="report-date-field">' + label("ចាប់ពី","From") + '<input type="date" id="reportFrom" value="' + fromDate + '"></label>' +
        '<label class="report-date-field">' + label("ដល់","To") + '<input type="date" id="reportTo" value="' + toDate + '"></label>' +
        '<button class="btn outline report-export-btn" id="exportReport">Export CSV</button></div>' +
        '<div class="section-row"><h2>' + t("nav_reports") + ' — ' + esc(branchName()) + '</h2>' +
        '<button class="btn outline" id="printReport">🖨 ' + label("បោះពុម្ពរបាយការណ៍","Print Report") + '</button></div>' +
        '<div class="stats-grid">' +
        stat(label("ចំណូលលក់","Sales Revenue"),money(salesRevenue),currencySymbol(),paidSales.filter(s => (s.currency || "USD") === displayCurrency).length + " invoices") +
        stat(label("ចំណូលផ្សេងៗ","Other Income"),money(otherIncome),"trend",label("ចំណូលកត់ត្រា","Recorded income")) +
        stat(label("ចំណាយសរុប","Total Expenses"),money(expenses),"box",label("ចំណាយកត់ត្រា","Recorded expenses")) +
        stat(label("ថ្លៃដើមទំនិញ","Product Cost"),money(totalCost),"box","COGS") +
        stat(label("លទ្ធផលសុទ្ធ","Net Result"),money(net),"trend",label("លក់ + ចំណូល − ថ្លៃដើម − ចំណាយ","Sales + income − cost − expenses")) +
        '</div>';

      if (canManageFinance) {
        html += '<div class="panel finance-entry-panel"><h2>' + label("កត់ត្រាចំណូល / ចំណាយ","Record Income / Expense") + '</h2>' +
          '<form id="financeEntryForm" class="finance-entry-form">' +
          '<label class="field-label">' + label("ប្រភេទ","Type") + '<select id="financeType" required><option value="income">' + label("ចំណូល","Income") + '</option><option value="expense">' + label("ចំណាយ","Expense") + '</option></select></label>' +
          '<label class="field-label">' + label("ប្រភេទរង","Category") + '<input id="financeCategory" maxlength="80" required placeholder="' + label("ឧ. លក់ផ្សេងៗ / ថ្លៃភ្លើង","e.g. Other income / Electricity") + '"></label>' +
          '<label class="field-label">' + label("ចំនួនទឹកប្រាក់","Amount") + '<input id="financeAmount" type="number" min="0.01" step="0.01" required placeholder="0.00"></label>' +
          '<label class="field-label">' + label("រូបិយប័ណ្ណ","Currency") + '<select id="financeCurrency"><option value="USD">$ USD</option><option value="KHR">៛ KHR</option></select></label>' +
          '<label class="field-label">' + label("វិធីទូទាត់","Payment Method") + '<select id="financeMethod"><option value="cash">' + label("សាច់ប្រាក់ Cash","Cash") + '</option><option value="bank">Bank</option></select></label>' +
          '<label class="field-label">' + label("កំណត់ចំណាំ","Description") + '<input id="financeDescription" maxlength="240" placeholder="' + label("មិនចាំបាច់","Optional") + '"></label>' +
          '<button class="btn primary full" type="submit">' + label("រក្សាទុក","Save Record") + '</button></form></div>';
      }

      html += '<div class="panel"><h2>' + label("ប្រតិបត្តិការចំណូល និងចំណាយ","Income & Expense Ledger") + '</h2>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>' + label("កាលបរិច្ឆេទ","Date") + '</th><th>' + label("ប្រភេទ","Type") + '</th><th>' + label("ប្រភេទរង","Category") + '</th><th>' + label("វិធីទូទាត់","Method") + '</th><th>' + label("ទឹកប្រាក់","Amount") + '</th><th>' + label("កំណត់ចំណាំ","Description") + '</th></tr></thead><tbody>' +
        (entries.map(e => '<tr><td>' + new Date(e.created_at).toLocaleString() + '</td><td><b>' + (e.entry_type === "income" ? label("ចំណូល","Income") : label("ចំណាយ","Expense")) + '</b></td><td>' + esc(e.category) + '</td><td>' + (e.payment_method === "bank" ? "Bank" : "Cash") + ' · ' + e.currency + '</td><td><b>' + originalAmount(e) + '</b></td><td>' + esc(e.description || "") + '</td></tr>').join("") ||
          '<tr><td colspan="6" class="empty">' + t("no_data") + '</td></tr>') + '</tbody></table></div></div>' +
        '<div class="panel"><h2>' + label("សង្ខេប Cash / Bank តាមរូបិយប័ណ្ណ","Cash / Bank by Currency") + '</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>Account</th><th>Income</th><th>Expense</th><th>Net</th></tr></thead><tbody>' + paymentSummary + '</tbody></table></div></div>' +
        '<div class="panel"><h2>' + label("សង្ខេបការលក់តាមវិធីទូទាត់","Sales by Payment Method") + '</h2>' + paymentBreakdownTable(salesRows) + '</div>' +
        '<div class="panel" style="margin-top:18px"><h2>' + label("ទំនិញលក់ដាច់","Best Selling Products") + '</h2>' + bestSellerTable(items) + '</div>';

      root.innerHTML = html;
      $("reportFrom").onchange = () => { fromDate = $("reportFrom").value; draw(); };
      $("reportTo").onchange = () => { toDate = $("reportTo").value; draw(); };
      $("printReport").onclick = () => window.print();
      $("exportReport").onclick = () => exportCsv("yukk-report.csv", [
        ["Type","Date","Category","Payment Method","Currency","Amount","Description"],
        ...entries.map(e => [e.entry_type,e.created_at,e.category,e.payment_method,e.currency,e.amount,e.description || ""]),
        ...salesRows.map(s => ["sale",s.created_at,"Sales",s.payment_method,s.currency || "USD",s.total,s.invoice_no])
      ]);

      const currencyInput = $("financeCurrency");
      const amountInput = $("financeAmount");
      if (currencyInput && amountInput) currencyInput.onchange = () => { amountInput.step = currencyInput.value === "KHR" ? "1" : "0.01"; };
      const form = $("financeEntryForm");
      if (form) form.onsubmit = async event => {
        event.preventDefault();
        const amount = Number($("financeAmount").value);
        if (!Number.isFinite(amount) || amount <= 0) return toast(label("សូមបញ្ចូលចំនួនទឹកប្រាក់ត្រឹមត្រូវ","Enter a valid amount"));
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
          const type = $("financeType").value;
          const currency = $("financeCurrency").value;
          const method = $("financeMethod").value;
          const { error } = await cloud.from("expense_records").insert({
            branch_id: currentBranch, entry_type: type, category: $("financeCategory").value.trim(),
            description: $("financeDescription").value.trim() || null, amount, currency,
            payment_method: method, created_by: profile.id
          });
          if (error) throw error;
          await logActivity("finance_record_created","finance_record",{entry_type:type,amount,currency,payment_method:method,branch_id:currentBranch});
          await refresh();
          toast(label("បានរក្សាទុកជោគជ័យ","Record saved successfully"));
        } catch (error) {
          console.error(error);
          toast(error.message || label("រក្សាទុកមិនបាន","Could not save record"));
          button.disabled = false;
        }
      };
    }
    draw();
  }

  function bestSellerTable(items) {
    const totals = new Map();
    items.forEach(i => { const key = i.product_name || "Unknown"; totals.set(key, (totals.get(key) || 0) + Number(i.quantity || 0)); });
    const sorted = [...totals.entries()].sort((a,b) => b[1]-a[1]).slice(0,10);
    return `<div class="table-wrap"><table class="data-table"><thead><tr><th>Product</th><th>Units Sold</th></tr></thead><tbody>${sorted.map(([name,qty]) => `<tr><td>${esc(name)}</td><td><b>${qty}</b></td></tr>`).join("") || `<tr><td colspan="2" class="empty">${t("no_data")}</td></tr>`}</tbody></table></div>`;
  }

  function paymentBreakdownTable(rows) {
    const map = {};
    rows.forEach(s => {
      const key = (s.payment_method || "other") + "|" + (s.currency || "USD");
      if (!map[key]) map[key] = { method: s.payment_method || "other", currency: s.currency || "USD", count: 0, sum: 0 };
      map[key].count++;
      map[key].sum += Number(s.total);
    });
    const entries = Object.values(map);
    return `<div class="table-wrap"><table class="data-table"><thead><tr><th>PAYMENT METHOD</th><th>CURRENCY</th><th>TRANSACTIONS</th><th>TOTAL AMOUNT</th></tr></thead><tbody>${
      entries.map(v => `<tr><td><b>${esc(v.method.toUpperCase())}</b></td><td>${v.currency}</td><td>${v.count}</td><td><b>${formatMoney(v.sum, v.currency)}</b></td></tr>`).join("") ||
      `<tr><td colspan="4" class="empty">${t("no_data")}</td></tr>`
    }</tbody></table></div>`;
  }

  
  // 8. BRANCHES PAGE

  // Business operations pages — all records are branch-scoped and protected by RLS/RPC.
  async function customersPage(root) {
    if (!currentBranch) { root.innerHTML = '<div class="notice">Select an active branch first.</div>'; return; }
    root.innerHTML = '<div class="panel">Loading customers…</div>';
    const {data,error}=await cloud.from("customers").select("*").eq("branch_id",currentBranch).order("created_at",{ascending:false});
    if(error){root.innerHTML='<div class="notice">Customer module migration is required.</div>';return;}
    customerRows=data||[];
    root.innerHTML=`<div class="toolbar"><input id="customerSearch" placeholder="Search customer name / phone">${hasPermission("customers.manage") ? '<button class="btn primary" id="addCustomer">+ Add Customer</button>' : ""}<button class="btn outline" id="exportCustomers">Export CSV</button></div><div id="customerTable"></div>`;
    const draw=()=>{const q=$("customerSearch").value.toLowerCase();const rows=customerRows.filter(x=>(x.name+x.phone+x.email).toLowerCase().includes(q));$("customerTable").innerHTML=`<div class="table-wrap"><table class="data-table"><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Address</th><th>Action</th></tr></thead><tbody>${rows.map(x=>`<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.phone||"—")}</td><td>${esc(x.email||"—")}</td><td>${esc(x.address||"—")}</td><td>${hasPermission("customers.manage") ? '<button class="mini" data-edit-contact="${x.id}">Edit</button>' : "—"}</td></tr>`).join("")||'<tr><td colspan="5">No customers yet</td></tr>'}</tbody></table></div>`;};
    const edit=async row=>{const name=prompt("Customer name:",row?.name||"");if(name===null)return;const phone=prompt("Phone:",row?.phone||"")??"";const email=prompt("Email:",row?.email||"")??"";const address=prompt("Address:",row?.address||"")??"";const note=prompt("Note:",row?.note||"")??"";const {error}=await cloud.rpc("yukk_upsert_contact",{p_kind:"customer",p_id:row?.id||null,p_branch_id:currentBranch,p_name:name,p_phone:phone,p_email:email,p_address:address,p_note:note});if(error)return fail(error);toast("Customer saved");customersPage(root);};
    $("addCustomer")?.addEventListener("click",()=>edit(null));$("customerSearch").oninput=draw;$("exportCustomers").onclick=()=>exportCsv("customers.csv",[["Name","Phone","Email","Address"],...customerRows.map(x=>[x.name,x.phone,x.email,x.address])]);$("customerTable").onclick=e=>{const id=e.target.closest("[data-edit-contact]")?.dataset.editContact;if(id)edit(customerRows.find(x=>x.id===id));};draw();
  }

  async function suppliersPage(root) {
    if (!currentBranch) { root.innerHTML = '<div class="notice">Select an active branch first.</div>'; return; }
    root.innerHTML='<div class="panel">Loading suppliers…</div>';
    const {data,error}=await cloud.from("suppliers").select("*").eq("branch_id",currentBranch).order("created_at",{ascending:false});
    if(error){root.innerHTML='<div class="notice">Supplier module migration is required.</div>';return;}
    supplierRows=data||[];
    root.innerHTML=`<div class="toolbar"><input id="supplierSearch" placeholder="Search supplier name / phone">${hasPermission("suppliers.manage") ? '<button class="btn primary" id="addSupplier">+ Add Supplier</button>' : ""}<button class="btn outline" id="exportSuppliers">Export CSV</button></div><div id="supplierTable"></div>`;
    const draw=()=>{const q=$("supplierSearch").value.toLowerCase();const rows=supplierRows.filter(x=>(x.name+x.phone+x.email).toLowerCase().includes(q));$("supplierTable").innerHTML=`<div class="table-wrap"><table class="data-table"><thead><tr><th>Supplier</th><th>Phone</th><th>Email</th><th>Address</th><th>Action</th></tr></thead><tbody>${rows.map(x=>`<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.phone||"—")}</td><td>${esc(x.email||"—")}</td><td>${esc(x.address||"—")}</td><td>${hasPermission("suppliers.manage") ? '<button class="mini" data-edit-supplier="${x.id}">Edit</button>' : "—"}</td></tr>`).join("")||'<tr><td colspan="5">No suppliers yet</td></tr>'}</tbody></table></div>`;};
    const edit=async row=>{const name=prompt("Supplier name:",row?.name||"");if(name===null)return;const phone=prompt("Phone:",row?.phone||"")??"";const email=prompt("Email:",row?.email||"")??"";const address=prompt("Address:",row?.address||"")??"";const note=prompt("Note:",row?.note||"")??"";const {error}=await cloud.rpc("yukk_upsert_contact",{p_kind:"supplier",p_id:row?.id||null,p_branch_id:currentBranch,p_name:name,p_phone:phone,p_email:email,p_address:address,p_note:note});if(error)return fail(error);toast("Supplier saved");suppliersPage(root);};
    $("addSupplier")?.addEventListener("click",()=>edit(null));$("supplierSearch").oninput=draw;$("exportSuppliers").onclick=()=>exportCsv("suppliers.csv",[["Name","Phone","Email","Address"],...supplierRows.map(x=>[x.name,x.phone,x.email,x.address])]);$("supplierTable").onclick=e=>{const id=e.target.closest("[data-edit-supplier]")?.dataset.editSupplier;if(id)edit(supplierRows.find(x=>x.id===id));};draw();
  }

  async function purchasesPage(root) {
    if(!currentBranch){root.innerHTML='<div class="notice">Select an active branch first.</div>';return;}
    const [{data:rows,error},{data:suppliers}]=await Promise.all([cloud.from("purchase_orders").select("id,reference_no,status,subtotal,note,created_at,suppliers(name)").eq("branch_id",currentBranch).order("created_at",{ascending:false}).limit(300),cloud.from("suppliers").select("id,name").eq("branch_id",currentBranch).order("name")]);
    if(error){root.innerHTML='<div class="notice">Purchase module migration is required.</div>';return;}purchaseRows=rows||[];
    root.innerHTML=`<div class="toolbar">${hasPermission("purchases.manage") ? '<button class="btn primary" id="newPurchase">+ Receive Stock / New Purchase</button>' : ""}<button class="btn outline" id="exportPurchases">Export CSV</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Reference</th><th>Supplier</th><th>Date</th><th>Status</th><th>Total</th></tr></thead><tbody>${purchaseRows.map(x=>`<tr><td><b>${esc(x.reference_no)}</b></td><td>${esc(x.suppliers?.name||"—")}</td><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.status)}</td><td>${money(x.subtotal)}</td></tr>`).join("")||'<tr><td colspan="5">No purchase records</td></tr>'}</tbody></table></div>`;
    $("exportPurchases").onclick=()=>exportCsv("purchases.csv",[["Reference","Supplier","Date","Status","Total"],...purchaseRows.map(x=>[x.reference_no,x.suppliers?.name,x.created_at,x.status,x.subtotal])]);
    $("newPurchase")?.addEventListener("click",async()=>{const available=activeProducts();if(!available.length)return toast("Create products first");const productId=prompt("Enter product SKU or exact product name:\n"+available.map(p=>p.sku+" — "+p.name).join("\n"));if(!productId)return;const p=available.find(x=>x.sku.toLowerCase()===productId.toLowerCase()||x.name.toLowerCase()===productId.toLowerCase());if(!p)return toast("Product not found");const quantity=Number(prompt("Receive quantity:", "1"));if(!Number.isInteger(quantity)||quantity<=0)return toast("Invalid quantity");const cost=Number(prompt("Unit cost (USD):",String(p.cost_price||0)));if(!Number.isFinite(cost)||cost<0)return toast("Invalid cost");const supplierName=prompt("Supplier name (optional):\n"+(suppliers||[]).map(s=>s.name).join("\n"));const supplierMatch=(suppliers||[]).find(s=>s.name.toLowerCase()===String(supplierName||"").toLowerCase());if(supplierName&&supplierName.trim()&&!supplierMatch)return toast("Supplier not found");const supplierId=supplierMatch?.id||null;const ref=prompt("Reference number (optional):","")??"";const note=prompt("Note (optional):","")??"";const {error}=await cloud.rpc("yukk_receive_purchase",{p_branch_id:currentBranch,p_supplier_id:supplierId||null,p_reference_no:ref,p_note:note,p_items:[{product_id:p.id,quantity,unit_cost:cost}]});if(error)return fail(error);toast("Stock received successfully");await refresh();setPage("purchases");});
  }

  async function returnsPage(root) {
    if(!currentBranch){root.innerHTML='<div class="notice">Select an active branch first.</div>';return;}
    const {data:rows,error}=await cloud.from("sale_returns").select("id,reference_no,sale_id,reason,refund_method,total,created_at").eq("branch_id",currentBranch).order("created_at",{ascending:false}).limit(300);
    if(error){root.innerHTML='<div class="notice">Return module migration is required.</div>';return;}returnRows=rows||[];
    const eligible=sales.filter(s=>s.branch_id===currentBranch&&["paid","refunded"].includes(s.payment_status));
    root.innerHTML=`<div class="toolbar">${hasPermission("returns.manage") ? '<button class="btn primary" id="newReturn">+ Process Return / Refund</button>' : ""}<button class="btn outline" id="exportReturns">Export CSV</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Return Ref</th><th>Sale ID</th><th>Date</th><th>Method</th><th>Refund</th><th>Reason</th></tr></thead><tbody>${returnRows.map(x=>`<tr><td><b>${esc(x.reference_no)}</b></td><td>${esc(x.sale_id.slice(0,8))}</td><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.refund_method)}</td><td>${money(x.total)}</td><td>${esc(x.reason||"—")}</td></tr>`).join("")||'<tr><td colspan="6">No returns yet</td></tr>'}</tbody></table></div>`;
    $("exportReturns").onclick=()=>exportCsv("returns.csv",[["Reference","Sale ID","Date","Method","Refund","Reason"],...returnRows.map(x=>[x.reference_no,x.sale_id,x.created_at,x.refund_method,x.total,x.reason])]);
    $("newReturn")?.addEventListener("click",async()=>{if(!eligible.length)return toast("No eligible paid sales");const saleKey=prompt("Enter invoice number:\n"+eligible.map(s=>s.invoice_no).join("\n"));if(!saleKey)return;const sale=eligible.find(s=>s.invoice_no.toLowerCase()===saleKey.toLowerCase());if(!sale)return toast("Invoice not found");const lines=saleItems.filter(x=>x.sale_id===sale.id);const items=[];for(const line of lines){const already=returnRows.filter(r=>r.sale_id===sale.id);const qty=Number(prompt("Return quantity for "+line.product_name+" (sold "+line.quantity+") — enter 0 to skip","0"));if(!Number.isInteger(qty)||qty<0||qty>line.quantity)return toast("Invalid return quantity");if(qty)items.push({sale_item_id:line.id,quantity:qty});}if(!items.length)return toast("No return quantity entered");const reason=prompt("Return reason:","")??"";const method=prompt("Refund method (cash / bank transfer):","cash")||"cash";const {error}=await cloud.rpc("yukk_create_sale_return",{p_branch_id:currentBranch,p_sale_id:sale.id,p_reason:reason,p_refund_method:method,p_items:items});if(error)return fail(error);toast("Return processed and stock restored");await refresh();setPage("returns");});
  }

  async function shiftsPage(root) {
    if(!currentBranch){root.innerHTML='<div class="notice">Select an active branch first.</div>';return;}
    const {data,error}=await cloud.from("cashier_shifts").select("id,cashier_id,opening_cash,closing_cash,expected_cash,variance,status,note,opened_at,closed_at,profiles(full_name)").eq("branch_id",currentBranch).order("opened_at",{ascending:false}).limit(300);
    if(error){root.innerHTML='<div class="notice">Cashier shift module migration is required or shift permission is disabled.</div>';return;}shiftRows=data||[];
    const mine=shiftRows.find(x=>x.cashier_id===profile.id&&x.status==="open");
    root.innerHTML=`<div class="toolbar">${hasPermission("shifts.manage") ? (mine?`<button class="btn primary" id="closeShift">Close Current Shift</button>`:`<button class="btn primary" id="openShift">Open Cashier Shift</button>`) : ""}<button class="btn outline" id="exportShifts">Export CSV</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Cashier</th><th>Opened</th><th>Closed</th><th>Opening</th><th>Expected</th><th>Closing</th><th>Variance</th><th>Status</th></tr></thead><tbody>${shiftRows.map(x=>`<tr><td>${esc(x.profiles?.full_name||x.cashier_id.slice(0,8))}</td><td>${new Date(x.opened_at).toLocaleString()}</td><td>${x.closed_at?new Date(x.closed_at).toLocaleString():"—"}</td><td>${money(x.opening_cash)}</td><td>${x.expected_cash==null?"—":money(x.expected_cash)}</td><td>${x.closing_cash==null?"—":money(x.closing_cash)}</td><td>${x.variance==null?"—":money(x.variance)}</td><td><span class="pill ${x.status==="open"?"low":""}">${esc(x.status)}</span></td></tr>`).join("")||'<tr><td colspan="8">No shifts yet</td></tr>'}</tbody></table></div>`;
    $("exportShifts").onclick=()=>exportCsv("cashier-shifts.csv",[["Cashier","Opened","Closed","Opening","Expected","Closing","Variance","Status"],...shiftRows.map(x=>[x.profiles?.full_name,x.opened_at,x.closed_at,x.opening_cash,x.expected_cash,x.closing_cash,x.variance,x.status])]);
    $("openShift")?.addEventListener("click",async()=>{const opening=Number(prompt("Opening cash (USD):","0"));if(!Number.isFinite(opening)||opening<0)return toast("Invalid opening cash");const note=prompt("Note (optional):","")??"";const {error}=await cloud.rpc("yukk_open_cashier_shift",{p_branch_id:currentBranch,p_opening_cash:opening,p_note:note});if(error)return fail(error);await shiftsPage(root);});
    $("closeShift")?.addEventListener("click",async()=>{const closing=Number(prompt("Counted closing cash (USD):","0"));if(!Number.isFinite(closing)||closing<0)return toast("Invalid closing cash");const {data,error}=await cloud.rpc("yukk_close_cashier_shift",{p_shift_id:mine.id,p_closing_cash:closing,p_note:null});if(error)return fail(error);toast("Shift closed. Expected: "+money(data.expected_cash)+" | Variance: "+money(data.variance));await shiftsPage(root);});
  }

  function branchesPage(root) {
    const canManageBranches = profile?.role === "admin";
    const visible = branches;
    if (isOwner()) {
      root.innerHTML = `<div class="notice">${lang === "km" ? "Owner មិនមានសិទ្ធិមើល ឬគ្រប់គ្រង Branch របស់ Admin ទេ។" : "Owner cannot view or manage Admin branches."}</div>`;
      return;
    }
    root.innerHTML = `
      <div class="section-row">
        <div><h2>${t("nav_branches")}</h2><p class="muted">${canManageBranches ? "Manage your business branches" : "Your assigned branches"}</p></div>
        ${canManageBranches ? `<button class="btn primary" id="addBranch">${svgIcon("plus")} Add Branch</button>` : ""}
      </div>
      <div class="branch-cards">
        ${visible.map(b => `
          <div class="branch-card">
            <span class="pill ${b.is_active ? "" : "out"}">${b.is_active ? "Active" : "Inactive"}</span>
            <h3>${esc(b.name)}</h3>
            <p>${esc(b.address || "Cambodia")} ${b.phone ? "· " + esc(b.phone) : ""}</p>
            <div class="row-actions branch-actions">
              ${b.is_active ? `<button class="btn ghost" data-open="${b.id}">${lang === "km" ? "បើកសាខានេះ" : "Switch to Branch"}</button>` : ""}
              ${canManageBranches ? `<button class="mini" data-branch-edit="${b.id}">Edit</button><button class="mini" data-branch-toggle="${b.id}" data-active="${b.is_active}">${b.is_active ? "Deactivate" : "Activate"}</button>` : ""}
            </div>
          </div>
        `).join("") || `<div class="empty">${t("no_data")}</div>`}
      </div>
    `;
    root.querySelectorAll("[data-open]").forEach(b => b.onclick = () => {
      $("branchSelect").value = b.dataset.open;
      currentBranch = b.dataset.open;
      refresh().then(() => setPage("dashboard")).catch(fail);
    });
    if (canManageBranches) {
      $("addBranch").onclick = async () => {
        const name = prompt("Branch name:"); if (!name?.trim()) return;
        const address = prompt("Address (optional):") || "";
        const phone = prompt("Phone (optional):") || "";
        const branchPayload = { name: name.trim(), address, phone, is_active: true, owner_admin_id: profile.id };
        const { error } = await cloud.from("branches").insert(branchPayload);
        if (error) return fail(error);
        await logActivity("branch_created", "branch", { name: name.trim() });
        await refresh(); toast("Branch created");
      };
      root.querySelectorAll("[data-branch-edit]").forEach(btn => btn.onclick = async () => {
        const branch = allBranches.find(x => x.id === btn.dataset.branchEdit); if (!branch) return;
        const name = prompt("Branch name:", branch.name); if (name === null || !name.trim()) return;
        const address = prompt("Address:", branch.address || ""); if (address === null) return;
        const phone = prompt("Phone:", branch.phone || ""); if (phone === null) return;
        const { error } = await cloud.from("branches").update({ name: name.trim(), address, phone }).eq("id", branch.id);
        if (error) return fail(error);
        await logActivity("branch_updated", "branch", { branch_id: branch.id, name: name.trim() });
        await refresh(); render(); toast("Branch updated");
      });
      root.querySelectorAll("[data-branch-toggle]").forEach(btn => btn.onclick = async () => {
        const active = btn.dataset.active !== "true";
        if (!confirm(active ? "Activate this branch?" : "Deactivate this branch?")) return;
        const { error } = await cloud.from("branches").update({ is_active: active }).eq("id", btn.dataset.branchToggle);
        if (error) return fail(error);
        await logActivity(active ? "branch_activated" : "branch_deactivated", "branch", { branch_id: btn.dataset.branchToggle });
        await refresh(); render(); toast(active ? "Branch activated" : "Branch deactivated");
      });
    }
  }

  // 9. STAFF & ROLE MANAGEMENT (Connected to Edge Function)
  function staffPage(root) {
    if (!isAdminOrOwner()) {
      root.innerHTML = `<div class="notice">Admin or Owner access required.</div>`;
      return;
    }
    root.innerHTML = `
      <div class="section-row">
        <div>
          <h2>${t("nav_staff")}</h2>
          <p class="muted">${lang === "km" ? "គ្រប់គ្រងគណនី Owner / Admin / Staff និងសិទ្ធិតាមសាខា" : "Manage Owner, Admin & Staff accounts and branch access"}</p>
        </div>
        <button class="btn primary" id="openAddStaff">${svgIcon("plus")} ${t("add_staff_title")}</button>
      </div>
      <div class="panel staff-fullwidth-panel">
        <div class="table-wrap staff-fullwidth-wrap">
          <table class="data-table staff-fullwidth-table">
            <thead><tr><th>FULL NAME</th><th>USERNAME</th><th>ROLE</th><th>ASSIGNED BRANCHES</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
            <tbody>
              ${staffList.map(u => {
                const assignedIds = staffBranchMap.filter(m => m.user_id === u.id).map(m => m.branch_id);
                const assignedNames = u.role === "owner"
                  ? (lang === "km" ? "គ្រប់សាខាទាំងអស់ (All Branches)" : "All Branches")
                  : (isOwner() ? (lang === "km" ? "លាក់ព័ត៌មាន Branch" : "Branch details hidden") : (assignedIds.map(id => branchName(id)).join(", ") || "—"));
                const permissionOptions = u.role === "admin" ? PERMISSIONS : STAFF_PERMISSIONS;
                return `
                  <tr>
                    <td><b>${esc(u.full_name || "User")}</b></td>
                    <td><code>${esc(u.username || "—")}</code></td>
                    <td><span class="pill role-${esc(u.role)}">${esc(u.role === "cashier" ? "STAFF" : u.role.toUpperCase())}</span></td>
                    <td>${esc(assignedNames)}</td>
                    <td><span class="pill ${u.is_active ? "" : "out"}">${u.is_active ? "Active" : "Inactive"}</span></td>
                    <td class="staff-actions-cell">
                      ${u.role === "owner" ? "—" : `<div class="staff-action-row" role="group" aria-label="Staff actions">
                        <button type="button" class="staff-action-btn" data-user-edit="${u.id}" aria-label="Edit staff" title="Edit">${'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5M4 20l4.2-.8L19 8.4a2.1 2.1 0 0 0-3-3L5.2 16.2 4 20Z"/></svg>'}</button>
                        <button type="button" class="staff-action-btn ${u.is_active ? "is-warning" : "is-success"}" data-user-toggle="${u.id}" data-active="${u.is_active}" aria-label="${u.is_active ? "Deactivate" : "Activate"} staff" title="${u.is_active ? "Deactivate" : "Activate"}">${u.is_active ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7V5Z"/></svg>'}</button>
                        <button type="button" class="staff-action-btn" data-user-reset="${u.id}" aria-label="Reset password" title="Reset password">${'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m11 12 8-8m-3 3 3 3m-6 0 3 3"/></svg>'}</button>
                        <button type="button" class="staff-action-btn is-danger" data-user-delete="${u.id}" aria-label="Delete staff" title="Delete">${'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/></svg>'}</button>
                        ${u.role === "owner" || !isAdminOrOwner() ? "" : `<div class="staff-permission-menu"><button type="button" class="staff-action-btn staff-permission-trigger" aria-label="Permissions" title="Permissions" aria-expanded="false">${svgIcon("shield")}</button><div class="staff-action-popover" style="display:none"><div class="staff-permission-title">Permissions</div><div class="permission-grid">${permissionOptions.map(([key,label]) => { const row=userPermissionRows.find(x=>x.user_id===u.id && x.permission_key===key); const defaultOn = u.role === "admin" ? key !== "finance.manage" : ["dashboard.view","pos.use","products.view","inventory.view"].includes(key); const on=row ? row.enabled : defaultOn; return `<label class="permission-toggle"><span>${esc(label)}</span><input type="checkbox" data-permission-user="${u.id}" data-permission-key="${key}" ${on?"checked":""}></label>`; }).join("")}</div></div></div>`}
                      </div>`}
                    </td>
                  </tr>
                `;
              }).join("") || `<tr><td colspan="5" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
    $("openAddStaff").onclick = openStaffModal;
    // Permissions popup: stable body portal, anchored directly below its trigger.
    document.querySelectorAll(".staff-action-popover[data-permission-portal]").forEach(menu => menu.remove());
    const closePermissionMenus = () => {
      document.querySelectorAll(".staff-permission-trigger[aria-expanded='true']").forEach(button => {
        button.setAttribute("aria-expanded", "false");
        if (button._permissionMenu) button._permissionMenu.style.setProperty("display", "none", "important");
      });
    };
    const positionPermissionMenu = (trigger, menu) => {
      if (!trigger.isConnected || !menu.isConnected) return;
      const rect = trigger.getBoundingClientRect();
      const gap = 5;
      const margin = 8;
      const width = Math.min(220, Math.max(180, window.innerWidth - margin * 2));
      // Center the popup directly under the Permissions SVG button.
      const centeredLeft = rect.left + (rect.width / 2) - (width / 2);
      const left = Math.max(margin, Math.min(centeredLeft, window.innerWidth - width - margin));
      const roomBelow = window.innerHeight - rect.bottom - gap - margin;
      const maxHeight = Math.min(460, Math.max(120, roomBelow));
      menu.style.setProperty("left", left + "px", "important");
      menu.style.setProperty("top", (rect.bottom + gap) + "px", "important");
      menu.style.setProperty("width", width + "px", "important");
      menu.style.setProperty("max-height", maxHeight + "px", "important");
    };
    root.querySelectorAll(".staff-permission-menu").forEach(container => {
      const trigger = container.querySelector(".staff-permission-trigger");
      const menu = container.querySelector(".staff-action-popover");
      if (!trigger || !menu) return;
      trigger._permissionMenu = menu;
      menu.style.setProperty("display", "none", "important");
      trigger.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        const wasOpen = trigger.getAttribute("aria-expanded") === "true";
        closePermissionMenus();
        if (wasOpen) return;
        if (menu.parentNode !== document.body) document.body.appendChild(menu);
        menu.dataset.permissionPortal = "true";
        menu.style.setProperty("position", "fixed", "important");
        menu.style.setProperty("inset", "auto", "important");
        menu.style.setProperty("right", "auto", "important");
        menu.style.setProperty("bottom", "auto", "important");
        menu.style.setProperty("z-index", "2147483647", "important");
        menu.style.setProperty("display", "flex", "important");
        menu.style.setProperty("visibility", "visible", "important");
        menu.style.setProperty("opacity", "1", "important");
        menu.style.setProperty("box-sizing", "border-box", "important");
        positionPermissionMenu(trigger, menu);
        trigger.setAttribute("aria-expanded", "true");
      };
      menu.onclick = event => event.stopPropagation();
    });
    if (!document._yukkPermissionOutsideBound) {
      document._yukkPermissionOutsideBound = true;
      document.addEventListener("click", event => {
        const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
        if (target?.closest?.(".staff-action-popover[data-permission-portal]")) return;
        if (target?.closest?.(".staff-permission-trigger")) return;
        closePermissionMenus();
      });
    }
    if (!window._yukkPermissionPositionBound) {
      window._yukkPermissionPositionBound = true;
      const repositionOpenPermissionMenus = () => {
        document.querySelectorAll(".staff-permission-trigger[aria-expanded='true']").forEach(button => {
          if (button._permissionMenu) positionPermissionMenu(button, button._permissionMenu);
        });
      };
      window.addEventListener("resize", repositionOpenPermissionMenus);
      window.addEventListener("scroll", repositionOpenPermissionMenus, true);
    }
    document.querySelectorAll("[data-permission-user]").forEach(input => input.onchange = async () => { input.disabled=true; try { const {error}=await cloud.rpc(isOwner() ? "owner_set_user_permission" : "admin_set_staff_permission",{p_user_id:input.dataset.permissionUser,p_permission_key:input.dataset.permissionKey,p_enabled:input.checked}); if(error) throw error; const row=userPermissionRows.find(x=>x.user_id===input.dataset.permissionUser && x.permission_key===input.dataset.permissionKey); if(row) row.enabled=input.checked; else userPermissionRows.push({user_id:input.dataset.permissionUser,permission_key:input.dataset.permissionKey,enabled:input.checked}); toast("Permission updated"); } catch(error) { input.checked=!input.checked; fail(error); } finally { input.disabled=false; } });
    root.querySelectorAll("[data-user-edit]").forEach(btn => btn.onclick = async () => {
      const user = staffList.find(x => x.id === btn.dataset.userEdit);
      if (!user) return;
      const fullName = prompt("Full name:", user.full_name || ""); if (fullName === null) return;
      const username = prompt("Username:", user.username || ""); if (username === null) return;
      if (isOwner()) { try { await manageUser({ action: "update", user_id: user.id, full_name: fullName, username }); } catch (error) { fail(error); } return; }
      const currentIds = staffBranchMap.filter(x => x.user_id === user.id).map(x => x.branch_id);
      const currentNames = currentIds.map(id => branches.find(b => b.id === id)?.name).filter(Boolean).join(", ");
      const branchText = prompt("Assigned branch names, separated by commas:", currentNames);
      if (branchText === null) return;
      const wantedNames = branchText.split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
      const branchIds = branches.filter(b => wantedNames.includes(b.name.toLowerCase())).map(b => b.id);
      if (!branchIds.length) return toast("Select at least one valid branch name");
      try { await manageUser({ action: "update", user_id: user.id, full_name: fullName, username, branch_ids: branchIds }); }
      catch (error) { fail(error); }
    });
    root.querySelectorAll("[data-user-toggle]").forEach(btn => btn.onclick = async () => {
      const next = btn.dataset.active !== "true";
      if (!confirm(next ? "Activate this account?" : "Deactivate this account?")) return;
      await manageUser({ action: "set_active", user_id: btn.dataset.userToggle, is_active: next });
    });
    root.querySelectorAll("[data-user-delete]").forEach(btn => btn.onclick = async () => {
      if (!confirm("Delete this user permanently? This cannot be undone.")) return;
      btn.disabled = true;
      try {
        await manageUser({ action: "delete", user_id: btn.dataset.userDelete });
      } catch (err) {
        console.error("User deletion failed:", err);
        toast(err.message || "Could not delete user");
      } finally {
        btn.disabled = false;
      }
    });
    root.querySelectorAll("[data-user-reset]").forEach(btn => btn.onclick = async () => {
      const pw = prompt("Enter new password (minimum 8 characters):");
      if (pw === null) return;
      if (pw.length < 8) return toast("Password must be at least 8 characters");
      await manageUser({ action: "reset_password", user_id: btn.dataset.userReset, password: pw });
    });
  }

  // Always attach the signed-in user's current access token to protected Edge Function calls.
  async function invokeAuthenticatedFunction(functionName, payload) {
    if (!cloud?.auth || !cloud?.functions) throw new Error("Supabase client is not ready. Please reload and sign in again.");

    let { data: sessionData, error: sessionError } = await cloud.auth.getSession();
    if (sessionError) throw new Error("Could not read login session: " + sessionError.message);

    let session = sessionData?.session;
    const expiresSoon = session?.expires_at && session.expires_at <= Math.floor(Date.now() / 1000) + 60;
    if (!session?.access_token || expiresSoon) {
      const refreshed = await cloud.auth.refreshSession();
      if (refreshed.error || !refreshed.data?.session?.access_token) {
        throw new Error("Login session expired. Please sign out and sign in again.");
      }
      session = refreshed.data.session;
    }

    return await cloud.functions.invoke(functionName, {
      body: payload,
      headers: { Authorization: "Bearer " + session.access_token }
    });
  }

  async function edgeFunctionErrorMessage(error) {
    if (!error) return "Edge Function failed";
    const context = error.context;
    if (context && typeof context.clone === "function") {
      try {
        const response = context.clone();
        const body = await response.json();
        return body?.error || body?.message || error.message || "Edge Function failed";
      } catch (_) {
        try {
          const response = context.clone();
          const bodyText = await response.text();
          if (bodyText) return bodyText.slice(0, 500);
        } catch (_) {}
      }
    }
    return error.message || "Edge Function failed";
  }

  async function manageUser(payload) {
    const { data, error } = await invokeAuthenticatedFunction("manage-user", payload);
    if (error || data?.error) throw new Error(data?.error || await edgeFunctionErrorMessage(error));
    await logActivity(`user_${payload.action}`, "user", { target_user_id: payload.user_id });
    await loadStaffData(); render();
    toast(data?.message || "User updated");
  }

  function openStaffModal() {
    $("staffForm").reset();
    $("staffFormMsg").textContent = "";
    // Only Owner can create Admin accounts; Admin can create Staff accounts
    $("sRole").innerHTML = isOwner()
      ? `<option value="admin">Admin (Separate Business & Main Branch)</option>`
      : `<option value="staff">Staff (POS & Sales)</option>`;

    const branchOptions = branches.map(b => `
      <label class="check-item">
        <input type="checkbox" name="staffBranches" value="${b.id}" ${b.id === currentBranch ? "checked" : ""}>
        <span>${esc(b.name)}</span>
      </label>
    `).join("");
    $("sBranchCheckboxes").innerHTML = branchOptions;
    const branchAssignment = $("sBranchCheckboxes").parentElement;
    const updateBranchAssignment = () => {
      const adminAutoBranch = isOwner() && $("sRole").value === "admin";
      branchAssignment.classList.toggle("hidden", adminAutoBranch);
      $("sBranchCheckboxes").innerHTML = adminAutoBranch
        ? '<p class="muted">A separate Main Branch will be created automatically for this Admin.</p>'
        : branchOptions;
    };
    $("sRole").onchange = updateBranchAssignment;
    updateBranchAssignment();
    $("staffDialog").showModal();
  }

  async function createStaffAccount(e) {
    e.preventDefault();
    const btn = $("saveStaffBtn");
    const msg = $("staffFormMsg");
    msg.textContent = "";
    const selectedBranches = Array.from(document.querySelectorAll('input[name="staffBranches"]:checked')).map(cb => cb.value);
    const creatingAdmin = isOwner() && $("sRole").value === "admin";
    if (!creatingAdmin && !selectedBranches.length) {
      msg.textContent = lang === "km" ? "សូមជ្រើសរើសយ៉ាងហោចណាស់ ១ សាខា!" : "Please select at least one branch.";
      return;
    }

    btn.disabled = true;
    btn.textContent = lang === "km" ? "កំពុងបង្កើត..." : "Creating...";

    try {
      const payload = {
        username: $("sUsername").value.trim().toLowerCase(),
        password: $("sPassword").value,
        full_name: $("sFullName").value.trim(),
        role: $("sRole").value,
        branch_ids: creatingAdmin ? [] : selectedBranches
      };

      // Invoke deployed Supabase Edge Function (create-user)
      const fnName = cfg.createUserEdgeFunction || "create-user";
      const { data, error } = await invokeAuthenticatedFunction(fnName, payload);

      if (error) throw new Error(await edgeFunctionErrorMessage(error));
      if (data?.error) throw new Error(data.error);

      $("staffDialog").close();
      await logActivity("user_created", "user", { username: payload.username, role: payload.role, branch_ids: data?.user?.branch_ids || selectedBranches });
      await loadStaffData();
      render();
      toast(lang === "km" ? "បង្កើតគណនីបុគ្គលិកជោគជ័យ!" : "User account created!");
    } catch (err) {
      console.error(err);
      msg.textContent = err.message || "Failed to create account";
    } finally {
      btn.disabled = false;
      btn.textContent = t("create_account_btn");
    }
  }

  // Each Admin owns an isolated USD/KHR rate. Staff inherit their Admin's rate.
  async function getExchangeRateAdminId() {
    if (profile?.role === "admin") return profile.id;
    if (profile?.role !== "cashier") return null;
    const { data: memberships, error: membershipError } = await cloud
      .from("user_branches").select("branch_id").eq("user_id", profile.id);
    if (membershipError) throw membershipError;
    const branchIds = [...new Set((memberships || []).map(row => row.branch_id).filter(Boolean))];
    if (!branchIds.length) return null;
    const { data: ownedBranches, error: branchError } = await cloud
      .from("branches").select("owner_admin_id").in("id", branchIds);
    if (branchError) throw branchError;
    const adminIds = [...new Set((ownedBranches || []).map(row => row.owner_admin_id).filter(Boolean))];
    if (adminIds.length !== 1) throw new Error("Staff branches must belong to one Admin business to load its exchange rate.");
    return adminIds[0];
  }

  async function loadExchangeRate() {
    exchangeRate = 4100;
    if (!profile || profile.role === "owner") return;
    const adminId = await getExchangeRateAdminId();
    if (!adminId) return;
    const { data, error } = await cloud.from("admin_exchange_rates")
      .select("usd_khr_rate").eq("admin_id", adminId).maybeSingle();
    if (error) throw error;
    const rate = Number(data?.usd_khr_rate);
    if (Number.isFinite(rate) && rate >= 1 && rate <= 1000000) exchangeRate = rate;
  }

  async function saveExchangeRate() {
    if (profile?.role !== "admin") return toast(lang === "km" ? "មានតែ Admin អាចកែអត្រាប្តូរប្រាក់របស់ខ្លួនបាន" : "Only the Admin can change this business exchange rate");
    const input = $("exchangeRateInput");
    const rate = Number(input?.value);
    if (!Number.isFinite(rate) || rate < 1 || rate > 1000000) return toast(lang === "km" ? "សូមបញ្ចូលអត្រាប្តូរប្រាក់ឱ្យបានត្រឹមត្រូវ" : "Enter a valid exchange rate");
    const button = $("saveExchangeRate");
    if (button) button.disabled = true;
    try {
      const { error } = await cloud.from("admin_exchange_rates").upsert({
        admin_id: profile.id, usd_khr_rate: rate, updated_by: profile.id,
        updated_at: new Date().toISOString()
      }, { onConflict: "admin_id" });
      if (error) throw error;
      exchangeRate = rate;
      render();
      toast(t("exchange_rate_saved"));
    } catch (error) {
      console.error(error);
      toast(error.message || "Failed to save exchange rate");
    } finally {
      const current = $("saveExchangeRate");
      if (current) current.disabled = false;
    }
  }

  // 10. SETTINGS PAGE
  function settingsPage(root) {
    const canEditExchangeRate = profile?.role === "admin";
    const canViewExchangeRate = profile?.role === "admin" || profile?.role === "cashier";
    root.innerHTML = `
      <div class="panel exchange-rate-panel">
        <div class="section-row"><div><h2>${t("exchange_rate_title")}</h2><p class="muted">${t("exchange_rate_desc")}</p></div></div>
        ${canViewExchangeRate ? `
          <div class="exchange-rate-form">
            <label class="field-label" for="exchangeRateInput">${t("exchange_rate_label")}</label>
            <div class="exchange-rate-input-row">
              <input id="exchangeRateInput" type="number" min="1" max="1000000" step="1" value="${exchangeRate}" ${canEditExchangeRate ? "" : "disabled"} />
              ${canEditExchangeRate ? `<button type="button" class="btn primary" id="saveExchangeRate">${t("save_exchange_rate")}</button>` : ""}
            </div>
            <p class="muted exchange-rate-example">${canEditExchangeRate ? t("exchange_rate_example") : t("exchange_rate_readonly")}</p>
            <p class="exchange-rate-preview"><b>${money(1)}</b></p>
          </div>
        ` : `<p class="muted">${t("exchange_rate_owner_notice")}</p>`}
      </div>
      <div class="panel appearance-panel">
        <div class="section-row"><div><h2>${t("appearance")}</h2><p class="muted">${t("appearance_desc")}</p></div></div>
        <div class="theme-switcher" role="group" aria-label="Choose appearance">
          <button type="button" class="theme-option" data-theme-value="light"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg><span>${t("theme_light")}</span></button>
          <button type="button" class="theme-option" data-theme-value="dark"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.9 13A8.5 8.5 0 0 1 11 3.1 8.5 8.5 0 1 0 20.9 13Z"/></svg><span>${t("theme_dark")}</span></button>
          <button type="button" class="theme-option" data-theme-value="system"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></svg><span>${t("theme_system")}</span></button>
        </div>
      </div>
      <div class="panel">
        <h2>YUKK POS V5.6.0 — Cloud Status</h2>
        <p><span class="live-dot">● Connected to Supabase Cloud</span></p>
        <p class="muted">Account: <b>${esc(profile?.full_name || "User")}</b> (${esc(profile?.role?.toUpperCase() || "")})</p>
        <p class="muted">Supabase Endpoint: <code>${esc(cfg.supabaseUrl)}</code></p>
        <div class="notice">
          Security Active: Role-Based Access Control (Owner / Admin / Staff), Branch Isolation (RLS), Protected RPCs, and Edge Function User Provisioning.
        </div>
      </div>
      <div class="panel" style="margin-top:18px">
        <div class="section-row"><h2>Activity Log</h2><button class="btn outline" id="refreshActivity">Refresh</button></div>
        <div id="activityLogs" class="muted">Loading activity log…</div>
      </div>
    `;
    const loadLogs = async () => {
      const box = $("activityLogs"); if (!box) return;
      const { data, error } = await cloud.rpc("yukk_get_activity_logs", { p_limit: 100 });
      if (error) { box.textContent = "Activity log RPC is not deployed or permission is unavailable."; return; }
      box.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead><tbody>${(data || []).map(x => `<tr><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.full_name || x.username || x.user_id)}</td><td>${esc(x.action)}</td><td>${esc(x.entity || "")}</td><td><code>${esc(JSON.stringify(x.metadata || {}))}</code></td></tr>`).join("") || `<tr><td colspan="5">No activity yet</td></tr>`}</tbody></table></div>`;
    };
    root.querySelectorAll("[data-theme-value]").forEach(button => { button.addEventListener("click", () => setThemePreference(button.dataset.themeValue)); });
    applyTheme();
    $("refreshActivity").onclick = loadLogs;
    $("saveExchangeRate")?.addEventListener("click", saveExchangeRate);
    loadLogs();
  }

  // App Lifecycle & Auth
  async function refresh() {
    await loadExchangeRate();
    // Load the signed-in user's overrides BEFORE loading data or deciding access.
    if (profile) {
      const { data, error } = await cloud.from("user_permissions")
        .select("permission_key,enabled").eq("user_id", profile.id);
      if (error) throw error;
      myPermissionRows = data || [];
    }
    await loadCore();
    if (hasPermission("sales.view") || hasPermission("reports.view")) await loadSaleItems();
    else saleItems = [];
    if (isAdminOrOwner()) {
      await loadStaffData();
    } else {
      staffList = [];
      staffBranchMap = [];
      userPermissionRows = [];
    }
    render();
  }

  async function showApp(user) {
    const { data: prof, error } = await cloud.from("profiles").select("id,full_name,role,is_active").eq("id", user.id).single();
    if (error) throw error;
    if (!prof.is_active) throw new Error("Account is inactive. Contact Owner.");
    profile = prof;

    $("userName").textContent = prof.full_name || user.email;
    $("userRoleBadge").textContent = prof.role;
    $("userAvatar").textContent = (prof.full_name || "Y").charAt(0).toUpperCase();

    await refresh();

    const pagePermission = { dashboard:"dashboard.view", pos:"pos.use", products:"products.view", inventory:"inventory.view", sales:"sales.view", reports:"reports.view", branches:"branches.manage", staff:"staff.manage", settings:"settings.manage", customers:"customers.view", suppliers:"suppliers.view", purchases:"purchases.view", returns:"returns.view", shifts:"shifts.view" };
    document.querySelectorAll(".nav-link").forEach(el => {
      const key = pagePermission[el.dataset.page];
      const ownerBlockedPage = isOwner() && !OWNER_PAGES.has(el.dataset.page);
      el.classList.toggle("hidden", ownerBlockedPage || (!!key && !hasPermission(key)));
    });
    $("branchSelect")?.closest(".branch-box")?.classList.toggle("hidden", isOwner());
    const availablePages = isOwner()
      ? ["dashboard","staff","settings"]
      : ["dashboard","pos","products","inventory","sales","reports","branches","staff","settings","customers","suppliers","purchases","returns","shifts"];
    page = availablePages.find(name => hasPermission(pagePermission[name])) || "no-access";
    document.querySelectorAll(".nav-link").forEach(el => el.classList.toggle("active", el.dataset.page === page));
    updatePageHeader();
    render();
    $("loginScreen").classList.add("hidden");
    $("appShell").classList.remove("hidden");
    applyLanguage(lang);
  }

  async function signIn(e) {
    e.preventDefault();
    const identity = $("email").value.trim();
    const password = $("password").value;
    const message = $("loginMessage");
    message.textContent = lang === "km" ? "កំពុងចូលប្រើ..." : "Signing in...";
    let authenticated = false;
    try {
      let user = null;
      if (identity.includes("@")) {
        // Owner account: normal Supabase email/password authentication.
        const { data, error } = await cloud.auth.signInWithPassword({
          email: identity,
          password
        });
        if (error) throw error;
        user = data.user;
      } else {
        // Admin/Staff account: resolve username on the server, never in the browser.
        const fnName = cfg.usernameLoginEdgeFunction || "username-login";
        const { data, error } = await cloud.functions.invoke(fnName, {
          body: { username: identity.toLowerCase(), password }
        });
        if (error) throw new Error(data?.error || error.message || "Username login failed");
        if (data?.error) throw new Error(data.error);
        if (!data?.session?.access_token || !data?.session?.refresh_token) {
          throw new Error("Login service did not return a valid session");
        }
        const { data: sessionData, error: sessionError } = await cloud.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token
        });
        if (sessionError) throw sessionError;
        user = sessionData.user;
      }
      if (!user) throw new Error("Could not load authenticated user");
      authenticated = true;
      try {
        await showApp(user);
      } catch (appError) {
        console.error("YUKK POS dashboard initialization failed:", appError);
        message.textContent = (lang === "km"
          ? "បានចូលគណនីហើយ ប៉ុន្តែ Dashboard មិនអាចផ្ទុកបាន៖ "
          : "Signed in, but the dashboard could not load: ") + (appError?.message || "Unknown error");
        return;
      }
      await logActivity("login", "auth", { role: profile?.role || null });
    } catch (err) {
      message.textContent = err.message || (lang === "km" ? "ចូលប្រើមិនបានជោគជ័យ" : "Sign in failed");
      if (!authenticated) await cloud.auth.signOut();
    }
  }

  async function logout() {
    await logActivity("logout", "auth", { role: profile?.role || null });
    await cloud.auth.signOut();
    profile = null;
    cart = [];
    $("appShell").classList.add("hidden");
    $("loginScreen").classList.remove("hidden");
  }

  async function boot() {
    if (!cloud) {
      $("loginMessage").textContent = "Supabase configuration is missing.";
      return;
    }
    $("todayLabel").textContent = new Date().toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    applyLanguage(lang);
    applyTheme();
    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      navigator.serviceWorker.register("./sw.js").catch(err => console.warn("PWA service worker registration failed", err));
    }
    const updateConnectionStatus = () => {
      const status = $("connectionStatus");
      if (status) status.textContent = navigator.onLine ? (lang === "km" ? "● ភ្ជាប់ Cloud" : "● Online") : (lang === "km" ? "● គ្មាន Internet" : "● Offline");
    };
    updateConnectionStatus();
    window.addEventListener("offline", () => { updateConnectionStatus(); toast(lang === "km" ? "គ្មានការតភ្ជាប់ Internet" : "You are offline"); });
    window.addEventListener("online", () => { updateConnectionStatus(); toast(lang === "km" ? "បានភ្ជាប់ Internet វិញ" : "Connection restored"); });

    // Language switchers
    document.querySelectorAll(".lang-btn, .lang-chip").forEach(btn => {
      btn.addEventListener("click", () => applyLanguage(btn.dataset.lang));
    });
    document.querySelectorAll("[data-currency]").forEach(button => {
      button.addEventListener("click", () => setDisplayCurrency(button.dataset.currency));
    });
    applyCurrency();

    $("loginForm").addEventListener("submit", e => signIn(e).catch(fail));
    $("logoutBtn").onclick = () => logout().catch(fail);
    $("mainNav").onclick = e => {
      const b = e.target.closest("[data-page]");
      if (b) setPage(b.dataset.page);
    };
    $("branchSelect").onchange = () => {
      currentBranch = $("branchSelect").value;
      cart = [];
      discountAmount = 0;
      render();
    };
    $("menuBtn").onclick = () => $("sidebar").classList.toggle("open");

    // Product Modal
    $("productForm").addEventListener("submit", e => saveProduct(e).catch(fail));
    $("closeProduct").onclick = $("cancelProduct").onclick = () => $("productDialog").close();
    $("scanForProductBtn").onclick = () => startBarcodeScanner("product");

    // Scanner Modal
    $("closeScanner").onclick = stopBarcodeScanner;

    // Staff Modal
    $("staffForm").addEventListener("submit", e => createStaffAccount(e).catch(fail));
    $("closeStaff").onclick = $("cancelStaff").onclick = () => $("staffDialog").close();

    // ABA PayWay QR Modal
    $("closeAbaPayment").onclick = () => $("abaPaymentDialog").close();
    $("abaPaymentDialog").addEventListener("cancel", () => {
      // Closing the dialog does not cancel the provider transaction; status polling continues.
    });

    // Receipt Modal
    $("closeReceipt").onclick = $("closeReceiptBtn").onclick = () => $("receiptDialog").close();
    $("printReceiptBtn").onclick = () => window.print();

    const { data: { session } } = await cloud.auth.getSession();
    if (session) {
      try {
        await showApp(session.user);
      } catch (e) {
        console.error("YUKK POS session restore failed:", e);
        $("loginMessage").textContent = (lang === "km"
          ? "បានរកឃើញ Session ប៉ុន្តែ Dashboard មិនអាចផ្ទុកបាន៖ "
          : "Session found, but the dashboard could not load: ") + (e?.message || "Unknown error");
      }
    }
  }

  boot().catch(fail);
})();
 + Number(usd || 0).toFixed(2) + '</small></span>';
  const currencyLabel = key => t(key).replace(/\(\$\)/g, "(" + currencySymbol() + ")");
  const today = () => new Date().toLocaleDateString("en-CA");

  // App State
  let lang = localStorage.getItem("yukk_pos_lang") || "km";
  let profile = null;
  let branches = [];
  let allBranches = [];
  let userBranchIds = [];
  let products = [];
  let inventory = [];
  let sales = [];
  let saleItems = [];
  let stockMovements = [];
  let expenseRecords = [];
  let customerRows = [], supplierRows = [], purchaseRows = [], returnRows = [], shiftRows = [];
  let staffList = [];
  let staffBranchMap = [];
  let userPermissionRows = [];
  let myPermissionRows = [];
  const PERMISSIONS = [["dashboard.view","Dashboard"],["pos.use","POS / Checkout"],["products.view","View Products"],["products.manage","Add / Edit Products"],["inventory.view","View Inventory"],["inventory.adjust","Adjust Stock"],["inventory.transfer","Stock Transfer"],["sales.view","Sales History"],["reports.view","Reports"],["branches.manage","Manage Branches"],["staff.manage","Manage Staff"],["settings.manage","Settings"],["finance.view","View Finance"],["finance.manage","Record Income / Expenses"],["customers.view","View Customers"],["customers.manage","Manage Customers"],["suppliers.view","View Suppliers"],["suppliers.manage","Manage Suppliers"],["purchases.view","View Purchases"],["purchases.manage","Receive Purchases"],["returns.view","View Returns"],["returns.manage","Process Returns"],["shifts.view","View Cashier Shifts"],["shifts.manage","Manage Cashier Shifts"]];
  const STAFF_PERMISSIONS = [["dashboard.view","Dashboard"],["pos.use","POS / Checkout"],["products.view","View Products"],["inventory.view","View Inventory"],["inventory.adjust","Adjust Stock"],["sales.view","Sales History"],["reports.view","Reports"],["customers.view","View Customers"],["customers.manage","Manage Customers"],["shifts.view","View Cashier Shifts"],["shifts.manage","Manage Cashier Shifts"]];
  const OWNER_PAGES = new Set(["dashboard","staff","settings"]);
  function hasPermission(key) {
    if (isOwner()) return true;
    if (key.endsWith(".view")) {
      const manageKey = key.replace(".view", ".manage");
      if (myPermissionRows.some(x => x.permission_key === manageKey && x.enabled === true)) return true;
    }
    const row = myPermissionRows.find(x => x.permission_key === key);
    if (row) return row.enabled === true;
    if (profile?.role === "admin") return key !== "finance.manage" && PERMISSIONS.some(([permission]) => permission === key);
    return profile?.role === "cashier" && ["dashboard.view","pos.use","products.view","inventory.view"].includes(key);
  }
  let currentBranch = null;
  let cart = [];
  let discountAmount = 0;
  let page = "dashboard";
  let html5QrScanner = null;
  let scanTargetMode = "pos"; // "pos" or "product"
  let activeAbaPayment = null;
  let abaPaymentPollTimer = null;

  // Persistent Light / Dark / System appearance preference.
  let themePreference = ["light","dark","system"].includes(localStorage.getItem("yukk_pos_theme")) ? localStorage.getItem("yukk_pos_theme") : "system";
  const systemThemeQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
  function applyTheme() {
    const effectiveTheme = themePreference === "system"
      ? (systemThemeQuery?.matches ? "dark" : "light")
      : themePreference;
    document.documentElement.dataset.theme = effectiveTheme;
    document.documentElement.style.colorScheme = effectiveTheme;
    document.querySelectorAll("[data-theme-value]").forEach(button => {
      const selected = button.dataset.themeValue === themePreference;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", selected ? "true" : "false");
    });
  }
  function setThemePreference(value) {
    if (!["light", "dark", "system"].includes(value)) return;
    themePreference = value;
    localStorage.setItem("yukk_pos_theme", value);
    applyTheme();
  }
  systemThemeQuery?.addEventListener?.("change", () => {
    if (themePreference === "system") applyTheme();
  });

  // Bilingual Dictionary (Khmer / English)
  const I18N = {
    km: {
      appearance: "រូបរាង", appearance_desc: "ជ្រើសរើសរូបរាងដែលអ្នកចូលចិត្ត", exchange_rate_title: "អត្រាប្តូរប្រាក់", exchange_rate_desc: "កំណត់តម្លៃរៀលសម្រាប់ 1 ដុល្លារ", exchange_rate_label: "1 USD ស្មើនឹង (KHR)", save_exchange_rate: "រក្សាទុកអត្រាប្តូរប្រាក់", exchange_rate_saved: "បានរក្សាទុកអត្រាប្តូរប្រាក់", exchange_rate_example: "ឧទាហរណ៍៖ កំណត់អត្រារៀលសម្រាប់ 1 USD", exchange_rate_owner_notice: "Admin នីមួយៗកំណត់អត្រាប្តូរប្រាក់ដោយឡែកពីគ្នា", exchange_rate_readonly: "អត្រាប្តូរប្រាក់តាម Admin ដែលគ្រប់គ្រងគណនីនេះ", theme_light: "ភ្លឺ", theme_dark: "ងងឹត", theme_system: "តាមប្រព័ន្ធ",
      login_title: "ចូលប្រើប្រព័ន្ធ",
      login_sub: "ចូលប្រើដោយប្រើគណនី YUKK POS Cloud របស់អ្នក",
      email_label: "អ៊ីមែល Owner / Username បុគ្គលិក",
      username_label: "ឈ្មោះអ្នកប្រើប្រាស់ (Username)",
      password_label: "ពាក្យសម្ងាត់ / Password",
      sign_in_btn: "ចូលប្រើប្រព័ន្ធ / Sign In",
      login_note: "Owner ចូលដោយ Email។ Admin និង Staff ចូលដោយ Username។",
      current_branch: "សាខាបច្ចុប្បន្ន",
      nav_dashboard: "ផ្ទាំងគ្រប់គ្រង",
      nav_pos: "លក់ទំនិញ (POS)",
      nav_products: "មុខទំនិញ",
      nav_inventory: "គ្រប់គ្រងស្តុក",
      nav_sales: "ប្រវត្តិលក់",
      nav_reports: "របាយការណ៍",
      nav_branches: "សាខាហាង",
      nav_staff: "បុគ្គលិក & សិទ្ធិ",
      nav_settings: "ការកំណត់",
      cloud_online: "ភ្ជាប់ Cloud",
      loading_data: "កំពុងទាញយកទិន្នន័យ...",
      prod_name: "ឈ្មោះទំនិញ",
      prod_sku: "បាកូដ / SKU",
      prod_cat: "ប្រភេទទំនិញ",
      prod_cost: "តម្លៃដើម ($)",
      prod_price: "តម្លៃលក់ ($)",
      prod_stock: "ចំនួនស្តុក",
      prod_min: "ស្តុកអប្បបរមា",
      prod_branch: "សាខា",
      cancel: "បោះបង់",
      save: "រក្សាទុក",
      close: "បិទ",
      scan_barcode_title: "ស្កេនបាកូដទំនិញ",
      scan_hint: "ដាក់បាកូដឱ្យចំកាមេរ៉ា ឬប្រើម៉ាស៊ីនស្កេន USB/Bluetooth ដោយផ្ទាល់។",
      add_staff_title: "បង្កើតគណនីបុគ្គលិកថ្មី",
      staff_fullname: "ឈ្មោះពេញ",
      staff_role: "តួនាទី (Role)",
      assign_branches: "ជ្រើសរើសសាខាដែលអាចប្រើបាន",
      create_account_btn: "បង្កើតគណនី",
      receipt_title: "វិក្កយបត្រលក់ទំនិញ",
      print_receipt: "បោះពុម្ពវិក្កយបត្រ",
      today_sales: "ចំណូលលក់ថ្ងៃនេះ",
      orders_today: "វិក្កយបត្រថ្ងៃនេះ",
      active_products: "មុខទំនិញសកម្ម",
      accessible_branches: "សាខាដែលអាចប្រើ",
      low_stock: "ទំនិញជិតអស់ស្តុក",
      out_of_stock: "ទំនិញអស់ស្តុក",
      inv_alerts: "ការជូនដំណឹងស្តុកទាប",
      recent_tx: "ប្រតិបត្តិការថ្មីៗ",
      view_all: "មើលទាំងអស់",
      add_product_btn: "បន្ថែមទំនិញ",
      scan_btn: "ស្កេនបាកូដ",
      current_order: "បញ្ជីកុម្ម៉ង់បច្ចុប្បន្ន",
      clear_cart: "សម្អាត",
      discount_label: "បញ្ចុះតម្លៃ ($)",
      subtotal_label: "សរុបរង",
      total_label: "សរុបត្រូវបង់",
      payment_method: "វិធីសាស្ត្រទូទាត់",
      complete_sale: "បញ្ចប់ការលក់ & ចេញវិក្កយបត្រ",
      cart_empty: "មិនទាន់មានទំនិញក្នុងកន្ត្រកទេ",
      no_data: "មិនមានទិន្នន័យទេ",
      staff_only_notice: "គណនី Staff អាចប្រើមុខងារលក់ (POS) និងមើលស្តុកតាមសាខាដែលបានកំណត់ប៉ុណ្ណោះ។"
    },
    en: {
      appearance: "Appearance", appearance_desc: "Choose your preferred appearance", exchange_rate_title: "Exchange Rate", exchange_rate_desc: "Set how many Khmer riel equal one US dollar", exchange_rate_label: "1 USD equals (KHR)", save_exchange_rate: "Save Exchange Rate", exchange_rate_saved: "Exchange rate saved", exchange_rate_example: "Example: Set the KHR rate for 1 USD", exchange_rate_owner_notice: "Each Admin manages a separate exchange rate.", exchange_rate_readonly: "Exchange rate set by your managing Admin.", theme_light: "Light", theme_dark: "Dark", theme_system: "System",
      login_title: "System Sign In",
      login_sub: "Sign in with your YUKK POS Cloud account",
      email_label: "Owner Email / Staff Username",
      username_label: "Username",
      password_label: "Password",
      sign_in_btn: "Sign In",
      login_note: "Owner signs in with email. Admin and Staff sign in with username.",
      current_branch: "Current Branch",
      nav_dashboard: "Dashboard",
      nav_pos: "POS / Checkout",
      nav_products: "Products",
      nav_inventory: "Inventory",
      nav_sales: "Sales History",
      nav_reports: "Reports",
      nav_branches: "Branches",
      nav_staff: "Staff & Roles",
      nav_settings: "Settings",
      cloud_online: "CLOUD",
      loading_data: "Loading cloud data...",
      prod_name: "Product Name",
      prod_sku: "Barcode / SKU",
      prod_cat: "Category",
      prod_cost: "Cost Price ($)",
      prod_price: "Selling Price ($)",
      prod_stock: "Stock Quantity",
      prod_min: "Minimum Stock",
      prod_branch: "Target Branch",
      cancel: "Cancel",
      save: "Save",
      close: "Close",
      scan_barcode_title: "Scan Product Barcode",
      scan_hint: "Point camera at barcode or use a USB/Bluetooth barcode scanner.",
      add_staff_title: "Create New Staff / Admin Account",
      staff_fullname: "Full Name",
      staff_role: "Account Role",
      assign_branches: "Assigned Branches",
      create_account_btn: "Create Account",
      receipt_title: "Sales Receipt",
      print_receipt: "Print Receipt",
      today_sales: "Today's Sales",
      orders_today: "Orders Today",
      active_products: "Active Products",
      accessible_branches: "Accessible Branches",
      low_stock: "Low Stock",
      out_of_stock: "Out of Stock",
      inv_alerts: "Low Stock Alerts",
      recent_tx: "Recent Transactions",
      view_all: "View All",
      add_product_btn: "Add Product",
      scan_btn: "Scan Barcode",
      current_order: "Current Order",
      clear_cart: "Clear",
      discount_label: "Discount ($)",
      subtotal_label: "Subtotal",
      total_label: "Grand Total",
      payment_method: "Payment Method",
      complete_sale: "Complete Sale & Receipt",
      cart_empty: "Cart is empty",
      no_data: "No records found",
      staff_only_notice: "Staff accounts can process POS sales and view inventory for assigned branches."
    }
  };


  function svgIcon(name, extraClass = "") {
    const paths = {
      trend: '<path d="M3 17 9 11l4 4L21 7"/><path d="M15 7h6v6"/>',
      cart: '<path d="M3 3h2l2.2 11.2a2 2 0 0 0 2 1.6h8.9a2 2 0 0 0 1.9-1.4L22 8H6"/><circle cx="10" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/>',
      basket: '<path d="M2.5 3.5h2l2.4 12h12.2l3-9H6"/><path d="M7.5 9h13.2M8.2 12.5h11.1M11 6.5l1 9m4-9-.3 9"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/>',
      more: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
      pause: '<path d="M8 5h3v14H8zM15 5h3v14h-3z"/>',
      play: '<path d="M8 5v14l11-7-11-7Z"/>',
      shield: '<path d="M12 3 20 6v5c0 5-3.4 8.2-8 10-4.6-1.8-8-5-8-10V6l8-3Z"/><path d="m9 12 2 2 4-4"/>',
      box: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 8 9 5 9-5M3 13l9 5 9-5M3 8v9l9 5 9-5V8"/>',
      store: '<path d="M3 21V8l9-5 9 5v13M3 10h18M8 21v-7h8v7"/>',
      alert: '<path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5m0 3h.01"/>',
      ban: '<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>',
      scan: '<path d="M4 7V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v2M4 17v2a1 1 0 0 0 1 1h3m8 0h3a1 1 0 0 0 1-1v-2"/><path d="M7 12h10"/>',
      close: '<path d="m6 6 12 12M18 6 6 18"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      trash: '<path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/>'
    };
    return `<svg class="ui-icon ${extraClass}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name] || paths.box}</svg>`;
  }

  function t(key) {
    return I18N[lang]?.[key] || I18N.en[key] || key;
  }

  function applyCurrency() {
    document.querySelectorAll("[data-currency]").forEach(button => {
      const selected = button.dataset.currency === displayCurrency;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", selected ? "true" : "false");
    });
    const step = displayCurrency === "KHR" ? "1" : "0.01";
    ["pCostUsd", "pPriceUsd", "pCostKhr", "pPriceKhr"].forEach(id => { if ($(id)) $(id).step = id.endsWith("Khr") ? "1" : "0.01"; });
    if ($("cartDiscount")) $("cartDiscount").step = step;
  }

  function setDisplayCurrency(next) {
    if (!["USD", "KHR"].includes(next) || next === displayCurrency) return;
    displayCurrency = next;
    localStorage.setItem("yukk_pos_currency", displayCurrency);
    applyCurrency();
    if (profile) render();
  }

  function applyLanguage(newLang) {
    lang = newLang;
    localStorage.setItem("yukk_pos_lang", lang);
    document.querySelectorAll("[data-i18n]").forEach(el => {
      const k = el.getAttribute("data-i18n");
      if (I18N[lang]?.[k]) el.textContent = I18N[lang][k];
    });
    document.querySelectorAll(".lang-btn, .lang-chip").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.lang === lang);
    });
    applyCurrency();
    if (profile) {
      updatePageHeader();
      render();
    }
  }

  // Role Helpers
  function isOwner() { return profile?.role === "owner"; }
  function isAdminOrOwner() { return profile?.role === "owner" || profile?.role === "admin"; }

  function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 3000);
  }

  function fail(error) {
    console.error(error);
    toast(error?.message || (lang === "km" ? "មានបញ្ហា សូមព្យាយាមម្ដងទៀត" : "An error occurred"));
  }

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function branchName(id = currentBranch) {
    return branches.find(b => b.id === id)?.name || "Branch";
  }

  function branchInventory() {
    return inventory.filter(x => x.branch_id === currentBranch);
  }

  function qty(productId) {
    return Number(branchInventory().find(x => x.product_id === productId)?.quantity || 0);
  }

  function activeProducts() {
    return products.filter(p => p.is_active);
  }


  function exportCsv(filename, rows) {
    if (!rows.length) return toast(lang === "km" ? "គ្មានទិន្នន័យសម្រាប់ Export" : "No data to export");
    const csv = rows.map(row => row.map(value => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }

  async function logActivity(action, entity = "app", metadata = {}) {
    try {
      const { error } = await cloud.rpc("yukk_log_activity", {
        p_action: action, p_entity: entity, p_entity_id: null, p_metadata: metadata
      });
      if (error) console.warn("Activity log unavailable:", error.message);
    } catch (error) { console.warn("Activity log unavailable:", error); }
  }

  function parseCsv(text) {
    const rows = []; let row = [], value = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i], n = text[i + 1];
      if (quoted) {
        if (c === '"' && n === '"') { value += '"'; i++; }
        else if (c === '"') quoted = false;
        else value += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(value); value = ""; }
      else if (c.charCodeAt(0) === 10) { row.push(value.replace(/\r$/, "")); rows.push(row); row = []; value = ""; }
      else value += c;
    }
    if (value.length || row.length) { row.push(value.replace(/\r$/, "")); rows.push(row); }
    return rows.filter(r => r.some(v => String(v).trim()));
  }

  async function uploadProductImage(productId) {
    const file = $("pImage")?.files?.[0];
    if (!file) return null;
    if (!file.type.startsWith("image/")) throw new Error("Please choose an image file");
    if (file.size > 8 * 1024 * 1024) throw new Error("Image must be 8 MB or smaller");
    const image = await new Promise((resolve, reject) => {
      const img = new Image(); img.onload = () => resolve(img); img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const sx = Math.floor((image.naturalWidth - side) / 2), sy = Math.floor((image.naturalHeight - side) / 2);
    const canvas = document.createElement("canvas"); canvas.width = 800; canvas.height = 800;
    canvas.getContext("2d").drawImage(image, sx, sy, side, side, 0, 0, 800, 800);
    URL.revokeObjectURL(image.src);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) throw new Error("Could not process image");
    const path = `${productId}/${Date.now()}.jpg`;
    const { error: uploadError } = await cloud.storage.from("product-images").upload(path, blob, { contentType: "image/jpeg", upsert: true });
    if (uploadError) throw uploadError;
    const { data } = cloud.storage.from("product-images").getPublicUrl(path);
    const { error: updateError } = await cloud.rpc("admin_set_product_image", { p_product_id: productId, p_image_path: path, p_image_url: data.publicUrl });
    if (updateError) throw updateError;
    return data.publicUrl;
  }

  function printBarcodeLabel(product) {
    const win = window.open("", "_blank", "width=500,height=350");
    if (!win) return toast("Allow pop-ups to print barcode labels");
    const safeName = esc(product.name), safeSku = esc(product.sku);
    win.document.write(`<!doctype html><html><head><title>Barcode Label</title><style>@page{size:50mm 30mm;margin:2mm}body{font-family:Arial;text-align:center;margin:0}.name{font-size:11pt;font-weight:bold;white-space:nowrap;overflow:hidden}.sku{font-size:9pt;margin-top:2mm}svg{width:44mm;height:12mm}</style></head><body><div class="name">${safeName}</div><svg id="barcode"></svg><div class="sku">${safeSku}</div><script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js"><\/script><script>JsBarcode('#barcode', ${JSON.stringify(product.sku)}, {format:'CODE128',displayValue:false,margin:0});window.onload=()=>window.print();<\/script></body></html>`);
    win.document.close();
  }

  function heldOrdersKey() {
    return `yukk_pos_held_${profile?.id || "guest"}_${currentBranch || "none"}`;
  }

  function getHeldOrders() {
    try { return JSON.parse(localStorage.getItem(heldOrdersKey()) || "[]"); }
    catch { return []; }
  }

  function saveHeldOrder() {
    if (!cart.length) return toast(t("cart_empty"));
    const held = getHeldOrders();
    held.unshift({ id: crypto.randomUUID(), created_at: new Date().toISOString(), cart: cart.map(x => ({...x})), discount: discountAmount });
    localStorage.setItem(heldOrdersKey(), JSON.stringify(held.slice(0, 30)));
    cart = []; discountAmount = 0; drawCart();
    toast(lang === "km" ? "បានរក្សាទុក Order រង់ចាំ" : "Order held");
  }

  function resumeHeldOrder() {
    const held = getHeldOrders();
    if (!held.length) return toast(lang === "km" ? "គ្មាន Order រង់ចាំទេ" : "No held orders");
    const item = held.shift();
    localStorage.setItem(heldOrdersKey(), JSON.stringify(held));
    cart = item.cart || []; discountAmount = Number(item.discount || 0);
    drawCart();
    const discount = $("cartDiscount"); if (discount) discount.value = discountAmount;
    toast(lang === "km" ? "បានបន្ត Order" : "Order resumed");
  }

  // Data Loading with Branch Security Enforcement
  async function loadCore() {
    const [bRes, ubRes] = await Promise.all([
      cloud.from("branches").select("id,name,address,phone,is_active").order("name"),
      cloud.from("user_branches").select("branch_id").eq("user_id", profile.id)
    ]);
    for (const r of [bRes, ubRes]) {
      if (r.error) throw r.error;
    }

    allBranches = bRes.data || [];
    userBranchIds = (ubRes.data || []).map(x => x.branch_id);

    // Branch access is tenant-scoped: Admin sees only owned branches,
    // Staff sees only assigned branches, and Owner sees no Admin branches.
    branches = allBranches.filter(b => b.is_active && userBranchIds.includes(b.id));

    const allowedBranchIds = branches.map(b => b.id);
    if (allowedBranchIds.length === 0) {
      currentBranch = null;
      $("branchSelect").innerHTML = "";
      products = []; inventory = []; sales = [];
      return;
    }
    const productColumns = hasPermission("finance.view")
      ? "id,name,sku,category,cost_price,selling_price,cost_price_usd,cost_price_khr,selling_price_usd,selling_price_khr,min_stock,is_active,image_path,image_url"
      : "id,name,sku,category,selling_price,selling_price_usd,selling_price_khr,min_stock,is_active,image_path,image_url";
    const inventoryProductColumns = hasPermission("finance.view")
      ? "name,sku,selling_price,cost_price,cost_price_usd,cost_price_khr,selling_price_usd,selling_price_khr,min_stock"
      : "name,sku,selling_price,selling_price_usd,selling_price_khr,min_stock";
    const [pRes, iRes, sRes, mRes, eRes] = await Promise.all([
      cloud.from("products").select(productColumns).eq("is_active", true).order("name"),
      allowedBranchIds.length
        ? cloud.from("branch_inventory").select(`branch_id,product_id,quantity,products(${inventoryProductColumns})`).in("branch_id", allowedBranchIds).order("updated_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      allowedBranchIds.length && (hasPermission("sales.view") || hasPermission("reports.view"))
        ? cloud.from("sales").select("id,invoice_no,branch_id,subtotal,discount,total,currency,payment_method,payment_status,created_at").in("branch_id", allowedBranchIds).order("created_at", { ascending: false }).limit(400)
        : Promise.resolve({ data: [], error: null }),
      allowedBranchIds.length
        ? cloud.from("stock_movements").select("id,branch_id,product_id,movement_type,quantity_delta,reference,created_at").in("branch_id", allowedBranchIds).order("created_at", { ascending: false }).limit(500)
        : Promise.resolve({ data: [], error: null }),
      allowedBranchIds.length && (hasPermission("reports.view") || hasPermission("finance.view") || hasPermission("finance.manage"))
        ? cloud.from("expense_records").select("id,branch_id,entry_type,category,description,amount,currency,payment_method,created_at,created_by").in("branch_id", allowedBranchIds).order("created_at", { ascending: false }).limit(1000)
        : Promise.resolve({ data: [], error: null })
    ]);
    for (const r of [pRes, iRes, sRes]) {
      if (r.error) throw r.error;
    }

    products = pRes.data || [];
    inventory = iRes.data || [];
    sales = sRes.data || [];
    stockMovements = mRes.error ? [] : (mRes.data || []);
    expenseRecords = eRes.error ? [] : (eRes.data || []);

    if (!currentBranch || !branches.some(x => x.id === currentBranch)) {
      currentBranch = branches[0]?.id || null;
    }

    $("branchSelect").innerHTML = branches.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
    $("branchSelect").value = currentBranch || "";
  }

  async function loadSaleItems() {
    if (!sales.length) { saleItems = []; return; }
    const ids = sales.map(s => s.id);
    const columns = hasPermission("finance.view") ? "id,sale_id,product_id,product_name,quantity,unit_price,unit_cost" : "id,sale_id,product_id,product_name,quantity,unit_price";
    const { data, error } = await cloud.from("sale_items").select(columns).in("sale_id", ids);
    if (error) throw error;
    saleItems = data || [];
  }

  async function loadStaffData() {
    if (!isAdminOrOwner()) return;
    const [profRes, ubAllRes, permRes] = await Promise.all([
      cloud.from("profiles").select("id,full_name,username,role,is_active,created_at").order("created_at", { ascending: false }),
      cloud.from("user_branches").select("user_id,branch_id"),
      cloud.from("user_permissions").select("user_id,permission_key,enabled")
    ]);
    if (profRes.error) throw profRes.error;
    if (ubAllRes.error) throw ubAllRes.error;
    if (permRes.error) throw permRes.error;
    staffList = profRes.data || [];
    staffBranchMap = ubAllRes.data || [];
    userPermissionRows = permRes.data || [];
    if (isOwner()) {
      // Owner manages Admin accounts only. Staff belongs exclusively to its Admin tenant.
      staffList = staffList.filter(user => user.role === "admin");
      staffBranchMap = [];
    } else {
      const myBranches = new Set(staffBranchMap.filter(x => x.user_id === profile.id).map(x => x.branch_id));
      staffList = staffList.filter(user => {
        if (user.role !== "cashier") return false;
        const assigned = staffBranchMap.filter(x => x.user_id === user.id).map(x => x.branch_id);
        return assigned.length > 0 && assigned.every(id => myBranches.has(id));
      });
    }
    const visibleStaffIds = new Set(staffList.map(user => user.id));
    userPermissionRows = userPermissionRows.filter(row => visibleStaffIds.has(row.user_id));
  }

  function stat(label, value, icon, foot) {
    return `<div class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${svgIcon(icon)}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></div>`;
  }

  function updatePageHeader() {
    const titles = {
      dashboard: t("nav_dashboard"),
      pos: t("nav_pos"),
      products: t("nav_products"),
      inventory: t("nav_inventory"),
      sales: t("nav_sales"),
      reports: t("nav_reports"),
      branches: t("nav_branches"),
      staff: t("nav_staff"),
      settings: t("nav_settings"), customers:"Customers", suppliers:"Suppliers", purchases:"Purchases", returns:"Sales Returns", shifts:"Cashier Shifts"
    };
    $("pageTitle").textContent = titles[page] || "Dashboard";
  }

  function setPage(next) {
    if (isOwner() && !OWNER_PAGES.has(next)) return toast(lang === "km" ? "Owner មិនអាចចូលមើលទិន្នន័យ Branch របស់ Admin បានទេ" : "Owner cannot access Admin business pages");
    const pagePermission = { dashboard:"dashboard.view", pos:"pos.use", products:"products.view", inventory:"inventory.view", sales:"sales.view", reports:"reports.view", branches:"branches.manage", staff:"staff.manage", settings:"settings.manage", customers:"customers.view", suppliers:"suppliers.view", purchases:"purchases.view", returns:"returns.view", shifts:"shifts.view" };
    if (pagePermission[next] && !hasPermission(pagePermission[next])) return toast(lang === "km" ? "អ្នកមិនមានសិទ្ធិប្រើមុខងារនេះទេ" : "You do not have permission to access this page");
    page = next;
    document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.page === page));
    updatePageHeader();
    $("sidebar").classList.remove("open");
    render();
  }

  function render() {
    const root = $("pageContent");
    const pages = {
      dashboard: dashboardPage,
      pos: posPage,
      products: productsPage,
      inventory: inventoryPage,
      sales: salesPage,
      reports: reportsPage,
      branches: branchesPage,
      staff: staffPage,
      settings: settingsPage,
      customers: customersPage,
      suppliers: suppliersPage,
      purchases: purchasesPage,
      returns: returnsPage,
      shifts: shiftsPage
    };
    const pagePermission = { dashboard:"dashboard.view", pos:"pos.use", products:"products.view", inventory:"inventory.view", sales:"sales.view", reports:"reports.view", branches:"branches.manage", staff:"staff.manage", settings:"settings.manage", customers:"customers.view", suppliers:"suppliers.view", purchases:"purchases.view", returns:"returns.view", shifts:"shifts.view" };
    if (isOwner() && !OWNER_PAGES.has(page)) { root.innerHTML = `<div class="notice">${lang === "km" ? "Owner មិនអាចមើល ឬប្រើទិន្នន័យអាជីវកម្ម/Branch របស់ Admin បានទេ។" : "Owner cannot view or use Admin business or branch data."}</div>`; return; }
    if (page === "no-access") { root.innerHTML = `<div class="notice">${lang === "km" ? "Owner មិនទាន់បើក Permission ឱ្យគណនីនេះទេ។ សូមទាក់ទង Owner។" : "No permissions have been enabled for this account. Please contact the Owner."}</div>`; return; }
    if (pagePermission[page] && !hasPermission(pagePermission[page])) { root.innerHTML = `<div class="notice">${lang === "km" ? "អ្នកមិនមានសិទ្ធិប្រើមុខងារនេះទេ" : "You do not have permission to access this page."}</div>`; return; }
    (pages[page] || dashboardPage)(root);
  }

  // 1. DASHBOARD PAGE
  function dashboardPage(root) {
    if (isOwner()) {
      const admins = staffList.filter(user => user.role === "admin");
      root.innerHTML = `<div class="stats-grid">${stat(lang === "km" ? "ចំនួន Admin" : "Admin Accounts", admins.length, "users", "Business accounts")}${stat(lang === "km" ? "Admin សកម្ម" : "Active Admins", admins.filter(user => user.is_active).length, "shield", "Currently active")}${stat(lang === "km" ? "សិទ្ធិគ្រប់គ្រង" : "Access Scope", lang === "km" ? "Admin ប៉ុណ្ណោះ" : "Admins only", "shield", "Staff is managed by each Admin")}</div><div class="panel"><h2>${lang === "km" ? "ការគ្រប់គ្រងប្រព័ន្ធ" : "System Administration"}</h2><p class="muted">${lang === "km" ? "Owner អាចគ្រប់គ្រងតែគណនី Admin ប៉ុណ្ណោះ។ Staff និង Branch របស់ Admin នីមួយៗត្រូវបានបំបែកដាច់ដោយឡែក។" : "Owner manages Admin accounts only. Each Admin exclusively manages their own Staff and branches."}</p><button class="btn primary" id="ownerOpenStaff">${lang === "km" ? "គ្រប់គ្រង Admin" : "Manage Admins"}</button></div>`;
      $("ownerOpenStaff").onclick = () => setPage("staff");
      return;
    }
    const inv = branchInventory();
    const daySales = sales.filter(s => s.branch_id === currentBranch && s.created_at.slice(0, 10) === today() && s.payment_status !== "void");
    const revenue = daySales.filter(s => (s.currency || "USD") === displayCurrency).reduce((a, s) => a + Number(s.total), 0);
    const low = inv.filter(x => Number(x.quantity) > 0 && Number(x.quantity) <= Number(x.products?.min_stock || 0)).length;
    const out = inv.filter(x => Number(x.quantity) === 0).length;

    root.innerHTML = `
      <div class="stats-grid">
        ${stat(t("today_sales"), formatMoney(revenue, displayCurrency), "trend", esc(branchName()))}
        ${stat(t("orders_today"), daySales.length, "cart", today())}
        ${stat(t("active_products"), activeProducts().length, "box", "Catalog")}
        ${stat(t("accessible_branches"), branches.length, "store", profile.role.toUpperCase())}
        ${stat(t("low_stock"), low, "alert", "Needs reorder")}
        ${stat(t("out_of_stock"), out, "ban", "Zero stock")}
      </div>
      <div class="panel">
        <div class="section-row"><h2>${t("inv_alerts")}</h2><span class="muted">${esc(branchName())}</span></div>
        ${stockTable(inv.filter(x => Number(x.quantity) <= Number(x.products?.min_stock || 0)))}
      </div>
      <div class="panel dashboard-recent-panel">
        <div class="section-row"><h2>${t("recent_tx")}</h2><button class="btn ghost" data-go="sales">${t("view_all")}</button></div>
        ${recentSales(sales.filter(s => s.branch_id === currentBranch).slice(0, 6))}
      </div>
    `;
    root.querySelector("[data-go]")?.addEventListener("click", () => setPage("sales"));
  }

  function stockTable(rows) {
    return `<div class="table-wrap"><table class="data-table"><thead><tr><th>PRODUCT</th><th>BARCODE / SKU</th><th>STOCK</th><th>MIN</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>${
      rows.map(x => `<tr><td><b>${esc(x.products?.name || "")}</b></td><td>${esc(x.products?.sku || "")}</td><td><b>${x.quantity}</b></td><td>${x.products?.min_stock ?? 0}</td><td>${Number(x.quantity) === 0 ? '<span class="pill out">Out</span>' : '<span class="pill low">Low</span>'}</td></tr>`).join("") ||
      `<tr><td colspan="${profile?.role === "admin" ? 7 : 6}" class="empty">${t("no_data")}</td></tr>`
    }</tbody></table></div>`;
  }

  function recentSales(rows) {
    return rows.map(s => `<div class="activity"><div><b>${esc(s.invoice_no)}</b><span class="muted">${new Date(s.created_at).toLocaleString()} · ${esc(s.payment_method)}</span></div><strong>${formatMoney(s.total, s.currency || "USD")}</strong></div>`).join("") || `<div class="empty">${t("no_data")}</div>`;
  }

  // 2. POS & BARCODE SCANNER PAGE
  function posPage(root) {
    root.innerHTML = `
      <div class="pos-layout">
        <div>
          <div class="barcode-bar">
            <input id="barcodeInput" placeholder="${lang === "km" ? "ស្កេនបាកូដ ឬវាយ SKU រួចចុច Enter..." : "Scan barcode or enter SKU & press Enter..."}" autofocus>
            <button type="button" class="btn outline" id="openPosScanner">${t("scan_btn")}</button>
          </div>
          <div class="toolbar pos-toolbar">
            <input id="posSearch" placeholder="${lang === "km" ? "ស្វែងរកឈ្មោះទំនិញ ឬប្រភេទ..." : "Filter by product name or category..."}">
            <button type="button" class="pos-cart-toggle" id="toggleCurrentOrder" aria-label="Show Current Order" aria-expanded="false" title="Current Order">
              ${svgIcon("basket")}
              <span class="pos-cart-count" id="posCartCount">0</span>
            </button>
          </div>
          <div id="posProducts" class="product-grid"></div>
        </div>

        <div class="panel cart-panel is-hidden">
          <div class="section-row">
            <h2>${t("current_order")}</h2>
            <div class="row-actions"><button type="button" class="mini current-order-action hold" id="holdCart"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h3v14H8zM15 5h3v14h-3z"/></svg><span>Hold</span></button><button type="button" class="mini current-order-action resume" id="resumeCart"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7-11-7Z"/></svg><span>Resume</span></button><button type="button" class="mini current-order-action clear" id="clearCart"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg><span>${t("clear_cart")}</span></button></div>
          </div>
          <div id="cartLines"></div>
          ${hasPermission("customers.view") ? `<label class="field-label" for="posCustomer">Customer (optional)</label><select id="posCustomer" style="width:100%"><option value="">Walk-in Customer</option></select>` : ""}\n          <div class="discount-row">
            <span class="muted">${currencyLabel("discount_label")}</span>
            <input id="cartDiscount" type="number" min="0" step="${displayCurrency === "KHR" ? "1" : "0.01"}" value="${displayAmount(discountAmount)}">
          </div>
          <div id="cartTotals"></div>
          <label class="field-label">${t("payment_method")}</label>
          <select id="payMethod" style="width:100%">
            <option value="cash">Cash (សាច់ប្រាក់)</option>
            <option value="khqr">KHQR / Bakong</option>
            <option value="aba payway">ABA PayWay</option>
            <option value="bank transfer">Bank Transfer</option>
            <option value="card">Card</option>
          </select>
          <button class="btn primary full" id="checkoutBtn">${t("complete_sale")}</button>
        </div>
      </div>
    `;

    const drawProducts = () => {
      const q = $("posSearch").value.toLowerCase();
      const filtered = activeProducts().filter(p => (p.name + p.sku + p.category).toLowerCase().includes(q));
      $("posProducts").innerHTML = filtered.map(p => {
        const stock = qty(p.id);
        return `
          <button class="product-tile pos-product-card" data-add="${p.id}" ${stock <= 0 ? "disabled" : ""}>
            <span class="tile-image">${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">` : svgIcon("box")}</span>
            <span class="tile-info">
              <b>${esc(p.name)}</b>
              <small>Barcode / SKU: ${esc(p.sku || "—")}</small>
            </span>
            <strong class="pos-product-price">${money(priceOf(p))}</strong>
            <span class="pos-stock-line"><small>Stock</small><span class="pill ${stock <= 0 ? "out" : stock <= p.min_stock ? "low" : ""}">${stock}</span></span>
          </button>
        `;
      }).join("") || `<div class="empty">${t("no_data")}</div>`;
    };

    if (hasPermission("customers.view")) { cloud.from("customers").select("id,name,phone").eq("branch_id",currentBranch).order("name").then(({data,error}) => { if (!error && $("posCustomer")) $("posCustomer").innerHTML = `<option value="">Walk-in Customer</option>` + (data||[]).map(c=>`<option value="${c.id}">${esc(c.name)}${c.phone ? " · "+esc(c.phone) : ""}</option>`).join(""); }); }
    drawProducts();
    $("posSearch").oninput = drawProducts;

    // Hardware Barcode Scanner / Enter key support
    $("barcodeInput").addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        const code = $("barcodeInput").value.trim();
        if (code) {
          addProductByBarcode(code);
          $("barcodeInput").value = "";
        }
      }
    });

    $("openPosScanner").onclick = () => startBarcodeScanner("pos");
    $("toggleCurrentOrder").onclick = () => {
      const panel = document.querySelector(".cart-panel");
      const isOpening = panel.classList.contains("is-hidden");
      panel.classList.toggle("is-hidden", !isOpening);
      document.querySelector(".pos-layout")?.classList.toggle("current-order-open", isOpening);
      $("toggleCurrentOrder").setAttribute("aria-expanded", String(isOpening));
      $("toggleCurrentOrder").setAttribute("aria-label", isOpening ? "Hide Current Order" : "Show Current Order");
      $("toggleCurrentOrder").classList.toggle("active", isOpening);
    };

    $("posProducts").onclick = e => {
      const id = e.target.closest("[data-add]")?.dataset.add;
      if (id) addToCart(id);
    };

    $("cartDiscount").oninput = () => {
      discountAmount = Math.max(0, fromDisplayAmount($("cartDiscount").value));
      drawCart();
    };

    $("clearCart").onclick = () => { cart = []; discountAmount = 0; $("cartDiscount").value = 0; drawCart(); };
    $("holdCart").onclick = saveHeldOrder;
    $("resumeCart").onclick = resumeHeldOrder;
    $("checkoutBtn").onclick = () => checkout().catch(fail);
    drawCart();
  }

  function addProductByBarcode(code) {
    const clean = code.trim().toLowerCase();
    const match = activeProducts().find(p => p.sku.toLowerCase() === clean);
    if (!match) {
      toast(lang === "km" ? `រកមិនឃើញបាកូដ: ${code}` : `Barcode not found: ${code}`);
      return false;
    }
    addToCart(match.id);
    toast(`+1 ${match.name}`);
    return true;
  }

  function addToCart(productId) {
    const p = products.find(x => x.id === productId);
    if (!p) return;
    const available = qty(productId);
    const line = cart.find(x => x.id === productId);
    if ((line?.quantity || 0) + 1 > available) {
      return toast(lang === "km" ? "ស្តុកមិនគ្រប់គ្រាន់ទេ!" : "Insufficient stock!");
    }
    if (line) line.quantity++;
    else cart.push({ id: productId, quantity: 1 });
    drawCart();
  }

  function drawCart() {
    const lines = $("cartLines");
    if (!lines) return;
    const countBadge = $("posCartCount");
    if (countBadge) countBadge.textContent = String(cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0));
    lines.innerHTML = cart.map(c => {
      const p = products.find(x => x.id === c.id);
      return `
        <div class="cart-line">
          <div class="cart-item-info">
            <b class="cart-item-name">${esc(p.name)}</b>
            <div class="cart-item-unit-price">${money(priceOf(p))}</div>
          </div>
          <div class="cart-item-summary">
            <b class="cart-item-total">${money(priceOf(p) * c.quantity)}</b>
            <div class="qty-control cart-item-actions">
              <button type="button" aria-label="Decrease quantity" data-q="${p.id}" data-d="-1">−</button>
              <input aria-label="Quantity" class="cart-qty-input" type="number" min="1" max="${qty(p.id)}" value="${c.quantity}" data-qty-input="${p.id}">
              <button type="button" aria-label="Increase quantity" data-q="${p.id}" data-d="1">+</button>
              <button type="button" class="mini danger" title="Remove" aria-label="Remove item" data-remove="${p.id}">${svgIcon("trash")}</button>
            </div>
          </div>
        </div>
      `;
    }).join("") || `<div class="empty">${t("cart_empty")}</div>`;

    const subtotal = cart.reduce((a, c) => a + priceOf(products.find(p => p.id === c.id)) * c.quantity, 0);
    const grand = Math.max(0, subtotal - discountAmount);

    $("cartTotals").innerHTML = `
      <div class="total-line"><span>${t("subtotal_label")}</span><span>${money(subtotal)}</span></div>
      <div class="total-line grand"><span>${t("total_label")}</span><b>${money(grand)}</b></div>
    `;

    lines.querySelectorAll("[data-q]").forEach(b => b.onclick = () => {
      const c = cart.find(x => x.id === b.dataset.q);
      c.quantity += Number(b.dataset.d);
      if (c.quantity <= 0) cart = cart.filter(x => x !== c);
      if (c && c.quantity > qty(c.id)) {
        c.quantity = qty(c.id);
        toast(lang === "km" ? "ដល់កម្រិតស្តុកអតិបរមា" : "Max stock reached");
      }
      drawCart();
    });
    lines.querySelectorAll("[data-qty-input]").forEach(input => input.onchange = () => {
      const line = cart.find(x => x.id === input.dataset.qtyInput);
      if (!line) return;
      const wanted = Math.floor(Number(input.value || 1));
      line.quantity = Math.max(1, Math.min(wanted, qty(line.id)));
      drawCart();
    });
    lines.querySelectorAll("[data-remove]").forEach(button => button.onclick = () => {
      cart = cart.filter(x => x.id !== button.dataset.remove); drawCart();
    });
  }

  async function finishAbaPayment(payment) {
    if (!payment || activeAbaPayment?.payment_transaction_id !== payment.payment_transaction_id) return;
    activeAbaPayment = null;
    if (abaPaymentPollTimer) clearTimeout(abaPaymentPollTimer);
    abaPaymentPollTimer = null;
    if ($("abaPaymentDialog")?.open) $("abaPaymentDialog").close();
    await refresh();
    await logActivity("checkout", "sale", {
      invoice_no: payment.invoice_no,
      branch_id: payment.branch_id,
      payment_method: "aba payway",
      payment_status: "paid",
      total: payment.total
    });
    toast((lang === "km" ? "ទូទាត់ជោគជ័យ៖ " : "Payment successful: ") + payment.invoice_no);
    openReceiptModal({
      invoice_no: payment.invoice_no,
      date: new Date().toLocaleString(),
      branch: payment.branch,
      cashier: payment.cashier,
      method: "aba payway",
      payment_status: "paid",
      items: payment.items,
      subtotal: payment.subtotal,
      discount: payment.discount,
      total: payment.total
    });
  }

  async function pollAbaPayment() {
    const current = activeAbaPayment;
    if (!current) return;
    try {
      const { data, error } = await cloud.functions.invoke("aba-payway-check", {
        body: { payment_transaction_id: current.payment_transaction_id }
      });
      if (error) throw error;
      if (data?.paid) {
        await finishAbaPayment(current);
        return;
      }
      if (data?.status === "expired" || data?.status === "cancelled" || data?.status === "failed") {
        activeAbaPayment = null;
        if ($("abaPaymentDialog")?.open) $("abaPaymentDialog").close();
        await refresh();
        toast(lang === "km" ? "QR ផុតកំណត់។ សូមបង្កើតការទូទាត់ថ្មី។" : "QR expired. Please create a new payment.");
        return;
      }
      if ($("abaPaymentStatus")) {
        $("abaPaymentStatus").textContent = lang === "km"
          ? "កំពុងរង់ចាំការទូទាត់... សូមកុំបិទផ្ទាំងនេះ"
          : "Waiting for payment... Keep this screen open.";
      }
    } catch (error) {
      console.warn("ABA PayWay status check:", error);
      if ($("abaPaymentStatus")) {
        $("abaPaymentStatus").textContent = lang === "km"
          ? "កំពុងពិនិត្យស្ថានភាពឡើងវិញ..."
          : "Rechecking payment status...";
      }
    }
    if (activeAbaPayment) abaPaymentPollTimer = setTimeout(pollAbaPayment, 3000);
  }

  function showAbaPaymentQr(data, payment) {
    activeAbaPayment = payment;
    const image = $("abaPaymentQrImage");
    if (image && String(data.qr_image || "").startsWith("data:image/")) {
      image.src = data.qr_image;
      image.hidden = false;
    } else if (image) {
      image.hidden = true;
    }
    $("abaPaymentInvoice").textContent = data.invoice_no || payment.invoice_no;
    $("abaPaymentAmount").textContent = data.currency === "KHR"
      ? "៛" + Math.round(Number(data.amount)).toLocaleString("en-US")
      : "$" + Number(data.amount).toFixed(2);
    $("abaPaymentStatus").textContent = lang === "km"
      ? "កំពុងរង់ចាំការទូទាត់... សូមស្កេន QR"
      : "Waiting for payment... Scan the QR code.";
    const deeplink = $("abaPaymentDeeplink");
    if (data.abapay_deeplink) {
      deeplink.href = data.abapay_deeplink;
      deeplink.hidden = false;
    } else {
      deeplink.hidden = true;
    }
    if (!$("abaPaymentDialog").open) $("abaPaymentDialog").showModal();
    if (abaPaymentPollTimer) clearTimeout(abaPaymentPollTimer);
    abaPaymentPollTimer = setTimeout(pollAbaPayment, 2500);
  }

  async function createAbaPaywayPayment(rpcItems, itemsSnapshot, subtotal, total, savedDiscount) {
    const { data, error } = await cloud.functions.invoke("aba-payway-create-qr", {
      body: {
        branch_id: currentBranch,
        currency: displayCurrency,
        items: rpcItems,
        discount: savedDiscount
      }
    });
    if (error) throw error;
    if (!data?.success) throw new Error(data?.error || "Could not create ABA PayWay QR");
    const payment = {
      payment_transaction_id: data.payment_transaction_id,
      invoice_no: data.invoice_no,
      branch_id: currentBranch,
      branch: branchName(),
      cashier: profile.full_name,
      items: itemsSnapshot,
      subtotal,
      discount: savedDiscount,
      total
    };
    cart = [];
    discountAmount = 0;
    await refresh();
    showAbaPaymentQr(data, payment);
  }

  async function checkout() {
    if (!hasPermission("pos.use")) return toast("POS permission required");
    if (!cart.length) return toast(t("cart_empty"));
    if (activeAbaPayment) return toast(lang === "km" ? "សូមបញ្ចប់ការទូទាត់បច្ចុប្បន្នជាមុន" : "Please finish the current payment first");
    const method = $("payMethod").value;
    const itemsSnapshot = cart.map(c => {
      const p = products.find(x => x.id === c.id);
      return { product_id: c.id, name: p.name, quantity: c.quantity, price: priceOf(p) };
    });
    const subtotal = itemsSnapshot.reduce((a, i) => a + i.price * i.quantity, 0);
    const total = Math.max(0, subtotal - discountAmount);
    const rpcItems = cart.map(c => ({ product_id: c.id, quantity: c.quantity }));
    const savedDiscount = discountAmount;

    if (method === "aba payway") {
      await createAbaPaywayPayment(rpcItems, itemsSnapshot, subtotal, total, savedDiscount);
      return;
    }

    const { data, error } = await cloud.rpc("pos_checkout", {
      p_branch_id: currentBranch,
      p_payment_method: method,
      p_items: rpcItems,
      p_discount: discountAmount,
      p_currency: displayCurrency
    });
    if (error) throw error;
    const selectedCustomer = $("posCustomer")?.value || null;
    if (selectedCustomer && hasPermission("customers.view")) { const linked = await cloud.rpc("yukk_attach_sale_customer", { p_sale_id: data.sale_id, p_customer_id: selectedCustomer }); if (linked.error) toast("Sale completed; customer link failed: " + linked.error.message); }

    const invoiceNo = data?.invoice_no || "INV-" + Date.now();
    cart = [];
    discountAmount = 0;

    await refresh();
    await logActivity("checkout", "sale", { invoice_no: invoiceNo, branch_id: currentBranch, payment_method: method, payment_status: data?.payment_status || "unknown", total });
    const paymentStatus = data?.payment_status || (["cash", "bank transfer", "card"].includes(method) ? "paid" : "pending");
    toast(paymentStatus === "paid" ? `${lang === "km" ? "លក់ជោគជ័យ" : "Sale completed"}: ${invoiceNo}` : `${invoiceNo} — ${lang === "km" ? "រង់ចាំការបញ្ជាក់ការទូទាត់" : "Payment pending verification"}`);
    openReceiptModal({
      invoice_no: invoiceNo,
      date: new Date().toLocaleString(),
      branch: branchName(),
      cashier: profile.full_name,
      method,
      payment_status: paymentStatus,
      items: itemsSnapshot,
      subtotal,
      discount: savedDiscount,
      total,
      currency: displayCurrency
    });
  }

  // 3. CAMERA BARCODE SCANNER (html5-qrcode)
  function startBarcodeScanner(mode) {
    scanTargetMode = mode;
    $("scannerDialog").showModal();
    if (!window.Html5Qrcode) {
      $("qrReader").innerHTML = `<div class="empty" style="color:#fff">Camera scanner library offline. Use USB scanner.</div>`;
      return;
    }
    html5QrScanner = new Html5Qrcode("qrReader");
    html5QrScanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 250, height: 150 } },
      decodedText => {
        stopBarcodeScanner();
        if (scanTargetMode === "pos") {
          addProductByBarcode(decodedText);
        } else if (scanTargetMode === "product") {
          $("pSku").value = decodedText.trim();
          toast(`Barcode: ${decodedText.trim()}`);
        }
      },
      () => {}
    ).catch(err => {
      console.warn(err);
      $("qrReader").innerHTML = `<div class="empty" style="color:#fff">Camera permission denied or unavailable.</div>`;
    });
  }

  function stopBarcodeScanner() {
    if (html5QrScanner) {
      html5QrScanner.stop().then(() => html5QrScanner.clear()).catch(() => {});
      html5QrScanner = null;
    }
    if ($("scannerDialog").open) $("scannerDialog").close();
  }

  // 4. PRODUCTS PAGE
  function productsPage(root) {
    const canEdit = hasPermission("products.manage");
    const canViewCost = hasPermission("finance.view");
    root.innerHTML = `
      ${!canEdit ? `<div class="notice">${t("staff_only_notice")}</div>` : ""}
      <div class="toolbar">
        <input id="productSearch" placeholder="${lang === "km" ? "ស្វែងរកឈ្មោះទំនិញ ឬបាកូដ..." : "Search product or barcode..."}">
        ${canEdit ? `<button class="btn outline" id="exportProducts">Export CSV</button><button class="btn outline" id="importProducts">Import CSV</button><button class="btn outline" id="manageCategories">Categories</button><input id="productCsvFile" type="file" accept=".csv,text/csv" hidden><button class="btn primary" id="addProduct">${t("add_product_btn")}</button>` : ""}
      </div>
      <div id="productRows"></div>
    `;

    const draw = () => {
      const q = $("productSearch").value.toLowerCase();
      const rows = activeProducts().filter(p => (p.name + p.sku + p.category).toLowerCase().includes(q));
      $("productRows").innerHTML = `
        <div class="product-management-list">
          ${rows.map(p => `
            <article class="product-management-row">
              <div class="tile-image product-management-image">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : svgIcon("box")}</div>
              <div class="tile-info product-management-info">
                <b>${esc(p.name)}</b>
                <small>${esc(p.sku)} <span class="product-meta-dot">•</span> ${esc(p.category || "General")}</small>
              </div>
              <div class="product-management-numbers">
                ${canViewCost ? `<span class="product-cost"><small>COST</small>${dualPrice(p.cost_price_usd ?? p.cost_price,p.cost_price_khr)}</span>` : ""}
                <span class="product-price"><small>PRICE</small>${dualPrice(p.selling_price_usd ?? p.selling_price,p.selling_price_khr)}</span>
                <span class="product-stock"><small>STOCK</small><b class="pill ${qty(p.id) <= 0 ? "out" : qty(p.id) <= p.min_stock ? "low" : ""}">${qty(p.id)}</b></span>
              </div>
              ${canEdit ? `<div class="product-management-actions"><button class="mini" data-edit="${p.id}">Edit</button><button class="mini" data-label="${p.id}">Label</button><button class="mini danger" data-product-disable="${p.id}">Deactivate</button></div>` : ""}
            </article>
          `).join("") || `<div class="empty">${t("no_data")}</div>`}
        </div>
      `;
    };

    draw();
    $("productSearch").oninput = draw;
    if (canEdit) {
      $("addProduct").onclick = () => openProduct();
      $("exportProducts").onclick = () => exportCsv("yukk-products.csv", [["Name","SKU","Category","Cost USD","Cost KHR","Price USD","Price KHR","Min Stock","Active"], ...products.map(p => [p.name,p.sku,p.category,p.cost_price_usd ?? p.cost_price,p.cost_price_khr,p.selling_price_usd ?? p.selling_price,p.selling_price_khr,p.min_stock,p.is_active])]);
      $("importProducts").onclick = () => $("productCsvFile").click();
      $("manageCategories").onclick = async () => {
        const categories = [...new Set(products.map(p => String(p.category || "General").trim()).filter(Boolean))].sort();
        if (!categories.length) return toast("No categories found");
        const chosen = prompt(`Categories:\n${categories.map((c,i)=>`${i+1}. ${c}`).join("\n")}\nEnter category number to manage:`);
        const oldName = categories[Number(chosen)-1]; if (!oldName) return;
        const action = prompt(`Manage "${oldName}". Type R to rename or D to move products to General:`);
        if (!action) return;
        try {
          if (action.toLowerCase() === "r") { const newName = prompt("New category name:", oldName); if (!newName?.trim()) return; const { error } = await cloud.rpc("admin_update_product_category", { p_old_category: oldName, p_new_category: newName.trim() }); if (error) throw error; }
          else if (action.toLowerCase() === "d") { if (!confirm(`Move all products in ${oldName} to General?`)) return; const { error } = await cloud.rpc("admin_update_product_category", { p_old_category: oldName, p_new_category: "General" }); if (error) throw error; }
          else return;
          await refresh(); render(); toast("Category updated");
        } catch (err) { fail(err); }
      };
      $("productCsvFile").onchange = async e => {
        const file = e.target.files?.[0]; if (!file) return;
        try {
          const data = parseCsv(await file.text());
          if (data.length < 2) throw new Error("CSV must contain a header row and at least one product");
          const headers = data[0].map(x => x.trim().toLowerCase());
          const col = (...names) => headers.findIndex(h => names.includes(h));
          const idx = { name: col("name","product name"), sku: col("sku","barcode"), category: col("category"), cost: col("cost","cost_price"), price: col("price","selling_price"), min: col("min stock","min_stock") };
          if (idx.name < 0 || idx.sku < 0 || idx.price < 0) throw new Error("CSV headers must include Name, SKU and Price");
          let count = 0;
          for (const r of data.slice(1)) {
            if (!r[idx.name]?.trim() || !r[idx.sku]?.trim()) continue;
            const sku = r[idx.sku].trim();
            const existing = products.find(x => x.sku.toLowerCase() === sku.toLowerCase());
            const payload = { p_id: existing?.id || null, p_name: r[idx.name].trim(), p_sku: sku, p_category: idx.category >= 0 ? (r[idx.category] || "General") : "General", p_cost_usd: idx.cost >= 0 ? Number(r[idx.cost] || 0) : 0, p_cost_khr: existing?.cost_price_khr || 0, p_price_usd: Number(r[idx.price]), p_price_khr: existing?.selling_price_khr || 0, p_min_stock: idx.min >= 0 ? Number(r[idx.min] || 0) : 0, p_branch_id: currentBranch, p_quantity: existing ? qty(existing.id) : 0 };
            if (!Number.isFinite(payload.p_price_usd) || payload.p_price_usd < 0 || !Number.isFinite(payload.p_price_khr) || payload.p_price_khr < 0) continue;
            const { error } = await cloud.rpc("admin_upsert_product", payload); if (error) throw error; count++;
          }
          await refresh(); render(); toast(`Imported ${count} products`);
        } catch (err) { fail(err); } finally { e.target.value = ""; }
      };
      $("productRows").onclick = async e => {
        const labelId = e.target.closest("[data-label]")?.dataset.label;
        if (labelId) { const product = products.find(p => p.id === labelId); if (product) printBarcodeLabel(product); return; }
        const editId = e.target.closest("[data-edit]")?.dataset.edit;
        if (editId) openProduct(products.find(p => p.id === editId));
        const disableId = e.target.closest("[data-product-disable]")?.dataset.productDisable;
        if (disableId && confirm("Deactivate this product? Existing sales history will be preserved.")) {
          const { error } = await cloud.rpc("admin_set_product_active", { p_product_id: disableId, p_is_active: false });
          if (error) return fail(error);
          await refresh(); render(); toast("Product deactivated");
        }
      };
    }
  }

  function openProduct(p = null) {
    if (!hasPermission("products.manage")) return toast("Product management permission required");
    $("productForm").reset();
    $("productId").value = p?.id || "";
    $("productModalTitle").textContent = p ? (lang === "km" ? "កែប្រែទំនិញ" : "Edit Product") : (lang === "km" ? "បន្ថែមទំនិញថ្មី" : "Add New Product");
    $("pName").value = p?.name || "";
    $("pSku").value = p?.sku || "";
    $("pCategory").value = p?.category || "General";
    $("productCategories").innerHTML = [...new Set(products.map(x => x.category).filter(Boolean))].sort().map(x => `<option value="${esc(x)}"></option>`).join("");
    $("pCostUsd").value = Number(hasPermission("finance.view") ? (p?.cost_price_usd ?? p?.cost_price ?? 0) : 0).toFixed(2);
    $("pCostKhr").value = String(Math.round(hasPermission("finance.view") ? (p?.cost_price_khr ?? 0) : 0));
    $("pCostUsd").disabled = !hasPermission("finance.view");
    $("pCostKhr").disabled = !hasPermission("finance.view");
    $("pCostUsd").closest("label")?.classList.toggle("hidden", !hasPermission("finance.view"));
    $("pCostKhr").closest("label")?.classList.toggle("hidden", !hasPermission("finance.view"));
    $("pPriceUsd").value = Number(p?.selling_price_usd ?? p?.selling_price ?? 1).toFixed(2);
    $("pPriceKhr").value = String(Math.round(p?.selling_price_khr ?? 0));
    $("pMin").value = p?.min_stock ?? 5;
    $("pStock").value = p ? qty(p.id) : 0;
    $("pBranch").innerHTML = branches.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join("");
    $("pBranch").value = currentBranch || "";
    const preview = $("pImagePreview"); preview.src = p?.image_url || ""; preview.style.display = p?.image_url ? "block" : "none";
    $("pImage").onchange = () => { const f = $("pImage").files?.[0]; if (!f) return; preview.src = URL.createObjectURL(f); preview.style.display = "block"; };
    $("productDialog").showModal();
  }

  async function saveProduct(e) {
    e.preventDefault();
    if (!hasPermission("products.manage")) return toast("Product management permission required");
    const existingProduct = products.find(p => p.id === $("productId").value);
    if (!hasPermission("inventory.adjust") && Number($("pStock").value || 0) !== (existingProduct ? qty(existingProduct.id) : 0)) return toast("Stock adjustment permission required");
    const payload = {
      p_id: $("productId").value || null,
      p_name: $("pName").value.trim(),
      p_sku: $("pSku").value.trim(),
      p_category: $("pCategory").value.trim() || "General",
      p_cost_usd: hasPermission("finance.view") ? Number($("pCostUsd").value || 0) : 0,
      p_cost_khr: hasPermission("finance.view") ? Number($("pCostKhr").value || 0) : 0,
      p_price_usd: Number($("pPriceUsd").value || 0),
      p_price_khr: Number($("pPriceKhr").value || 0),
      p_min_stock: Number($("pMin").value),
      p_branch_id: $("pBranch").value,
      p_quantity: Number($("pStock").value)
    };
    const { data: saved, error } = await cloud.rpc("admin_upsert_product", payload);
    if (error) throw error;
    // The secure RPC returns the exact product ID; avoid a global SKU lookup
    // that could be ambiguous when different Admin tenants reuse the same SKU.
    const productId = saved || payload.p_id;
    if (!productId) throw new Error("Product was saved but its ID was not returned");
    await uploadProductImage(productId);
    await logActivity(payload.p_id ? "product_updated" : "product_created", "product", { product_id: productId, sku: payload.p_sku, branch_id: payload.p_branch_id });
    $("productDialog").close();
    await refresh();
    toast(lang === "km" ? "រក្សាទុកទំនិញជោគជ័យ!" : "Product saved to Cloud");
  }

  // 5. INVENTORY PAGE
  function inventoryPage(root) {
    const canAdjust = hasPermission("inventory.adjust");
    const canTransfer = hasPermission("inventory.transfer");
    const canEdit = canAdjust || canTransfer;
    const rows = branchInventory();
    root.innerHTML = `
      <div class="toolbar"><input id="inventorySearch" placeholder="Search product / SKU"><button class="btn outline" id="exportInventory">Export CSV</button>${canTransfer ? `<button class="btn outline" id="stockTransfer">Stock Transfer</button>` : ""}${canAdjust ? `<button class="btn outline" id="stockTake">Stock Take</button>` : ""}</div>
      <div class="notice">${canEdit
        ? (lang === "km" ? "ការកែតម្រូវស្តុកត្រូវបានកត់ត្រាដោយស្វ័យប្រវត្តិទៅក្នុង stock_movements។" : "Stock adjustments are protected by RLS and logged in stock_movements.")
        : t("staff_only_notice")}</div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>PRODUCT</th><th>BARCODE</th><th>ON HAND</th><th>MIN STOCK</th>${canAdjust ? "<th>QUICK ADJUST</th>" : ""}</tr></thead>
          <tbody>
            ${rows.map(x => `
              <tr>
                <td><b>${esc(x.products?.name || "")}</b></td>
                <td><code>${esc(x.products?.sku || "")}</code></td>
                <td><b>${x.quantity}</b></td>
                <td>${x.products?.min_stock ?? 0}</td>
                ${canAdjust ? `<td>
                  <div class="row-actions quick-adjust">
                    <input class="quick-adjust-input" type="number" step="1" inputmode="numeric" placeholder="+ / −" aria-label="Stock adjustment for ${esc(x.products?.name || "")}" data-adjust-input="${x.product_id}">
                    <button class="mini primary quick-adjust-save" data-adjust-save="${x.product_id}">Save</button>
                  </div>
                </td>` : ""}
              </tr>
            `).join("") || `<tr><td colspan="${profile?.role === "admin" ? 7 : 6}" class="empty">${t("no_data")}</td></tr>`}
          </tbody>
        </table>
      </div>
    `;

    $("exportInventory").onclick = () => { const finance=hasPermission("finance.view"); const header=["Product","SKU","Branch","Quantity","Minimum",...(finance?["Unit Cost USD","Unit Cost KHR","Stock Value USD","Stock Value KHR"]:[])]; exportCsv("yukk-inventory.csv",[header,...rows.map(x=>[x.products?.name,x.products?.sku,branchName(x.branch_id),x.quantity,x.products?.min_stock,...(finance?[x.products?.cost_price_usd ?? x.products?.cost_price,x.products?.cost_price_khr,Number(x.quantity)*(x.products?.cost_price_usd ?? x.products?.cost_price ?? 0),Number(x.quantity)*(x.products?.cost_price_khr ?? 0)]:[])])]); };
    if (canTransfer) {
      $("stockTransfer").onclick = async () => {
        const targets = branches.filter(b => b.id !== currentBranch);
        if (!targets.length) return toast("No other accessible branch available");
        const target = prompt(`Transfer to branch:\n${targets.map((b,i)=>`${i+1}. ${b.name}`).join("\n")}\nEnter number:`);
        const dest = targets[Number(target)-1]; if (!dest) return;
        const sku = prompt("Enter product SKU / barcode:"); if (!sku) return;
        const product = products.find(p => p.sku.toLowerCase() === sku.trim().toLowerCase()); if (!product) return toast("Product not found");
        const n = Number(prompt(`Quantity to transfer (available ${qty(product.id)}):`, "1"));
        if (!Number.isInteger(n) || n <= 0 || n > qty(product.id)) return toast("Invalid quantity / insufficient stock");
        const note = prompt("Reference / note (optional):", "Branch transfer") || "Branch transfer";
        try { const { error } = await cloud.rpc("yukk_stock_transfer", { p_from_branch_id: currentBranch, p_to_branch_id: dest.id, p_product_id: product.id, p_quantity: n, p_reference: note }); if (error) throw error; await logActivity("stock_transfer", "inventory", { product_id: product.id, quantity: n, from_branch_id: currentBranch, to_branch_id: dest.id }); await refresh(); render(); toast("Stock transferred"); } catch (err) { fail(err); }
      };
    }
    if (canAdjust) {
      $("stockTake").onclick = async () => {
        const sku = prompt("Enter product SKU / barcode to count:"); if (!sku) return;
        const product = products.find(p => p.sku.toLowerCase() === sku.trim().toLowerCase()); if (!product) return toast("Product not found");
        const counted = Number(prompt(`Physical counted quantity for ${product.name}:`, String(qty(product.id))));
        if (!Number.isInteger(counted) || counted < 0) return toast("Enter a valid whole number");
        const note = prompt("Stock take note (optional):", "Stock take") || "Stock take";
        try { const { error } = await cloud.rpc("yukk_stock_take", { p_branch_id: currentBranch, p_product_id: product.id, p_counted_quantity: counted, p_note: note }); if (error) throw error; await logActivity("stock_take", "inventory", { product_id: product.id, counted_quantity: counted, branch_id: currentBranch }); await refresh(); render(); toast("Stock take saved"); } catch (err) { fail(err); }
      };
    }
    $("inventorySearch").oninput = () => {
      const term = $("inventorySearch").value.toLowerCase();
      root.querySelectorAll("tbody tr").forEach(tr => tr.hidden = !tr.textContent.toLowerCase().includes(term));
    };
    if (canAdjust) {
      const adjustStock = async (productId, delta, note) => {
        const { error } = await cloud.rpc("admin_adjust_stock", { p_branch_id: currentBranch, p_product_id: productId, p_delta: delta, p_note: note });
        if (error) throw error;
        await logActivity("stock_adjustment", "inventory", { product_id: productId, quantity_delta: delta, branch_id: currentBranch, note });
        await refresh(); render(); toast(lang === "km" ? "បានកែប្រែចំនួនស្តុក" : "Stock updated");
      };
      root.querySelectorAll("[data-adjust-save]").forEach(b => b.onclick = async () => {
        const productId = b.dataset.adjustSave;
        const input = root.querySelector('[data-adjust-input="' + productId + '"]');
        const delta = Number(input?.value);
        if (!Number.isInteger(delta) || delta === 0) return toast(lang === "km" ? "សូមបញ្ចូលចំនួនវិជ្ជមាន ឬអវិជ្ជមាន" : "Enter a non-zero whole number");
        if (qty(productId) + delta < 0) return toast(lang === "km" ? "ស្តុកមិនគ្រប់គ្រាន់" : "Insufficient stock");
        b.disabled = true;
        try { await adjustStock(productId, delta, "Manual adjustment"); }
        catch (err) { fail(err); b.disabled = false; }
      });
    }
    const history = stockMovements.filter(m => m.branch_id === currentBranch);
    const inventoryValue = rows.reduce((sum, x) => sum + Number(x.quantity || 0) * Number(x.products?.cost_price || 0), 0);
    root.insertAdjacentHTML("beforeend", `
      ${hasPermission("finance.view") ? `<div class="stat-card" style="margin-top:16px"><div class="stat-top"><span>Inventory Value · ${esc(branchName())}</span><span class="stat-icon">${currencySymbol()}</span></div><div class="stat-value">${money(inventoryValue)}</div><div class="stat-foot">Quantity × Cost Price</div></div>` : ""}
      <div class="panel" style="margin-top:18px"><div class="section-row"><h2>Inventory History</h2><div class="row-actions"><input id="movementSearch" placeholder="Filter movement history"><button class="btn outline" id="exportMovements">Export CSV</button></div></div>
        <div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Product</th><th>Type</th><th>Change</th><th>Reference</th></tr></thead><tbody>
          ${history.map(m => { const product = products.find(p => p.id === m.product_id); return `<tr><td>${new Date(m.created_at).toLocaleString()}</td><td>${esc(product?.name || m.product_id)}</td><td>${esc(m.movement_type || "adjustment")}</td><td>${Number(m.quantity_delta) > 0 ? "+" : ""}${m.quantity_delta}</td><td>${esc(m.reference || "—")}</td></tr>`; }).join("") || `<tr><td colspan="5" class="empty">${t("no_data")}</td></tr>`}
        </tbody></table></div>
      </div>`);
    $("exportMovements").onclick = () => exportCsv("yukk-stock-movements.csv", [["Date","Product","Movement","Quantity Delta","Reference"], ...history.map(m => [m.created_at, products.find(p => p.id === m.product_id)?.name, m.movement_type, m.quantity_delta, m.reference])]);
    $("movementSearch").oninput = () => { const term = $("movementSearch").value.toLowerCase(); root.querySelectorAll(".panel:last-child tbody tr").forEach(tr => tr.hidden = !tr.textContent.toLowerCase().includes(term)); };
  }

  // 6. SALES HISTORY & PRINTABLE RECEIPT
  function salesPage(root) {
    const rows = sales.filter(s => s.branch_id === currentBranch);
    root.innerHTML = `
      <div class="toolbar">
        <input id="salesSearch" placeholder="${lang === "km" ? "ស្វែងរកលេខវិក្កយបត្រ..." : "Search invoice number..."}">
        <button class="btn outline" id="exportSales">Export CSV</button>
      </div>
      <div id="salesRows"></div>
    `;
    const draw = () => {
      const q = $("salesSearch").value.toLowerCase();
      const list = rows.filter(s => s.invoice_no.toLowerCase().includes(q));
      $("salesRows").innerHTML = `
        <div class="table-wrap staff-table-scroll">
          <table class="data-table">
            <thead><tr><th>INVOICE</th><th>DATE</th><th>PAYMENT</th><th>STATUS</th><th>TOTAL</th><th>RECEIPT</th>${profile?.role === "admin" ? "<th>ACTION</th>" : ""}</tr></thead>
            <tbody>
              ${list.map(s => `
                <tr>
                  <td><b>${esc(s.invoice_no)}</b></td>
                  <td>${new Date(s.created_at).toLocaleString()}</td>
                  <td>${esc(s.payment_method)}</td>
                  <td><span class="pill ${s.payment_status === "pending" ? "low" : ""}">${esc(s.payment_status)}</span></td>
                  <td><b>${formatMoney(s.total, s.currency || "USD")}</b></td>
                  <td><button class="mini" data-print-sale="${s.id}">🖨 Print</button></td>
                  ${profile?.role === "admin" ? `<td>${s.payment_status !== "void" ? `<button class="mini danger" data-void-sale="${s.id}">${lang === "km" ? "បោះបង់" : "Void"}</button>` : `<span class="muted">—</span>`}</td>` : ""}
                </tr>
              `).join("") || `<tr><td colspan="6" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      `;
      $("salesRows").querySelectorAll("[data-void-sale]").forEach(btn => {
        btn.onclick = async () => {
          const sale = rows.find(x => x.id === btn.dataset.voidSale);
          if (!sale || profile?.role !== "admin" || sale.payment_status === "void") return;
          const warning = lang === "km"
            ? `តើអ្នកប្រាកដថាចង់បោះបង់ Order ${sale.invoice_no} មែនទេ? ស្តុកនឹងត្រឡប់ទៅវិញ។ ប្រសិនបើបានទទួលប្រាក់រួច ត្រូវសងប្រាក់អតិថិជនដោយដៃ។`
            : `Void order ${sale.invoice_no}? Stock will be restored. If money was already collected, refund the customer manually.`;
          if (!confirm(warning)) return;
          const reason = prompt(lang === "km" ? "មូលហេតុនៃការបោះបង់ Order:" : "Reason for voiding this order:");
          if (reason === null || !reason.trim()) return toast(lang === "km" ? "សូមបញ្ចូលមូលហេតុ" : "A reason is required");
          btn.disabled = true;
          try {
            const { error } = await cloud.rpc("yukk_admin_void_sale", { p_sale_id: sale.id, p_reason: reason.trim() });
            if (error) throw error;
            toast(lang === "km" ? "បានបោះបង់ Order និងស្តារស្តុកវិញរួចរាល់" : "Order voided and stock restored");
            await refresh();
            setPage("sales");
          } catch (err) { fail(err); btn.disabled = false; }
        };
      });
      $("salesRows").querySelectorAll("[data-print-sale]").forEach(btn => {

        btn.onclick = () => {
          const sale = sales.find(x => x.id === btn.dataset.printSale);
          if (!sale) return;
          const items = saleItems.filter(i => i.sale_id === sale.id).map(i => ({
            name: i.product_name,
            quantity: i.quantity,
            price: Number(i.unit_price)
          }));
          openReceiptModal({
            invoice_no: sale.invoice_no,
            date: new Date(sale.created_at).toLocaleString(),
            branch: branchName(sale.branch_id),
            cashier: profile.full_name,
            method: sale.payment_method,
            payment_status: sale.payment_status,
            items,
            subtotal: Number(sale.subtotal || sale.total),
            discount: Number(sale.discount || 0),
            total: Number(sale.total),
            currency: sale.currency || "USD"
          });
        };
      });
    };
    draw();
    $("salesSearch").oninput = draw;
    $("exportSales").onclick = () => exportCsv("yukk-sales.csv", [["Invoice","Date","Branch","Payment","Status","Subtotal","Discount","Total"], ...rows.map(s => [s.invoice_no,s.created_at,branchName(s.branch_id),s.payment_method,s.payment_status,s.subtotal,s.discount,s.total])]);
  }

  function openReceiptModal(receipt) {
    $("receiptPrintArea").innerHTML = `
      <div class="receipt-header">
        <h3>YUKK POS</h3>
        <div>${esc(receipt.branch)}</div>
      </div>
      <div class="receipt-meta">
        <div>Invoice: <b>${esc(receipt.invoice_no)}</b></div>
        <div>Date: ${esc(receipt.date)}</div>
        <div>Staff: ${esc(receipt.cashier)}</div>
        <div>Payment: ${esc(receipt.method.toUpperCase())}</div>
        <div>Status: <b>${esc((receipt.payment_status || "unknown").toUpperCase())}</b></div>
      </div>
      <table class="receipt-table">
        <thead><tr><th>Item</th><th>Qty</th><th style="text-align:right">Total</th></tr></thead>
        <tbody>
          ${receipt.items.map(i => `<tr><td>${esc(i.name)}</td><td>x${i.quantity}</td><td style="text-align:right">${formatMoney(i.price * i.quantity, receipt.currency || "USD")}</td></tr>`).join("")}
        </tbody>
      </table>
      <div class="receipt-totals">
        <div><span>Subtotal:</span><span>${formatMoney(receipt.subtotal, receipt.currency || "USD")}</span></div>
        ${receipt.discount > 0 ? `<div><span>Discount:</span><span>-${formatMoney(receipt.discount, receipt.currency || "USD")}</span></div>` : ""}
        <div style="font-weight:bold;font-size:15px"><span>TOTAL:</span><span>${formatMoney(receipt.total, receipt.currency || "USD")}</span></div>
      </div>
      <div class="receipt-footer">
        អរគុណសម្រាប់ការគាំទ្រ!<br>Thank you for your business!
      </div>
    `;
    $("receiptDialog").showModal();
  }

  // 7. REPORTS PAGE — sales, other income, expenses and cash/bank ledger
  function reportsPage(root) {
    const canManageFinance = hasPermission("finance.manage");
    let fromDate = "";
    let toDate = "";
    const toUSD = e => Number(e.amount || 0);
    const originalAmount = e => e.currency === "KHR"
      ? "៛" + Math.round(Number(e.amount || 0)).toLocaleString("en-US")
      : "$" + Number(e.amount || 0).toFixed(2);
    const label = (km, en) => lang === "km" ? km : en;

    function draw() {
      const salesRows = sales.filter(s => s.branch_id === currentBranch && s.payment_status !== "void"
        && (!fromDate || s.created_at.slice(0,10) >= fromDate)
        && (!toDate || s.created_at.slice(0,10) <= toDate));
      const paidSales = salesRows.filter(s => s.payment_status === "paid");
      const salesRevenue = paidSales.filter(s => (s.currency || "USD") === displayCurrency).reduce((a,s) => a + Number(s.total || 0), 0);
      const ids = new Set(salesRows.map(s => s.id));
      const items = saleItems.filter(i => ids.has(i.sale_id) && (salesRows.find(s => s.id === i.sale_id)?.currency || "USD") === displayCurrency);
      const totalCost = items.reduce((a,i) => a + Number(i.unit_cost || 0) * Number(i.quantity || 0), 0);
      const entries = expenseRecords.filter(e => e.branch_id === currentBranch
        && (!fromDate || e.created_at.slice(0,10) >= fromDate)
        && (!toDate || e.created_at.slice(0,10) <= toDate));
      const otherIncome = entries.filter(e => e.entry_type === "income" && e.currency === displayCurrency).reduce((a,e) => a + toUSD(e), 0);
      const expenses = entries.filter(e => e.entry_type === "expense" && e.currency === displayCurrency).reduce((a,e) => a + toUSD(e), 0);
      const net = salesRevenue + otherIncome - totalCost - expenses;
      const paymentSummary = [["cash","USD"],["cash","KHR"],["bank","USD"],["bank","KHR"]].map(([method,currency]) => {
        const group = entries.filter(e => e.payment_method === method && e.currency === currency);
        const income = group.filter(e => e.entry_type === "income").reduce((a,e) => a + Number(e.amount || 0),0);
        const expense = group.filter(e => e.entry_type === "expense").reduce((a,e) => a + Number(e.amount || 0),0);
        const format = value => currency === "KHR" ? "៛" + Math.round(value).toLocaleString("en-US") : "$" + value.toFixed(2);
        return '<tr><td><b>' + (method === "bank" ? "Bank" : "Cash") + ' · ' + currency + '</b></td><td>' + format(income) + '</td><td>' + format(expense) + '</td><td><b>' + format(income-expense) + '</b></td></tr>';
      }).join("");

      let html = '<div class="report-filter-toolbar">' +
        '<label class="report-date-field">' + label("ចាប់ពី","From") + '<input type="date" id="reportFrom" value="' + fromDate + '"></label>' +
        '<label class="report-date-field">' + label("ដល់","To") + '<input type="date" id="reportTo" value="' + toDate + '"></label>' +
        '<button class="btn outline report-export-btn" id="exportReport">Export CSV</button></div>' +
        '<div class="section-row"><h2>' + t("nav_reports") + ' — ' + esc(branchName()) + '</h2>' +
        '<button class="btn outline" id="printReport">🖨 ' + label("បោះពុម្ពរបាយការណ៍","Print Report") + '</button></div>' +
        '<div class="stats-grid">' +
        stat(label("ចំណូលលក់","Sales Revenue"),money(salesRevenue),currencySymbol(),paidSales.filter(s => (s.currency || "USD") === displayCurrency).length + " invoices") +
        stat(label("ចំណូលផ្សេងៗ","Other Income"),money(otherIncome),"trend",label("ចំណូលកត់ត្រា","Recorded income")) +
        stat(label("ចំណាយសរុប","Total Expenses"),money(expenses),"box",label("ចំណាយកត់ត្រា","Recorded expenses")) +
        stat(label("ថ្លៃដើមទំនិញ","Product Cost"),money(totalCost),"box","COGS") +
        stat(label("លទ្ធផលសុទ្ធ","Net Result"),money(net),"trend",label("លក់ + ចំណូល − ថ្លៃដើម − ចំណាយ","Sales + income − cost − expenses")) +
        '</div>';

      if (canManageFinance) {
        html += '<div class="panel finance-entry-panel"><h2>' + label("កត់ត្រាចំណូល / ចំណាយ","Record Income / Expense") + '</h2>' +
          '<form id="financeEntryForm" class="finance-entry-form">' +
          '<label class="field-label">' + label("ប្រភេទ","Type") + '<select id="financeType" required><option value="income">' + label("ចំណូល","Income") + '</option><option value="expense">' + label("ចំណាយ","Expense") + '</option></select></label>' +
          '<label class="field-label">' + label("ប្រភេទរង","Category") + '<input id="financeCategory" maxlength="80" required placeholder="' + label("ឧ. លក់ផ្សេងៗ / ថ្លៃភ្លើង","e.g. Other income / Electricity") + '"></label>' +
          '<label class="field-label">' + label("ចំនួនទឹកប្រាក់","Amount") + '<input id="financeAmount" type="number" min="0.01" step="0.01" required placeholder="0.00"></label>' +
          '<label class="field-label">' + label("រូបិយប័ណ្ណ","Currency") + '<select id="financeCurrency"><option value="USD">$ USD</option><option value="KHR">៛ KHR</option></select></label>' +
          '<label class="field-label">' + label("វិធីទូទាត់","Payment Method") + '<select id="financeMethod"><option value="cash">' + label("សាច់ប្រាក់ Cash","Cash") + '</option><option value="bank">Bank</option></select></label>' +
          '<label class="field-label">' + label("កំណត់ចំណាំ","Description") + '<input id="financeDescription" maxlength="240" placeholder="' + label("មិនចាំបាច់","Optional") + '"></label>' +
          '<button class="btn primary full" type="submit">' + label("រក្សាទុក","Save Record") + '</button></form></div>';
      }

      html += '<div class="panel"><h2>' + label("ប្រតិបត្តិការចំណូល និងចំណាយ","Income & Expense Ledger") + '</h2>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>' + label("កាលបរិច្ឆេទ","Date") + '</th><th>' + label("ប្រភេទ","Type") + '</th><th>' + label("ប្រភេទរង","Category") + '</th><th>' + label("វិធីទូទាត់","Method") + '</th><th>' + label("ទឹកប្រាក់","Amount") + '</th><th>' + label("កំណត់ចំណាំ","Description") + '</th></tr></thead><tbody>' +
        (entries.map(e => '<tr><td>' + new Date(e.created_at).toLocaleString() + '</td><td><b>' + (e.entry_type === "income" ? label("ចំណូល","Income") : label("ចំណាយ","Expense")) + '</b></td><td>' + esc(e.category) + '</td><td>' + (e.payment_method === "bank" ? "Bank" : "Cash") + ' · ' + e.currency + '</td><td><b>' + originalAmount(e) + '</b></td><td>' + esc(e.description || "") + '</td></tr>').join("") ||
          '<tr><td colspan="6" class="empty">' + t("no_data") + '</td></tr>') + '</tbody></table></div></div>' +
        '<div class="panel"><h2>' + label("សង្ខេប Cash / Bank តាមរូបិយប័ណ្ណ","Cash / Bank by Currency") + '</h2><div class="table-wrap"><table class="data-table"><thead><tr><th>Account</th><th>Income</th><th>Expense</th><th>Net</th></tr></thead><tbody>' + paymentSummary + '</tbody></table></div></div>' +
        '<div class="panel"><h2>' + label("សង្ខេបការលក់តាមវិធីទូទាត់","Sales by Payment Method") + '</h2>' + paymentBreakdownTable(salesRows) + '</div>' +
        '<div class="panel" style="margin-top:18px"><h2>' + label("ទំនិញលក់ដាច់","Best Selling Products") + '</h2>' + bestSellerTable(items) + '</div>';

      root.innerHTML = html;
      $("reportFrom").onchange = () => { fromDate = $("reportFrom").value; draw(); };
      $("reportTo").onchange = () => { toDate = $("reportTo").value; draw(); };
      $("printReport").onclick = () => window.print();
      $("exportReport").onclick = () => exportCsv("yukk-report.csv", [
        ["Type","Date","Category","Payment Method","Currency","Amount","Description"],
        ...entries.map(e => [e.entry_type,e.created_at,e.category,e.payment_method,e.currency,e.amount,e.description || ""]),
        ...salesRows.map(s => ["sale",s.created_at,"Sales",s.payment_method,s.currency || "USD",s.total,s.invoice_no])
      ]);

      const currencyInput = $("financeCurrency");
      const amountInput = $("financeAmount");
      if (currencyInput && amountInput) currencyInput.onchange = () => { amountInput.step = currencyInput.value === "KHR" ? "1" : "0.01"; };
      const form = $("financeEntryForm");
      if (form) form.onsubmit = async event => {
        event.preventDefault();
        const amount = Number($("financeAmount").value);
        if (!Number.isFinite(amount) || amount <= 0) return toast(label("សូមបញ្ចូលចំនួនទឹកប្រាក់ត្រឹមត្រូវ","Enter a valid amount"));
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
          const type = $("financeType").value;
          const currency = $("financeCurrency").value;
          const method = $("financeMethod").value;
          const { error } = await cloud.from("expense_records").insert({
            branch_id: currentBranch, entry_type: type, category: $("financeCategory").value.trim(),
            description: $("financeDescription").value.trim() || null, amount, currency,
            payment_method: method, created_by: profile.id
          });
          if (error) throw error;
          await logActivity("finance_record_created","finance_record",{entry_type:type,amount,currency,payment_method:method,branch_id:currentBranch});
          await refresh();
          toast(label("បានរក្សាទុកជោគជ័យ","Record saved successfully"));
        } catch (error) {
          console.error(error);
          toast(error.message || label("រក្សាទុកមិនបាន","Could not save record"));
          button.disabled = false;
        }
      };
    }
    draw();
  }

  function bestSellerTable(items) {
    const totals = new Map();
    items.forEach(i => { const key = i.product_name || "Unknown"; totals.set(key, (totals.get(key) || 0) + Number(i.quantity || 0)); });
    const sorted = [...totals.entries()].sort((a,b) => b[1]-a[1]).slice(0,10);
    return `<div class="table-wrap"><table class="data-table"><thead><tr><th>Product</th><th>Units Sold</th></tr></thead><tbody>${sorted.map(([name,qty]) => `<tr><td>${esc(name)}</td><td><b>${qty}</b></td></tr>`).join("") || `<tr><td colspan="2" class="empty">${t("no_data")}</td></tr>`}</tbody></table></div>`;
  }

  function paymentBreakdownTable(rows) {
    const map = {};
    rows.forEach(s => {
      const m = s.payment_method || "other";
      if (!map[m]) map[m] = { count: 0, sum: 0 };
      map[m].count++;
      map[m].sum += Number(s.total);
    });
    const entries = Object.entries(map);
    return `<div class="table-wrap"><table class="data-table"><thead><tr><th>PAYMENT METHOD</th><th>TRANSACTIONS</th><th>TOTAL AMOUNT</th></tr></thead><tbody>${
      entries.map(([m, v]) => `<tr><td><b>${esc(m.toUpperCase())}</b></td><td>${v.count}</td><td><b>${money(v.sum)}</b></td></tr>`).join("") ||
      `<tr><td colspan="3" class="empty">${t("no_data")}</td></tr>`
    }</tbody></table></div>`;
  }

  // 8. BRANCHES PAGE

  // Business operations pages — all records are branch-scoped and protected by RLS/RPC.
  async function customersPage(root) {
    if (!currentBranch) { root.innerHTML = '<div class="notice">Select an active branch first.</div>'; return; }
    root.innerHTML = '<div class="panel">Loading customers…</div>';
    const {data,error}=await cloud.from("customers").select("*").eq("branch_id",currentBranch).order("created_at",{ascending:false});
    if(error){root.innerHTML='<div class="notice">Customer module migration is required.</div>';return;}
    customerRows=data||[];
    root.innerHTML=`<div class="toolbar"><input id="customerSearch" placeholder="Search customer name / phone">${hasPermission("customers.manage") ? '<button class="btn primary" id="addCustomer">+ Add Customer</button>' : ""}<button class="btn outline" id="exportCustomers">Export CSV</button></div><div id="customerTable"></div>`;
    const draw=()=>{const q=$("customerSearch").value.toLowerCase();const rows=customerRows.filter(x=>(x.name+x.phone+x.email).toLowerCase().includes(q));$("customerTable").innerHTML=`<div class="table-wrap"><table class="data-table"><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Address</th><th>Action</th></tr></thead><tbody>${rows.map(x=>`<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.phone||"—")}</td><td>${esc(x.email||"—")}</td><td>${esc(x.address||"—")}</td><td>${hasPermission("customers.manage") ? '<button class="mini" data-edit-contact="${x.id}">Edit</button>' : "—"}</td></tr>`).join("")||'<tr><td colspan="5">No customers yet</td></tr>'}</tbody></table></div>`;};
    const edit=async row=>{const name=prompt("Customer name:",row?.name||"");if(name===null)return;const phone=prompt("Phone:",row?.phone||"")??"";const email=prompt("Email:",row?.email||"")??"";const address=prompt("Address:",row?.address||"")??"";const note=prompt("Note:",row?.note||"")??"";const {error}=await cloud.rpc("yukk_upsert_contact",{p_kind:"customer",p_id:row?.id||null,p_branch_id:currentBranch,p_name:name,p_phone:phone,p_email:email,p_address:address,p_note:note});if(error)return fail(error);toast("Customer saved");customersPage(root);};
    $("addCustomer")?.addEventListener("click",()=>edit(null));$("customerSearch").oninput=draw;$("exportCustomers").onclick=()=>exportCsv("customers.csv",[["Name","Phone","Email","Address"],...customerRows.map(x=>[x.name,x.phone,x.email,x.address])]);$("customerTable").onclick=e=>{const id=e.target.closest("[data-edit-contact]")?.dataset.editContact;if(id)edit(customerRows.find(x=>x.id===id));};draw();
  }

  async function suppliersPage(root) {
    if (!currentBranch) { root.innerHTML = '<div class="notice">Select an active branch first.</div>'; return; }
    root.innerHTML='<div class="panel">Loading suppliers…</div>';
    const {data,error}=await cloud.from("suppliers").select("*").eq("branch_id",currentBranch).order("created_at",{ascending:false});
    if(error){root.innerHTML='<div class="notice">Supplier module migration is required.</div>';return;}
    supplierRows=data||[];
    root.innerHTML=`<div class="toolbar"><input id="supplierSearch" placeholder="Search supplier name / phone">${hasPermission("suppliers.manage") ? '<button class="btn primary" id="addSupplier">+ Add Supplier</button>' : ""}<button class="btn outline" id="exportSuppliers">Export CSV</button></div><div id="supplierTable"></div>`;
    const draw=()=>{const q=$("supplierSearch").value.toLowerCase();const rows=supplierRows.filter(x=>(x.name+x.phone+x.email).toLowerCase().includes(q));$("supplierTable").innerHTML=`<div class="table-wrap"><table class="data-table"><thead><tr><th>Supplier</th><th>Phone</th><th>Email</th><th>Address</th><th>Action</th></tr></thead><tbody>${rows.map(x=>`<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.phone||"—")}</td><td>${esc(x.email||"—")}</td><td>${esc(x.address||"—")}</td><td>${hasPermission("suppliers.manage") ? '<button class="mini" data-edit-supplier="${x.id}">Edit</button>' : "—"}</td></tr>`).join("")||'<tr><td colspan="5">No suppliers yet</td></tr>'}</tbody></table></div>`;};
    const edit=async row=>{const name=prompt("Supplier name:",row?.name||"");if(name===null)return;const phone=prompt("Phone:",row?.phone||"")??"";const email=prompt("Email:",row?.email||"")??"";const address=prompt("Address:",row?.address||"")??"";const note=prompt("Note:",row?.note||"")??"";const {error}=await cloud.rpc("yukk_upsert_contact",{p_kind:"supplier",p_id:row?.id||null,p_branch_id:currentBranch,p_name:name,p_phone:phone,p_email:email,p_address:address,p_note:note});if(error)return fail(error);toast("Supplier saved");suppliersPage(root);};
    $("addSupplier")?.addEventListener("click",()=>edit(null));$("supplierSearch").oninput=draw;$("exportSuppliers").onclick=()=>exportCsv("suppliers.csv",[["Name","Phone","Email","Address"],...supplierRows.map(x=>[x.name,x.phone,x.email,x.address])]);$("supplierTable").onclick=e=>{const id=e.target.closest("[data-edit-supplier]")?.dataset.editSupplier;if(id)edit(supplierRows.find(x=>x.id===id));};draw();
  }

  async function purchasesPage(root) {
    if(!currentBranch){root.innerHTML='<div class="notice">Select an active branch first.</div>';return;}
    const [{data:rows,error},{data:suppliers}]=await Promise.all([cloud.from("purchase_orders").select("id,reference_no,status,subtotal,note,created_at,suppliers(name)").eq("branch_id",currentBranch).order("created_at",{ascending:false}).limit(300),cloud.from("suppliers").select("id,name").eq("branch_id",currentBranch).order("name")]);
    if(error){root.innerHTML='<div class="notice">Purchase module migration is required.</div>';return;}purchaseRows=rows||[];
    root.innerHTML=`<div class="toolbar">${hasPermission("purchases.manage") ? '<button class="btn primary" id="newPurchase">+ Receive Stock / New Purchase</button>' : ""}<button class="btn outline" id="exportPurchases">Export CSV</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Reference</th><th>Supplier</th><th>Date</th><th>Status</th><th>Total</th></tr></thead><tbody>${purchaseRows.map(x=>`<tr><td><b>${esc(x.reference_no)}</b></td><td>${esc(x.suppliers?.name||"—")}</td><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.status)}</td><td>${money(x.subtotal)}</td></tr>`).join("")||'<tr><td colspan="5">No purchase records</td></tr>'}</tbody></table></div>`;
    $("exportPurchases").onclick=()=>exportCsv("purchases.csv",[["Reference","Supplier","Date","Status","Total"],...purchaseRows.map(x=>[x.reference_no,x.suppliers?.name,x.created_at,x.status,x.subtotal])]);
    $("newPurchase")?.addEventListener("click",async()=>{const available=activeProducts();if(!available.length)return toast("Create products first");const productId=prompt("Enter product SKU or exact product name:\n"+available.map(p=>p.sku+" — "+p.name).join("\n"));if(!productId)return;const p=available.find(x=>x.sku.toLowerCase()===productId.toLowerCase()||x.name.toLowerCase()===productId.toLowerCase());if(!p)return toast("Product not found");const quantity=Number(prompt("Receive quantity:", "1"));if(!Number.isInteger(quantity)||quantity<=0)return toast("Invalid quantity");const cost=Number(prompt("Unit cost (USD):",String(p.cost_price||0)));if(!Number.isFinite(cost)||cost<0)return toast("Invalid cost");const supplierName=prompt("Supplier name (optional):\n"+(suppliers||[]).map(s=>s.name).join("\n"));const supplierMatch=(suppliers||[]).find(s=>s.name.toLowerCase()===String(supplierName||"").toLowerCase());if(supplierName&&supplierName.trim()&&!supplierMatch)return toast("Supplier not found");const supplierId=supplierMatch?.id||null;const ref=prompt("Reference number (optional):","")??"";const note=prompt("Note (optional):","")??"";const {error}=await cloud.rpc("yukk_receive_purchase",{p_branch_id:currentBranch,p_supplier_id:supplierId||null,p_reference_no:ref,p_note:note,p_items:[{product_id:p.id,quantity,unit_cost:cost}]});if(error)return fail(error);toast("Stock received successfully");await refresh();setPage("purchases");});
  }

  async function returnsPage(root) {
    if(!currentBranch){root.innerHTML='<div class="notice">Select an active branch first.</div>';return;}
    const {data:rows,error}=await cloud.from("sale_returns").select("id,reference_no,sale_id,reason,refund_method,total,created_at").eq("branch_id",currentBranch).order("created_at",{ascending:false}).limit(300);
    if(error){root.innerHTML='<div class="notice">Return module migration is required.</div>';return;}returnRows=rows||[];
    const eligible=sales.filter(s=>s.branch_id===currentBranch&&["paid","refunded"].includes(s.payment_status));
    root.innerHTML=`<div class="toolbar">${hasPermission("returns.manage") ? '<button class="btn primary" id="newReturn">+ Process Return / Refund</button>' : ""}<button class="btn outline" id="exportReturns">Export CSV</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Return Ref</th><th>Sale ID</th><th>Date</th><th>Method</th><th>Refund</th><th>Reason</th></tr></thead><tbody>${returnRows.map(x=>`<tr><td><b>${esc(x.reference_no)}</b></td><td>${esc(x.sale_id.slice(0,8))}</td><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.refund_method)}</td><td>${money(x.total)}</td><td>${esc(x.reason||"—")}</td></tr>`).join("")||'<tr><td colspan="6">No returns yet</td></tr>'}</tbody></table></div>`;
    $("exportReturns").onclick=()=>exportCsv("returns.csv",[["Reference","Sale ID","Date","Method","Refund","Reason"],...returnRows.map(x=>[x.reference_no,x.sale_id,x.created_at,x.refund_method,x.total,x.reason])]);
    $("newReturn")?.addEventListener("click",async()=>{if(!eligible.length)return toast("No eligible paid sales");const saleKey=prompt("Enter invoice number:\n"+eligible.map(s=>s.invoice_no).join("\n"));if(!saleKey)return;const sale=eligible.find(s=>s.invoice_no.toLowerCase()===saleKey.toLowerCase());if(!sale)return toast("Invoice not found");const lines=saleItems.filter(x=>x.sale_id===sale.id);const items=[];for(const line of lines){const already=returnRows.filter(r=>r.sale_id===sale.id);const qty=Number(prompt("Return quantity for "+line.product_name+" (sold "+line.quantity+") — enter 0 to skip","0"));if(!Number.isInteger(qty)||qty<0||qty>line.quantity)return toast("Invalid return quantity");if(qty)items.push({sale_item_id:line.id,quantity:qty});}if(!items.length)return toast("No return quantity entered");const reason=prompt("Return reason:","")??"";const method=prompt("Refund method (cash / bank transfer):","cash")||"cash";const {error}=await cloud.rpc("yukk_create_sale_return",{p_branch_id:currentBranch,p_sale_id:sale.id,p_reason:reason,p_refund_method:method,p_items:items});if(error)return fail(error);toast("Return processed and stock restored");await refresh();setPage("returns");});
  }

  async function shiftsPage(root) {
    if(!currentBranch){root.innerHTML='<div class="notice">Select an active branch first.</div>';return;}
    const {data,error}=await cloud.from("cashier_shifts").select("id,cashier_id,opening_cash,closing_cash,expected_cash,variance,status,note,opened_at,closed_at,profiles(full_name)").eq("branch_id",currentBranch).order("opened_at",{ascending:false}).limit(300);
    if(error){root.innerHTML='<div class="notice">Cashier shift module migration is required or shift permission is disabled.</div>';return;}shiftRows=data||[];
    const mine=shiftRows.find(x=>x.cashier_id===profile.id&&x.status==="open");
    root.innerHTML=`<div class="toolbar">${hasPermission("shifts.manage") ? (mine?`<button class="btn primary" id="closeShift">Close Current Shift</button>`:`<button class="btn primary" id="openShift">Open Cashier Shift</button>`) : ""}<button class="btn outline" id="exportShifts">Export CSV</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Cashier</th><th>Opened</th><th>Closed</th><th>Opening</th><th>Expected</th><th>Closing</th><th>Variance</th><th>Status</th></tr></thead><tbody>${shiftRows.map(x=>`<tr><td>${esc(x.profiles?.full_name||x.cashier_id.slice(0,8))}</td><td>${new Date(x.opened_at).toLocaleString()}</td><td>${x.closed_at?new Date(x.closed_at).toLocaleString():"—"}</td><td>${money(x.opening_cash)}</td><td>${x.expected_cash==null?"—":money(x.expected_cash)}</td><td>${x.closing_cash==null?"—":money(x.closing_cash)}</td><td>${x.variance==null?"—":money(x.variance)}</td><td><span class="pill ${x.status==="open"?"low":""}">${esc(x.status)}</span></td></tr>`).join("")||'<tr><td colspan="8">No shifts yet</td></tr>'}</tbody></table></div>`;
    $("exportShifts").onclick=()=>exportCsv("cashier-shifts.csv",[["Cashier","Opened","Closed","Opening","Expected","Closing","Variance","Status"],...shiftRows.map(x=>[x.profiles?.full_name,x.opened_at,x.closed_at,x.opening_cash,x.expected_cash,x.closing_cash,x.variance,x.status])]);
    $("openShift")?.addEventListener("click",async()=>{const opening=Number(prompt("Opening cash (USD):","0"));if(!Number.isFinite(opening)||opening<0)return toast("Invalid opening cash");const note=prompt("Note (optional):","")??"";const {error}=await cloud.rpc("yukk_open_cashier_shift",{p_branch_id:currentBranch,p_opening_cash:opening,p_note:note});if(error)return fail(error);await shiftsPage(root);});
    $("closeShift")?.addEventListener("click",async()=>{const closing=Number(prompt("Counted closing cash (USD):","0"));if(!Number.isFinite(closing)||closing<0)return toast("Invalid closing cash");const {data,error}=await cloud.rpc("yukk_close_cashier_shift",{p_shift_id:mine.id,p_closing_cash:closing,p_note:null});if(error)return fail(error);toast("Shift closed. Expected: "+money(data.expected_cash)+" | Variance: "+money(data.variance));await shiftsPage(root);});
  }

  function branchesPage(root) {
    const canManageBranches = profile?.role === "admin";
    const visible = branches;
    if (isOwner()) {
      root.innerHTML = `<div class="notice">${lang === "km" ? "Owner មិនមានសិទ្ធិមើល ឬគ្រប់គ្រង Branch របស់ Admin ទេ។" : "Owner cannot view or manage Admin branches."}</div>`;
      return;
    }
    root.innerHTML = `
      <div class="section-row">
        <div><h2>${t("nav_branches")}</h2><p class="muted">${canManageBranches ? "Manage your business branches" : "Your assigned branches"}</p></div>
        ${canManageBranches ? `<button class="btn primary" id="addBranch">${svgIcon("plus")} Add Branch</button>` : ""}
      </div>
      <div class="branch-cards">
        ${visible.map(b => `
          <div class="branch-card">
            <span class="pill ${b.is_active ? "" : "out"}">${b.is_active ? "Active" : "Inactive"}</span>
            <h3>${esc(b.name)}</h3>
            <p>${esc(b.address || "Cambodia")} ${b.phone ? "· " + esc(b.phone) : ""}</p>
            <div class="row-actions branch-actions">
              ${b.is_active ? `<button class="btn ghost" data-open="${b.id}">${lang === "km" ? "បើកសាខានេះ" : "Switch to Branch"}</button>` : ""}
              ${canManageBranches ? `<button class="mini" data-branch-edit="${b.id}">Edit</button><button class="mini" data-branch-toggle="${b.id}" data-active="${b.is_active}">${b.is_active ? "Deactivate" : "Activate"}</button>` : ""}
            </div>
          </div>
        `).join("") || `<div class="empty">${t("no_data")}</div>`}
      </div>
    `;
    root.querySelectorAll("[data-open]").forEach(b => b.onclick = () => {
      $("branchSelect").value = b.dataset.open;
      currentBranch = b.dataset.open;
      refresh().then(() => setPage("dashboard")).catch(fail);
    });
    if (canManageBranches) {
      $("addBranch").onclick = async () => {
        const name = prompt("Branch name:"); if (!name?.trim()) return;
        const address = prompt("Address (optional):") || "";
        const phone = prompt("Phone (optional):") || "";
        const branchPayload = { name: name.trim(), address, phone, is_active: true, owner_admin_id: profile.id };
        const { error } = await cloud.from("branches").insert(branchPayload);
        if (error) return fail(error);
        await logActivity("branch_created", "branch", { name: name.trim() });
        await refresh(); toast("Branch created");
      };
      root.querySelectorAll("[data-branch-edit]").forEach(btn => btn.onclick = async () => {
        const branch = allBranches.find(x => x.id === btn.dataset.branchEdit); if (!branch) return;
        const name = prompt("Branch name:", branch.name); if (name === null || !name.trim()) return;
        const address = prompt("Address:", branch.address || ""); if (address === null) return;
        const phone = prompt("Phone:", branch.phone || ""); if (phone === null) return;
        const { error } = await cloud.from("branches").update({ name: name.trim(), address, phone }).eq("id", branch.id);
        if (error) return fail(error);
        await logActivity("branch_updated", "branch", { branch_id: branch.id, name: name.trim() });
        await refresh(); render(); toast("Branch updated");
      });
      root.querySelectorAll("[data-branch-toggle]").forEach(btn => btn.onclick = async () => {
        const active = btn.dataset.active !== "true";
        if (!confirm(active ? "Activate this branch?" : "Deactivate this branch?")) return;
        const { error } = await cloud.from("branches").update({ is_active: active }).eq("id", btn.dataset.branchToggle);
        if (error) return fail(error);
        await logActivity(active ? "branch_activated" : "branch_deactivated", "branch", { branch_id: btn.dataset.branchToggle });
        await refresh(); render(); toast(active ? "Branch activated" : "Branch deactivated");
      });
    }
  }

  // 9. STAFF & ROLE MANAGEMENT (Connected to Edge Function)
  function staffPage(root) {
    if (!isAdminOrOwner()) {
      root.innerHTML = `<div class="notice">Admin or Owner access required.</div>`;
      return;
    }
    root.innerHTML = `
      <div class="section-row">
        <div>
          <h2>${t("nav_staff")}</h2>
          <p class="muted">${lang === "km" ? "គ្រប់គ្រងគណនី Owner / Admin / Staff និងសិទ្ធិតាមសាខា" : "Manage Owner, Admin & Staff accounts and branch access"}</p>
        </div>
        <button class="btn primary" id="openAddStaff">${svgIcon("plus")} ${t("add_staff_title")}</button>
      </div>
      <div class="panel staff-fullwidth-panel">
        <div class="table-wrap staff-fullwidth-wrap">
          <table class="data-table staff-fullwidth-table">
            <thead><tr><th>FULL NAME</th><th>USERNAME</th><th>ROLE</th><th>ASSIGNED BRANCHES</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
            <tbody>
              ${staffList.map(u => {
                const assignedIds = staffBranchMap.filter(m => m.user_id === u.id).map(m => m.branch_id);
                const assignedNames = u.role === "owner"
                  ? (lang === "km" ? "គ្រប់សាខាទាំងអស់ (All Branches)" : "All Branches")
                  : (isOwner() ? (lang === "km" ? "លាក់ព័ត៌មាន Branch" : "Branch details hidden") : (assignedIds.map(id => branchName(id)).join(", ") || "—"));
                const permissionOptions = u.role === "admin" ? PERMISSIONS : STAFF_PERMISSIONS;
                return `
                  <tr>
                    <td><b>${esc(u.full_name || "User")}</b></td>
                    <td><code>${esc(u.username || "—")}</code></td>
                    <td><span class="pill role-${esc(u.role)}">${esc(u.role === "cashier" ? "STAFF" : u.role.toUpperCase())}</span></td>
                    <td>${esc(assignedNames)}</td>
                    <td><span class="pill ${u.is_active ? "" : "out"}">${u.is_active ? "Active" : "Inactive"}</span></td>
                    <td class="staff-actions-cell">
                      ${u.role === "owner" ? "—" : `<div class="staff-action-row" role="group" aria-label="Staff actions">
                        <button type="button" class="staff-action-btn" data-user-edit="${u.id}" aria-label="Edit staff" title="Edit">${'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5M4 20l4.2-.8L19 8.4a2.1 2.1 0 0 0-3-3L5.2 16.2 4 20Z"/></svg>'}</button>
                        <button type="button" class="staff-action-btn ${u.is_active ? "is-warning" : "is-success"}" data-user-toggle="${u.id}" data-active="${u.is_active}" aria-label="${u.is_active ? "Deactivate" : "Activate"} staff" title="${u.is_active ? "Deactivate" : "Activate"}">${u.is_active ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7V5Z"/></svg>'}</button>
                        <button type="button" class="staff-action-btn" data-user-reset="${u.id}" aria-label="Reset password" title="Reset password">${'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m11 12 8-8m-3 3 3 3m-6 0 3 3"/></svg>'}</button>
                        <button type="button" class="staff-action-btn is-danger" data-user-delete="${u.id}" aria-label="Delete staff" title="Delete">${'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/></svg>'}</button>
                        ${u.role === "owner" || !isAdminOrOwner() ? "" : `<div class="staff-permission-menu"><button type="button" class="staff-action-btn staff-permission-trigger" aria-label="Permissions" title="Permissions" aria-expanded="false">${svgIcon("shield")}</button><div class="staff-action-popover" style="display:none"><div class="staff-permission-title">Permissions</div><div class="permission-grid">${permissionOptions.map(([key,label]) => { const row=userPermissionRows.find(x=>x.user_id===u.id && x.permission_key===key); const defaultOn = u.role === "admin" ? key !== "finance.manage" : ["dashboard.view","pos.use","products.view","inventory.view"].includes(key); const on=row ? row.enabled : defaultOn; return `<label class="permission-toggle"><span>${esc(label)}</span><input type="checkbox" data-permission-user="${u.id}" data-permission-key="${key}" ${on?"checked":""}></label>`; }).join("")}</div></div></div>`}
                      </div>`}
                    </td>
                  </tr>
                `;
              }).join("") || `<tr><td colspan="5" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
    $("openAddStaff").onclick = openStaffModal;
    // Permissions popup: stable body portal, anchored directly below its trigger.
    document.querySelectorAll(".staff-action-popover[data-permission-portal]").forEach(menu => menu.remove());
    const closePermissionMenus = () => {
      document.querySelectorAll(".staff-permission-trigger[aria-expanded='true']").forEach(button => {
        button.setAttribute("aria-expanded", "false");
        if (button._permissionMenu) button._permissionMenu.style.setProperty("display", "none", "important");
      });
    };
    const positionPermissionMenu = (trigger, menu) => {
      if (!trigger.isConnected || !menu.isConnected) return;
      const rect = trigger.getBoundingClientRect();
      const gap = 5;
      const margin = 8;
      const width = Math.min(220, Math.max(180, window.innerWidth - margin * 2));
      // Center the popup directly under the Permissions SVG button.
      const centeredLeft = rect.left + (rect.width / 2) - (width / 2);
      const left = Math.max(margin, Math.min(centeredLeft, window.innerWidth - width - margin));
      const roomBelow = window.innerHeight - rect.bottom - gap - margin;
      const maxHeight = Math.min(460, Math.max(120, roomBelow));
      menu.style.setProperty("left", left + "px", "important");
      menu.style.setProperty("top", (rect.bottom + gap) + "px", "important");
      menu.style.setProperty("width", width + "px", "important");
      menu.style.setProperty("max-height", maxHeight + "px", "important");
    };
    root.querySelectorAll(".staff-permission-menu").forEach(container => {
      const trigger = container.querySelector(".staff-permission-trigger");
      const menu = container.querySelector(".staff-action-popover");
      if (!trigger || !menu) return;
      trigger._permissionMenu = menu;
      menu.style.setProperty("display", "none", "important");
      trigger.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        const wasOpen = trigger.getAttribute("aria-expanded") === "true";
        closePermissionMenus();
        if (wasOpen) return;
        if (menu.parentNode !== document.body) document.body.appendChild(menu);
        menu.dataset.permissionPortal = "true";
        menu.style.setProperty("position", "fixed", "important");
        menu.style.setProperty("inset", "auto", "important");
        menu.style.setProperty("right", "auto", "important");
        menu.style.setProperty("bottom", "auto", "important");
        menu.style.setProperty("z-index", "2147483647", "important");
        menu.style.setProperty("display", "flex", "important");
        menu.style.setProperty("visibility", "visible", "important");
        menu.style.setProperty("opacity", "1", "important");
        menu.style.setProperty("box-sizing", "border-box", "important");
        positionPermissionMenu(trigger, menu);
        trigger.setAttribute("aria-expanded", "true");
      };
      menu.onclick = event => event.stopPropagation();
    });
    if (!document._yukkPermissionOutsideBound) {
      document._yukkPermissionOutsideBound = true;
      document.addEventListener("click", event => {
        const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
        if (target?.closest?.(".staff-action-popover[data-permission-portal]")) return;
        if (target?.closest?.(".staff-permission-trigger")) return;
        closePermissionMenus();
      });
    }
    if (!window._yukkPermissionPositionBound) {
      window._yukkPermissionPositionBound = true;
      const repositionOpenPermissionMenus = () => {
        document.querySelectorAll(".staff-permission-trigger[aria-expanded='true']").forEach(button => {
          if (button._permissionMenu) positionPermissionMenu(button, button._permissionMenu);
        });
      };
      window.addEventListener("resize", repositionOpenPermissionMenus);
      window.addEventListener("scroll", repositionOpenPermissionMenus, true);
    }
    document.querySelectorAll("[data-permission-user]").forEach(input => input.onchange = async () => { input.disabled=true; try { const {error}=await cloud.rpc(isOwner() ? "owner_set_user_permission" : "admin_set_staff_permission",{p_user_id:input.dataset.permissionUser,p_permission_key:input.dataset.permissionKey,p_enabled:input.checked}); if(error) throw error; const row=userPermissionRows.find(x=>x.user_id===input.dataset.permissionUser && x.permission_key===input.dataset.permissionKey); if(row) row.enabled=input.checked; else userPermissionRows.push({user_id:input.dataset.permissionUser,permission_key:input.dataset.permissionKey,enabled:input.checked}); toast("Permission updated"); } catch(error) { input.checked=!input.checked; fail(error); } finally { input.disabled=false; } });
    root.querySelectorAll("[data-user-edit]").forEach(btn => btn.onclick = async () => {
      const user = staffList.find(x => x.id === btn.dataset.userEdit);
      if (!user) return;
      const fullName = prompt("Full name:", user.full_name || ""); if (fullName === null) return;
      const username = prompt("Username:", user.username || ""); if (username === null) return;
      if (isOwner()) { try { await manageUser({ action: "update", user_id: user.id, full_name: fullName, username }); } catch (error) { fail(error); } return; }
      const currentIds = staffBranchMap.filter(x => x.user_id === user.id).map(x => x.branch_id);
      const currentNames = currentIds.map(id => branches.find(b => b.id === id)?.name).filter(Boolean).join(", ");
      const branchText = prompt("Assigned branch names, separated by commas:", currentNames);
      if (branchText === null) return;
      const wantedNames = branchText.split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
      const branchIds = branches.filter(b => wantedNames.includes(b.name.toLowerCase())).map(b => b.id);
      if (!branchIds.length) return toast("Select at least one valid branch name");
      try { await manageUser({ action: "update", user_id: user.id, full_name: fullName, username, branch_ids: branchIds }); }
      catch (error) { fail(error); }
    });
    root.querySelectorAll("[data-user-toggle]").forEach(btn => btn.onclick = async () => {
      const next = btn.dataset.active !== "true";
      if (!confirm(next ? "Activate this account?" : "Deactivate this account?")) return;
      await manageUser({ action: "set_active", user_id: btn.dataset.userToggle, is_active: next });
    });
    root.querySelectorAll("[data-user-delete]").forEach(btn => btn.onclick = async () => {
      if (!confirm("Delete this user permanently? This cannot be undone.")) return;
      btn.disabled = true;
      try {
        await manageUser({ action: "delete", user_id: btn.dataset.userDelete });
      } catch (err) {
        console.error("User deletion failed:", err);
        toast(err.message || "Could not delete user");
      } finally {
        btn.disabled = false;
      }
    });
    root.querySelectorAll("[data-user-reset]").forEach(btn => btn.onclick = async () => {
      const pw = prompt("Enter new password (minimum 8 characters):");
      if (pw === null) return;
      if (pw.length < 8) return toast("Password must be at least 8 characters");
      await manageUser({ action: "reset_password", user_id: btn.dataset.userReset, password: pw });
    });
  }

  // Always attach the signed-in user's current access token to protected Edge Function calls.
  async function invokeAuthenticatedFunction(functionName, payload) {
    if (!cloud?.auth || !cloud?.functions) throw new Error("Supabase client is not ready. Please reload and sign in again.");

    let { data: sessionData, error: sessionError } = await cloud.auth.getSession();
    if (sessionError) throw new Error("Could not read login session: " + sessionError.message);

    let session = sessionData?.session;
    const expiresSoon = session?.expires_at && session.expires_at <= Math.floor(Date.now() / 1000) + 60;
    if (!session?.access_token || expiresSoon) {
      const refreshed = await cloud.auth.refreshSession();
      if (refreshed.error || !refreshed.data?.session?.access_token) {
        throw new Error("Login session expired. Please sign out and sign in again.");
      }
      session = refreshed.data.session;
    }

    return await cloud.functions.invoke(functionName, {
      body: payload,
      headers: { Authorization: "Bearer " + session.access_token }
    });
  }

  async function edgeFunctionErrorMessage(error) {
    if (!error) return "Edge Function failed";
    const context = error.context;
    if (context && typeof context.clone === "function") {
      try {
        const response = context.clone();
        const body = await response.json();
        return body?.error || body?.message || error.message || "Edge Function failed";
      } catch (_) {
        try {
          const response = context.clone();
          const bodyText = await response.text();
          if (bodyText) return bodyText.slice(0, 500);
        } catch (_) {}
      }
    }
    return error.message || "Edge Function failed";
  }

  async function manageUser(payload) {
    const { data, error } = await invokeAuthenticatedFunction("manage-user", payload);
    if (error || data?.error) throw new Error(data?.error || await edgeFunctionErrorMessage(error));
    await logActivity(`user_${payload.action}`, "user", { target_user_id: payload.user_id });
    await loadStaffData(); render();
    toast(data?.message || "User updated");
  }

  function openStaffModal() {
    $("staffForm").reset();
    $("staffFormMsg").textContent = "";
    // Only Owner can create Admin accounts; Admin can create Staff accounts
    $("sRole").innerHTML = isOwner()
      ? `<option value="admin">Admin (Separate Business & Main Branch)</option>`
      : `<option value="staff">Staff (POS & Sales)</option>`;

    const branchOptions = branches.map(b => `
      <label class="check-item">
        <input type="checkbox" name="staffBranches" value="${b.id}" ${b.id === currentBranch ? "checked" : ""}>
        <span>${esc(b.name)}</span>
      </label>
    `).join("");
    $("sBranchCheckboxes").innerHTML = branchOptions;
    const branchAssignment = $("sBranchCheckboxes").parentElement;
    const updateBranchAssignment = () => {
      const adminAutoBranch = isOwner() && $("sRole").value === "admin";
      branchAssignment.classList.toggle("hidden", adminAutoBranch);
      $("sBranchCheckboxes").innerHTML = adminAutoBranch
        ? '<p class="muted">A separate Main Branch will be created automatically for this Admin.</p>'
        : branchOptions;
    };
    $("sRole").onchange = updateBranchAssignment;
    updateBranchAssignment();
    $("staffDialog").showModal();
  }

  async function createStaffAccount(e) {
    e.preventDefault();
    const btn = $("saveStaffBtn");
    const msg = $("staffFormMsg");
    msg.textContent = "";
    const selectedBranches = Array.from(document.querySelectorAll('input[name="staffBranches"]:checked')).map(cb => cb.value);
    const creatingAdmin = isOwner() && $("sRole").value === "admin";
    if (!creatingAdmin && !selectedBranches.length) {
      msg.textContent = lang === "km" ? "សូមជ្រើសរើសយ៉ាងហោចណាស់ ១ សាខា!" : "Please select at least one branch.";
      return;
    }

    btn.disabled = true;
    btn.textContent = lang === "km" ? "កំពុងបង្កើត..." : "Creating...";

    try {
      const payload = {
        username: $("sUsername").value.trim().toLowerCase(),
        password: $("sPassword").value,
        full_name: $("sFullName").value.trim(),
        role: $("sRole").value,
        branch_ids: creatingAdmin ? [] : selectedBranches
      };

      // Invoke deployed Supabase Edge Function (create-user)
      const fnName = cfg.createUserEdgeFunction || "create-user";
      const { data, error } = await invokeAuthenticatedFunction(fnName, payload);

      if (error) throw new Error(await edgeFunctionErrorMessage(error));
      if (data?.error) throw new Error(data.error);

      $("staffDialog").close();
      await logActivity("user_created", "user", { username: payload.username, role: payload.role, branch_ids: data?.user?.branch_ids || selectedBranches });
      await loadStaffData();
      render();
      toast(lang === "km" ? "បង្កើតគណនីបុគ្គលិកជោគជ័យ!" : "User account created!");
    } catch (err) {
      console.error(err);
      msg.textContent = err.message || "Failed to create account";
    } finally {
      btn.disabled = false;
      btn.textContent = t("create_account_btn");
    }
  }

  // Each Admin owns an isolated USD/KHR rate. Staff inherit their Admin's rate.
  async function getExchangeRateAdminId() {
    if (profile?.role === "admin") return profile.id;
    if (profile?.role !== "cashier") return null;
    const { data: memberships, error: membershipError } = await cloud
      .from("user_branches").select("branch_id").eq("user_id", profile.id);
    if (membershipError) throw membershipError;
    const branchIds = [...new Set((memberships || []).map(row => row.branch_id).filter(Boolean))];
    if (!branchIds.length) return null;
    const { data: ownedBranches, error: branchError } = await cloud
      .from("branches").select("owner_admin_id").in("id", branchIds);
    if (branchError) throw branchError;
    const adminIds = [...new Set((ownedBranches || []).map(row => row.owner_admin_id).filter(Boolean))];
    if (adminIds.length !== 1) throw new Error("Staff branches must belong to one Admin business to load its exchange rate.");
    return adminIds[0];
  }

  async function loadExchangeRate() {
    exchangeRate = 4100;
    if (!profile || profile.role === "owner") return;
    const adminId = await getExchangeRateAdminId();
    if (!adminId) return;
    const { data, error } = await cloud.from("admin_exchange_rates")
      .select("usd_khr_rate").eq("admin_id", adminId).maybeSingle();
    if (error) throw error;
    const rate = Number(data?.usd_khr_rate);
    if (Number.isFinite(rate) && rate >= 1 && rate <= 1000000) exchangeRate = rate;
  }

  async function saveExchangeRate() {
    if (profile?.role !== "admin") return toast(lang === "km" ? "មានតែ Admin អាចកែអត្រាប្តូរប្រាក់របស់ខ្លួនបាន" : "Only the Admin can change this business exchange rate");
    const input = $("exchangeRateInput");
    const rate = Number(input?.value);
    if (!Number.isFinite(rate) || rate < 1 || rate > 1000000) return toast(lang === "km" ? "សូមបញ្ចូលអត្រាប្តូរប្រាក់ឱ្យបានត្រឹមត្រូវ" : "Enter a valid exchange rate");
    const button = $("saveExchangeRate");
    if (button) button.disabled = true;
    try {
      const { error } = await cloud.from("admin_exchange_rates").upsert({
        admin_id: profile.id, usd_khr_rate: rate, updated_by: profile.id,
        updated_at: new Date().toISOString()
      }, { onConflict: "admin_id" });
      if (error) throw error;
      exchangeRate = rate;
      render();
      toast(t("exchange_rate_saved"));
    } catch (error) {
      console.error(error);
      toast(error.message || "Failed to save exchange rate");
    } finally {
      const current = $("saveExchangeRate");
      if (current) current.disabled = false;
    }
  }

  // 10. SETTINGS PAGE
  function settingsPage(root) {
    const canEditExchangeRate = profile?.role === "admin";
    const canViewExchangeRate = profile?.role === "admin" || profile?.role === "cashier";
    root.innerHTML = `
      <div class="panel exchange-rate-panel">
        <div class="section-row"><div><h2>${t("exchange_rate_title")}</h2><p class="muted">${t("exchange_rate_desc")}</p></div></div>
        ${canViewExchangeRate ? `
          <div class="exchange-rate-form">
            <label class="field-label" for="exchangeRateInput">${t("exchange_rate_label")}</label>
            <div class="exchange-rate-input-row">
              <input id="exchangeRateInput" type="number" min="1" max="1000000" step="1" value="${exchangeRate}" ${canEditExchangeRate ? "" : "disabled"} />
              ${canEditExchangeRate ? `<button type="button" class="btn primary" id="saveExchangeRate">${t("save_exchange_rate")}</button>` : ""}
            </div>
            <p class="muted exchange-rate-example">${canEditExchangeRate ? t("exchange_rate_example") : t("exchange_rate_readonly")}</p>
            <p class="exchange-rate-preview"><b>${money(1)}</b></p>
          </div>
        ` : `<p class="muted">${t("exchange_rate_owner_notice")}</p>`}
      </div>
      <div class="panel appearance-panel">
        <div class="section-row"><div><h2>${t("appearance")}</h2><p class="muted">${t("appearance_desc")}</p></div></div>
        <div class="theme-switcher" role="group" aria-label="Choose appearance">
          <button type="button" class="theme-option" data-theme-value="light"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg><span>${t("theme_light")}</span></button>
          <button type="button" class="theme-option" data-theme-value="dark"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.9 13A8.5 8.5 0 0 1 11 3.1 8.5 8.5 0 1 0 20.9 13Z"/></svg><span>${t("theme_dark")}</span></button>
          <button type="button" class="theme-option" data-theme-value="system"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></svg><span>${t("theme_system")}</span></button>
        </div>
      </div>
      <div class="panel">
        <h2>YUKK POS V5.6.0 — Cloud Status</h2>
        <p><span class="live-dot">● Connected to Supabase Cloud</span></p>
        <p class="muted">Account: <b>${esc(profile?.full_name || "User")}</b> (${esc(profile?.role?.toUpperCase() || "")})</p>
        <p class="muted">Supabase Endpoint: <code>${esc(cfg.supabaseUrl)}</code></p>
        <div class="notice">
          Security Active: Role-Based Access Control (Owner / Admin / Staff), Branch Isolation (RLS), Protected RPCs, and Edge Function User Provisioning.
        </div>
      </div>
      <div class="panel" style="margin-top:18px">
        <div class="section-row"><h2>Activity Log</h2><button class="btn outline" id="refreshActivity">Refresh</button></div>
        <div id="activityLogs" class="muted">Loading activity log…</div>
      </div>
    `;
    const loadLogs = async () => {
      const box = $("activityLogs"); if (!box) return;
      const { data, error } = await cloud.rpc("yukk_get_activity_logs", { p_limit: 100 });
      if (error) { box.textContent = "Activity log RPC is not deployed or permission is unavailable."; return; }
      box.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead><tbody>${(data || []).map(x => `<tr><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.full_name || x.username || x.user_id)}</td><td>${esc(x.action)}</td><td>${esc(x.entity || "")}</td><td><code>${esc(JSON.stringify(x.metadata || {}))}</code></td></tr>`).join("") || `<tr><td colspan="5">No activity yet</td></tr>`}</tbody></table></div>`;
    };
    root.querySelectorAll("[data-theme-value]").forEach(button => { button.addEventListener("click", () => setThemePreference(button.dataset.themeValue)); });
    applyTheme();
    $("refreshActivity").onclick = loadLogs;
    $("saveExchangeRate")?.addEventListener("click", saveExchangeRate);
    loadLogs();
  }

  // App Lifecycle & Auth
  async function refresh() {
    await loadExchangeRate();
    // Load the signed-in user's overrides BEFORE loading data or deciding access.
    if (profile) {
      const { data, error } = await cloud.from("user_permissions")
        .select("permission_key,enabled").eq("user_id", profile.id);
      if (error) throw error;
      myPermissionRows = data || [];
    }
    await loadCore();
    if (hasPermission("sales.view") || hasPermission("reports.view")) await loadSaleItems();
    else saleItems = [];
    if (isAdminOrOwner()) {
      await loadStaffData();
    } else {
      staffList = [];
      staffBranchMap = [];
      userPermissionRows = [];
    }
    render();
  }

  async function showApp(user) {
    const { data: prof, error } = await cloud.from("profiles").select("id,full_name,role,is_active").eq("id", user.id).single();
    if (error) throw error;
    if (!prof.is_active) throw new Error("Account is inactive. Contact Owner.");
    profile = prof;

    $("userName").textContent = prof.full_name || user.email;
    $("userRoleBadge").textContent = prof.role;
    $("userAvatar").textContent = (prof.full_name || "Y").charAt(0).toUpperCase();

    await refresh();

    const pagePermission = { dashboard:"dashboard.view", pos:"pos.use", products:"products.view", inventory:"inventory.view", sales:"sales.view", reports:"reports.view", branches:"branches.manage", staff:"staff.manage", settings:"settings.manage", customers:"customers.view", suppliers:"suppliers.view", purchases:"purchases.view", returns:"returns.view", shifts:"shifts.view" };
    document.querySelectorAll(".nav-link").forEach(el => {
      const key = pagePermission[el.dataset.page];
      const ownerBlockedPage = isOwner() && !OWNER_PAGES.has(el.dataset.page);
      el.classList.toggle("hidden", ownerBlockedPage || (!!key && !hasPermission(key)));
    });
    $("branchSelect")?.closest(".branch-box")?.classList.toggle("hidden", isOwner());
    const availablePages = isOwner()
      ? ["dashboard","staff","settings"]
      : ["dashboard","pos","products","inventory","sales","reports","branches","staff","settings","customers","suppliers","purchases","returns","shifts"];
    page = availablePages.find(name => hasPermission(pagePermission[name])) || "no-access";
    document.querySelectorAll(".nav-link").forEach(el => el.classList.toggle("active", el.dataset.page === page));
    updatePageHeader();
    render();
    $("loginScreen").classList.add("hidden");
    $("appShell").classList.remove("hidden");
    applyLanguage(lang);
  }

  async function signIn(e) {
    e.preventDefault();
    const identity = $("email").value.trim();
    const password = $("password").value;
    const message = $("loginMessage");
    message.textContent = lang === "km" ? "កំពុងចូលប្រើ..." : "Signing in...";
    let authenticated = false;
    try {
      let user = null;
      if (identity.includes("@")) {
        // Owner account: normal Supabase email/password authentication.
        const { data, error } = await cloud.auth.signInWithPassword({
          email: identity,
          password
        });
        if (error) throw error;
        user = data.user;
      } else {
        // Admin/Staff account: resolve username on the server, never in the browser.
        const fnName = cfg.usernameLoginEdgeFunction || "username-login";
        const { data, error } = await cloud.functions.invoke(fnName, {
          body: { username: identity.toLowerCase(), password }
        });
        if (error) throw new Error(data?.error || error.message || "Username login failed");
        if (data?.error) throw new Error(data.error);
        if (!data?.session?.access_token || !data?.session?.refresh_token) {
          throw new Error("Login service did not return a valid session");
        }
        const { data: sessionData, error: sessionError } = await cloud.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token
        });
        if (sessionError) throw sessionError;
        user = sessionData.user;
      }
      if (!user) throw new Error("Could not load authenticated user");
      authenticated = true;
      try {
        await showApp(user);
      } catch (appError) {
        console.error("YUKK POS dashboard initialization failed:", appError);
        message.textContent = (lang === "km"
          ? "បានចូលគណនីហើយ ប៉ុន្តែ Dashboard មិនអាចផ្ទុកបាន៖ "
          : "Signed in, but the dashboard could not load: ") + (appError?.message || "Unknown error");
        return;
      }
      await logActivity("login", "auth", { role: profile?.role || null });
    } catch (err) {
      message.textContent = err.message || (lang === "km" ? "ចូលប្រើមិនបានជោគជ័យ" : "Sign in failed");
      if (!authenticated) await cloud.auth.signOut();
    }
  }

  async function logout() {
    await logActivity("logout", "auth", { role: profile?.role || null });
    await cloud.auth.signOut();
    profile = null;
    cart = [];
    $("appShell").classList.add("hidden");
    $("loginScreen").classList.remove("hidden");
  }

  async function boot() {
    if (!cloud) {
      $("loginMessage").textContent = "Supabase configuration is missing.";
      return;
    }
    $("todayLabel").textContent = new Date().toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    applyLanguage(lang);
    applyTheme();
    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      navigator.serviceWorker.register("./sw.js").catch(err => console.warn("PWA service worker registration failed", err));
    }
    const updateConnectionStatus = () => {
      const status = $("connectionStatus");
      if (status) status.textContent = navigator.onLine ? (lang === "km" ? "● ភ្ជាប់ Cloud" : "● Online") : (lang === "km" ? "● គ្មាន Internet" : "● Offline");
    };
    updateConnectionStatus();
    window.addEventListener("offline", () => { updateConnectionStatus(); toast(lang === "km" ? "គ្មានការតភ្ជាប់ Internet" : "You are offline"); });
    window.addEventListener("online", () => { updateConnectionStatus(); toast(lang === "km" ? "បានភ្ជាប់ Internet វិញ" : "Connection restored"); });

    // Language switchers
    document.querySelectorAll(".lang-btn, .lang-chip").forEach(btn => {
      btn.addEventListener("click", () => applyLanguage(btn.dataset.lang));
    });
    document.querySelectorAll("[data-currency]").forEach(button => {
      button.addEventListener("click", () => setDisplayCurrency(button.dataset.currency));
    });
    applyCurrency();

    $("loginForm").addEventListener("submit", e => signIn(e).catch(fail));
    $("logoutBtn").onclick = () => logout().catch(fail);
    $("mainNav").onclick = e => {
      const b = e.target.closest("[data-page]");
      if (b) setPage(b.dataset.page);
    };
    $("branchSelect").onchange = () => {
      currentBranch = $("branchSelect").value;
      cart = [];
      discountAmount = 0;
      render();
    };
    $("menuBtn").onclick = () => $("sidebar").classList.toggle("open");

    // Product Modal
    $("productForm").addEventListener("submit", e => saveProduct(e).catch(fail));
    $("closeProduct").onclick = $("cancelProduct").onclick = () => $("productDialog").close();
    $("scanForProductBtn").onclick = () => startBarcodeScanner("product");

    // Scanner Modal
    $("closeScanner").onclick = stopBarcodeScanner;

    // Staff Modal
    $("staffForm").addEventListener("submit", e => createStaffAccount(e).catch(fail));
    $("closeStaff").onclick = $("cancelStaff").onclick = () => $("staffDialog").close();

    // ABA PayWay QR Modal
    $("closeAbaPayment").onclick = () => $("abaPaymentDialog").close();
    $("abaPaymentDialog").addEventListener("cancel", () => {
      // Closing the dialog does not cancel the provider transaction; status polling continues.
    });

    // Receipt Modal
    $("closeReceipt").onclick = $("closeReceiptBtn").onclick = () => $("receiptDialog").close();
    $("printReceiptBtn").onclick = () => window.print();

    const { data: { session } } = await cloud.auth.getSession();
    if (session) {
      try {
        await showApp(session.user);
      } catch (e) {
        console.error("YUKK POS session restore failed:", e);
        $("loginMessage").textContent = (lang === "km"
          ? "បានរកឃើញ Session ប៉ុន្តែ Dashboard មិនអាចផ្ទុកបាន៖ "
          : "Session found, but the dashboard could not load: ") + (e?.message || "Unknown error");
      }
    }
  }

  boot().catch(fail);
})();
