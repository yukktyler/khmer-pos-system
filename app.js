(() => {
  "use strict";

  const cloud = window.YUKK_POS_CLOUD?.client;
  const cfg = window.YUKK_POS_CLOUD_CONFIG || {};
  const $ = id => document.getElementById(id);
  // Safe auth diagnostics: never record usernames, passwords, JWTs, or session tokens.
  const authDiagnostic = (event, details = {}) => {
    const context = window.YUKK_POS_AUTH_CONTEXT || {};
    const record = {
      event,
      at: new Date().toISOString(),
      appMode: context.mode || "unknown",
      standalone: Boolean(context.isStandalonePwa),
      dedicatedStorageKey: Boolean(context.hasDedicatedStorageKey),
      ...details
    };
    console.info("[YUKK POS AUTH]", record);
    try { sessionStorage.setItem("yukk_pos_auth_diagnostic", JSON.stringify(record)); } catch (_) {}
  };
  authDiagnostic("app-boot");
  let exchangeRate = 4100;
  let displayCurrency = localStorage.getItem("yukk_pos_currency") === "KHR" ? "KHR" : "USD";
  let posCurrentView = "products";
  const currencySymbol = () => displayCurrency === "KHR" ? "៛" : "$";
  const displayAmount = n => displayCurrency === "KHR" ? String(Math.round(Number(n || 0))) : Number(n || 0).toFixed(2);
  const fromDisplayAmount = n => Number(n || 0);
  const priceOf = p => Number(displayCurrency === "KHR" ? (p?.selling_price_khr ?? 0) : (p?.selling_price_usd ?? p?.selling_price ?? 0));
  const costOf = p => Number(displayCurrency === "KHR" ? (p?.cost_price_khr ?? 0) : (p?.cost_price_usd ?? p?.cost_price ?? 0));
  const formatMoney = (n, currency = displayCurrency) => currency === "KHR" ? "៛" + Math.round(Number(n || 0)).toLocaleString("en-US") : "$" + Number(n || 0).toFixed(2);
  const money = n => formatMoney(n);
  const dualPrice = (usd, khr) => '<span class="dual-price"><b>៛' + Math.round(Number(khr || 0)).toLocaleString("en-US") + '</b><small>$' + Number(usd || 0).toFixed(2) + '</small></span>';
  const currencyLabel = key => t(key).replace(/\(\$\)/g, "(" + currencySymbol() + ")");
  const localDateKey = value => {
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-CA");
  };
  const today = () => localDateKey(new Date());

  // Normalize rendered Khmer Unicode to NFC without changing stored Supabase data or editable fields.
  const normalizeKhmerTextNode = node => {
    if (!(node instanceof Text) || !node.parentElement) return;
    if (node.parentElement.closest('script,style,code,pre,kbd,samp,textarea,[contenteditable="true"]')) return;
    const value = node.nodeValue || "";
    if (!/[\u1780-\u17FF]/.test(value)) return;
    const normalized = value.normalize("NFC");
    if (normalized !== value) node.nodeValue = normalized;
  };
  const normalizeKhmerTextTree = root => {
    if (root.nodeType === Node.TEXT_NODE) {
      normalizeKhmerTextNode(root);
      return;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) normalizeKhmerTextNode(walker.currentNode);
  };
  normalizeKhmerTextTree(document.body);
  const khmerUnicodeObserver = new MutationObserver(records => {
    records.forEach(record => {
      if (record.type === "characterData") normalizeKhmerTextNode(record.target);
      record.addedNodes?.forEach(normalizeKhmerTextTree);
    });
  });
  khmerUnicodeObserver.observe(document.body, { subtree: true, childList: true, characterData: true });

  // App State
  const savedLanguage = localStorage.getItem("yukk_pos_lang");
  let lang = ["km", "en", "zh"].includes(savedLanguage) ? savedLanguage : "km";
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
  let financeCategories = [];
  let financeCategoryTableReady = false;
  let customerRows = [], supplierRows = [], purchaseRows = [], returnRows = [], shiftRows = [];
  let staffList = [];
  let staffBranchMap = [];
  let userPermissionRows = [];
  let myPermissionRows = [];
  let myPermissionsLoaded = false;
  const PERMISSIONS = [["dashboard.view","Dashboard"],["pos.use","POS / Checkout"],["products.view","View Products"],["products.manage","Add / Edit Products"],["inventory.view","View Inventory"],["inventory.adjust","Adjust Stock"],["inventory.transfer","Stock Transfer"],["sales.view","Sales History"],["reports.view","Reports"],["branches.manage","Manage Branches"],["staff.manage","Manage Staff"],["settings.manage","Settings"],["finance.view","View Finance"],["finance.manage","Record Income / Expenses"],["customers.view","View Customers"],["customers.manage","Manage Customers"],["suppliers.view","View Suppliers"],["suppliers.manage","Manage Suppliers"],["purchases.view","View Purchases"],["purchases.manage","Receive Purchases"],["returns.view","View Returns"],["returns.manage","Process Returns"],["shifts.view","View Cashier Shifts"],["shifts.manage","Manage Cashier Shifts"]];
  const STAFF_PERMISSIONS = [["dashboard.view","Dashboard"],["pos.use","POS / Checkout"],["products.view","View Products"],["inventory.view","View Inventory"],["inventory.adjust","Adjust Stock"],["sales.view","Sales History"],["reports.view","Reports"],["customers.view","View Customers"],["customers.manage","Manage Customers"],["shifts.view","View Cashier Shifts"],["shifts.manage","Manage Cashier Shifts"]];
  const OWNER_PAGES = new Set(["dashboard","staff","settings"]);
  function hasPermission(key) {
    if (isOwner()) return true;
    if (!myPermissionsLoaded) return false;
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
  let checkoutAttempt = null;
  let discountAmount = 0;
  let discountPercent = 0;
  let posSettings = { discount_enabled: true, customer_enabled: true, discount_presets: [] };
  let page = "dashboard";
  let html5QrScanner = null;
  let scanTargetMode = "pos"; // "pos", "product", or "inventory"
  let inventoryBarcodeCallback = null;
  let productBarcodeLookupSequence = 0;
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

  // Per-device Khmer font preference. Mondulkiri is the default; System uses the device Khmer font stack.
  let khmerFontPreference = ["mondulkiri", "system"].includes(localStorage.getItem("yukk_pos_khmer_font"))
    ? localStorage.getItem("yukk_pos_khmer_font") : "mondulkiri";
  function applyKhmerFontPreference() {
    document.documentElement.dataset.khmerFont = khmerFontPreference;
    document.querySelectorAll("[data-khmer-font-value]").forEach(button => {
      const selected = button.dataset.khmerFontValue === khmerFontPreference;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", selected ? "true" : "false");
    });
  }
  function setKhmerFontPreference(value) {
    if (!["mondulkiri", "system"].includes(value)) return;
    khmerFontPreference = value;
    localStorage.setItem("yukk_pos_khmer_font", value);
    applyKhmerFontPreference();
  }
  applyKhmerFontPreference();

  // Centralized Language Dictionary (Khmer / English / Simplified Chinese)
  const I18N = {
    km: {
      appearance: "រូបរាង", appearance_desc: "ជ្រើសរើសរូបរាងដែលអ្នកចូលចិត្ត", exchange_rate_title: "អត្រាប្តូរប្រាក់", exchange_rate_desc: "កំណត់តម្លៃរៀលសម្រាប់ 1 ដុល្លារ", exchange_rate_label: "1 USD ស្មើនឹង (KHR)", save_exchange_rate: "រក្សាទុកអត្រាប្តូរប្រាក់", exchange_rate_saved: "បានរក្សាទុកអត្រាប្តូរប្រាក់", exchange_rate_example: "ឧទាហរណ៍៖ កំណត់អត្រារៀលសម្រាប់ 1 USD", exchange_rate_owner_notice: "អ្នកគ្រប់គ្រងម្នាក់ៗកំណត់អត្រាប្តូរប្រាក់ដោយឡែកពីគ្នា", exchange_rate_readonly: "អត្រាប្តូរប្រាក់ដែលកំណត់ដោយអ្នកគ្រប់គ្រងគណនីនេះ", theme_light: "ភ្លឺ", theme_dark: "ងងឹត", theme_system: "តាមប្រព័ន្ធ", font_style_title: "រចនាប័ទ្មអក្សរខ្មែរ", font_style_desc: "ជ្រើសរើស Font ដែលអ្នកចូលចិត្តសម្រាប់ការបង្ហាញភាសាខ្មែរ។", font_style_mondulkiri: "Mondulkiri", font_style_mondulkiri_desc: "អក្សរខ្មែរច្បាស់ និងមានទម្រង់ស្អាត", font_style_system: "System Default", font_style_system_desc: "ប្រើ Font ខ្មែរលំនាំដើមរបស់ឧបករណ៍",
      login_title: "ចូលប្រើប្រព័ន្ធ",
      login_sub: "ចូលប្រើដោយប្រើគណនី YUKK POS Cloud របស់អ្នក",
      email_label: "អ៊ីមែលម្ចាស់ប្រព័ន្ធ / ឈ្មោះអ្នកប្រើប្រាស់បុគ្គលិក",
      username_label: "ឈ្មោះអ្នកប្រើប្រាស់",
      password_label: "ពាក្យសម្ងាត់",
      sign_in_btn: "ចូលប្រើប្រព័ន្ធ",
      login_note: "ម្ចាស់ប្រព័ន្ធចូលដោយអ៊ីមែល។ អ្នកគ្រប់គ្រង និងបុគ្គលិកចូលដោយឈ្មោះអ្នកប្រើប្រាស់។",
      current_branch: "សាខាបច្ចុប្បន្ន",
      nav_dashboard: "ផ្ទាំងគ្រប់គ្រង",
      nav_pos: "លក់ទំនិញ (POS)",
      nav_products: "មុខទំនិញ",
      nav_inventory: "គ្រប់គ្រងស្តុក",
      nav_sales: "ប្រវត្តិលក់",
      nav_reports: "របាយការណ៍",
      nav_branches: "សាខាហាង",
      nav_staff: "បុគ្គលិក និងសិទ្ធិ", nav_admin_management: "គ្រប់គ្រង Admin",
      nav_settings: "ការកំណត់", nav_explore: "ស្វែងរក",
      cloud_online: "ភ្ជាប់ Cloud", cloud_offline: "គ្មាន Internet", cloud_unavailable: "Cloud មិនអាចភ្ជាប់បាន", cloud_checking: "កំពុងពិនិត្យ Cloud...",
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
      staff_role: "តួនាទី",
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
      appearance: "Appearance", appearance_desc: "Choose your preferred appearance", exchange_rate_title: "Exchange Rate", exchange_rate_desc: "Set how many Khmer riel equal one US dollar", exchange_rate_label: "1 USD equals (KHR)", save_exchange_rate: "Save Exchange Rate", exchange_rate_saved: "Exchange rate saved", exchange_rate_example: "Example: Set the KHR rate for 1 USD", exchange_rate_owner_notice: "Each Admin manages a separate exchange rate.", exchange_rate_readonly: "Exchange rate set by your managing Admin.", theme_light: "Light", theme_dark: "Dark", theme_system: "System", font_style_title: "Khmer Font Style", font_style_desc: "Choose your preferred font for Khmer text.", font_style_mondulkiri: "Mondulkiri", font_style_mondulkiri_desc: "Clear Khmer lettering with a refined style", font_style_system: "System Default", font_style_system_desc: "Use your device's default Khmer font",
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
      nav_staff: "Staff & Roles", nav_admin_management: "Admin Management",
      nav_settings: "Settings", nav_explore: "Explore",
      cloud_online: "Online", cloud_offline: "Offline", cloud_unavailable: "Cloud Unavailable", cloud_checking: "Checking Cloud…",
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
    },
    zh: {
      appearance: "外观", appearance_desc: "选择您偏好的外观", exchange_rate_title: "汇率", exchange_rate_desc: "设置 1 美元兑换多少柬埔寨瑞尔", exchange_rate_label: "1 美元等于（KHR）", save_exchange_rate: "保存汇率", exchange_rate_saved: "汇率已保存", exchange_rate_example: "例如：设置 1 美元对应的瑞尔汇率", exchange_rate_owner_notice: "每位管理员分别管理自己的汇率。", exchange_rate_readonly: "此账户管理员设置的汇率。", theme_light: "浅色", theme_dark: "深色", theme_system: "跟随系统", font_style_title: "高棉文字字体", font_style_desc: "选择您喜欢的高棉文字字体。", font_style_mondulkiri: "Mondulkiri", font_style_mondulkiri_desc: "清晰优雅的高棉文字", font_style_system: "系统默认", font_style_system_desc: "使用设备默认的高棉字体",
      login_title: "系统登录", login_sub: "使用您的 YUKK POS 云账户登录", email_label: "所有者邮箱 / 员工用户名", username_label: "用户名", password_label: "密码", sign_in_btn: "登录", login_note: "所有者使用邮箱登录。管理员和员工使用用户名登录。",
      current_branch: "当前分店", nav_dashboard: "仪表盘", nav_pos: "销售收银", nav_products: "商品", nav_inventory: "库存管理", nav_sales: "销售记录", nav_reports: "报表", nav_branches: "分店", nav_staff: "员工与角色", nav_admin_management: "管理员管理", nav_settings: "设置", nav_explore: "探索",
      cloud_online: "已连接", cloud_offline: "离线", cloud_unavailable: "云服务不可用", cloud_checking: "正在检查云服务…", loading_data: "正在加载数据…",
      prod_name: "商品名称", prod_sku: "条码 / SKU", prod_cat: "商品类别", prod_cost: "成本价 ($)", prod_price: "售价 ($)", prod_stock: "库存数量", prod_min: "最低库存", prod_branch: "分店",
      cancel: "取消", save: "保存", close: "关闭", scan_barcode_title: "扫描商品条码", scan_hint: "将条码对准摄像头，或直接使用 USB / 蓝牙扫描器。", add_staff_title: "创建新员工账户", staff_fullname: "姓名", staff_role: "角色", assign_branches: "分配分店", create_account_btn: "创建账户",
      receipt_title: "销售收据", print_receipt: "打印收据", today_sales: "今日销售额", orders_today: "今日订单", active_products: "在售商品", accessible_branches: "可访问的分店", low_stock: "库存不足", out_of_stock: "缺货", inv_alerts: "低库存提醒", recent_tx: "最近交易", view_all: "查看全部", add_product_btn: "添加商品", scan_btn: "扫描条码",
      current_order: "当前订单", clear_cart: "清空", discount_label: "折扣 ($)", subtotal_label: "小计", total_label: "应付总额", payment_method: "付款方式", complete_sale: "完成销售并生成收据", cart_empty: "购物车为空", no_data: "暂无数据", staff_only_notice: "员工账户只能处理销售并查看已分配分店的库存。"
    }
  };

  // Central translation helper used by all pages and dashboard renderers.
  function t(key) {
    const active = I18N[lang] || I18N.en;
    return active[key] ?? I18N.en[key] ?? key;
  }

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
      "arrow-left": '<path d="m15 18-6-6 6-6"/><path d="M20 12H9"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      minus: '<path d="M5 12h14"/>',
      "chevron-left": '<path d="m15 18-6-6 6-6"/>',
      "chevron-right": '<path d="m9 18 6-6-6-6"/>',
      "chevron-down": '<path d="m6 9 6 6 6-6"/>',
      refresh: '<path d="M20 7v5h-5"/><path d="M4.9 9A7.5 7.5 0 0 1 18 6l2 6M4 17v-5h5"/><path d="M19.1 15A7.5 7.5 0 0 1 6 18l-2-6"/>',
      "arrow-up-right": '<path d="M7 17 17 7M8 7h9v9"/>',
      "arrows-up-down": '<path d="M12 3v18m-5-5 5 5 5-5M7 8l5-5 5 5"/>',
      layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
      "circle-dot": '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/>',
      edit: '<path d="m14 5 5 5M4 20l4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20Z"/>',
      branch: '<path d="M6 3v12a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V8"/><circle cx="6" cy="3" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="15" cy="18" r="2"/>',
      check: '<path d="m5 12 4 4L19 6"/>',
      trash: '<path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/>',
      save: '<path d="M5 3h12l4 4v14H3V3h2Z"/><path d="M7 3v6h10V3M7 21v-8h10v8"/>',
      search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/>',
      print: '<path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v7H7z"/>',
      download: '<path d="M12 3v12m-5-5 5 5 5-5"/><path d="M5 20h14"/>',
      logout: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
      view: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>'
    };
    return `<svg class="ui-icon ${extraClass}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name] || paths.box}</svg>`;
  }


  // Create every automatically assigned action icon from the shared SVG registry above.
  function createIconElement(name, extraClass = "button-auto-icon") {
    const template = document.createElement("template");
    template.innerHTML = svgIcon(name, extraClass);
    return template.content.firstElementChild;
  }

  // Auto icons are reserved for compact icon-only actions. Primary actions keep clear text labels.
  function stripLeadingButtonGlyph(button) {
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue.trim()) continue;
      node.nodeValue = node.nodeValue.replace(/^\s*(?:[↻⟳⟲↓⬇⇩↑⬆⇧↗↘↙↖→←➜➤✚✛✕×✖✓✔⌕🔍🖨👁▣•]|\+|[\u{1F300}-\u{1FAFF}])+\s*/u, "");
      break;
    }
  }

  function ensureButtonSvgIcons(root = document) {
    const icons = { trash: "trash", edit: "edit", print: "print", ban: "ban" };
    root.querySelectorAll("button").forEach(button => {
      const hint = [button.id, button.className, button.getAttribute("aria-label"), button.title, button.getAttribute("data-print"), button.textContent].join(" ").toLowerCase().trim();
      if (!/print|បោះពុម្ព/.test(hint) && !button.hasAttribute("data-print")) return;
      const labelText = button.getAttribute("aria-label") || button.title || button.textContent.trim() || "Print";
      if (!button.getAttribute("aria-label")) button.setAttribute("aria-label", labelText);
      if (!button.title) button.title = labelText;
      const svg = createIconElement(icons.print);
      button.replaceChildren(svg);
      button.classList.add("print-icon-button");
    });
    // If a button already has an SVG, remove any leftover decorative text glyph at the label start.
    root.querySelectorAll("button").forEach(button => {
      if (button.querySelector("svg")) stripLeadingButtonGlyph(button);
    });
    root.querySelectorAll("button.mini:not([data-no-auto-icon])").forEach(button => {
      if (button.querySelector("svg")) { stripLeadingButtonGlyph(button); return; }
      const hint = [button.id, button.className, button.getAttribute("aria-label"), button.title, button.textContent].join(" ").toLowerCase().trim();
      let iconName = null;
      if (/delete|remove|trash|លុប|void/.test(hint)) iconName = "trash";
      else if (/edit|update|កែប្រែ|កែសម្រួល/.test(hint)) iconName = "edit";
      else if (/deactivate|disable|inactive/.test(hint)) iconName = "ban";
      else if (/print|បោះពុម្ព/.test(hint)) iconName = "print";
      if (!iconName) return;
      const svg = createIconElement(icons[iconName]);
      if (iconName === "trash" || iconName === "edit" || iconName === "ban") {
        const labelText = button.textContent.trim();
        if (labelText && !button.getAttribute("aria-label")) button.setAttribute("aria-label", labelText);
        if (labelText && !button.title) button.title = labelText;
        button.replaceChildren(svg);
      } else {
        button.insertBefore(svg, button.firstChild);
      }
    });
    // Add meaningful inline SVGs to labelled action buttons without replacing their text.
    const actionIcons = {
      add: "plus",
      download: "download",
      save: "save",
      search: "search",
      close: "close",
      scan: "scan",
      refresh: "refresh",
      view: "view"
    };
    root.querySelectorAll("button.btn:not(.nav-link):not(.product-tile):not([data-no-auto-icon])").forEach(button => {
      if (button.querySelector("svg")) { stripLeadingButtonGlyph(button); return; }
      const hint = [button.id, button.className, button.getAttribute("aria-label"), button.title, button.textContent].join(" ").toLowerCase().trim();
      let iconName = null;
      if (/export|download|csv|xlsx/.test(hint)) iconName = "download";
      else if (/save|រក្សាទុក|submit|checkout|pay now/.test(hint)) iconName = "save";
      else if (/search|find|ស្វែងរក/.test(hint)) iconName = "search";
      else if (/scan|barcode|ស្កេន/.test(hint)) iconName = "scan";
      else if (/refresh|reload|sync/.test(hint)) iconName = "refresh";
      else if (/close|cancel|បិទ|បោះបង់/.test(hint)) iconName = "close";
      else if (/view|detail|មើល/.test(hint)) iconName = "view";
      else if (/add|new |create|receive|process|បន្ថែម|បង្កើត|ទទួល/.test(hint)) iconName = "add";
      if (!iconName) return;
      const svg = createIconElement(actionIcons[iconName]);
      button.insertBefore(svg, button.firstChild);
      stripLeadingButtonGlyph(button);
    });
  }
  ensureButtonSvgIcons();
  const buttonIconObserver = new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
    if (node.nodeType === 1) {
      if (node.matches?.("button")) ensureButtonSvgIcons(node.parentElement || document);
      else if (node.querySelector?.("button")) ensureButtonSvgIcons(node);
    }
  })));
  buttonIconObserver.observe(document.documentElement, { childList: true, subtree: true });

  // Translate remaining literal UI copy in both directions. User-entered names,
  // product names, categories, and account names are intentionally preserved.
  const UI_TEXT_PAIRS = [
    ["Dashboard","ផ្ទាំងគ្រប់គ្រង"],
    ["Returns","ការបង្វិលទំនិញ"],
    ["Log out","ចាកចេញ"],
    ["Open menu","បើកម៉ឺនុយ"],
    ["Language","ភាសា"],
    ["Display currency","បង្ហាញរូបិយប័ណ្ណ"],
    ["Show Khmer riel","បង្ហាញប្រាក់រៀល"],
    ["Show US dollars","បង្ហាញប្រាក់ដុល្លារ"],
    ["Role","តួនាទី"],
    ["Role Security","សុវត្ថិភាពតាមតួនាទី"],
    ["MULTI-BRANCH","ច្រើនសាខា"],
    ["owner@example.com or staff username","អ៊ីមែលម្ចាស់ប្រព័ន្ធ ឬឈ្មោះអ្នកប្រើប្រាស់បុគ្គលិក"],
    ["Scan barcode or enter SKU & press Enter...","ស្កេនបាកូដ ឬបញ្ចូល SKU រួចចុច Enter..."],
    ["Filter by product name or category...","ស្វែងរកតាមឈ្មោះមុខទំនិញ ឬប្រភេទ..."],
    ["Cash (សាច់ប្រាក់)","សាច់ប្រាក់"],
    ["Bank Transfer","ផ្ទេរប្រាក់តាមធនាគារ"],
    ["Show Current Order","បង្ហាញការបញ្ជាទិញបច្ចុប្បន្ន"],
    ["Hide Current Order","លាក់ការបញ្ជាទិញបច្ចុប្បន្ន"],
    ["Hold order","រក្សាទុកការបញ្ជាទិញ"],
    ["Resume order","បន្តការបញ្ជាទិញ"],
    ["Tap to copy username","ចុចដើម្បីចម្លងឈ្មោះអ្នកប្រើប្រាស់"],
    ["Staff actions","សកម្មភាពបុគ្គលិក"],
    ["Export products","នាំចេញមុខទំនិញ"],
    ["Import products","នាំចូលមុខទំនិញ"],
    ["Manage categories","គ្រប់គ្រងប្រភេទទំនិញ"],
    ["Edit product","កែប្រែមុខទំនិញ"],
    ["Print barcode label","បោះពុម្ពស្លាកបាកូដ"],
    ["Deactivate product","បិទដំណើរការមុខទំនិញ"],
    ["Delete category","លុបប្រភេទទំនិញ"],
    ["Delete user","លុបគណនី"],
    ["Edit staff","កែប្រែបុគ្គលិក"],
    ["Reset password","កំណត់ពាក្យសម្ងាត់ឡើងវិញ"],
    ["Receive Stock / New Purchase","ទទួលស្តុក / បង្កើតការទិញចូល"],
    ["Process Return / Refund","ដំណើរការបង្វិលទំនិញ / សងប្រាក់"],
    ["Open Cashier Shift","បើកវេនអ្នកគិតលុយ"],
    ["Close Current Shift","បិទវេនបច្ចុប្បន្ន"],
    ["Return Ref","លេខយោងការបង្វិល"],
    ["Sale ID","លេខសម្គាល់ការលក់"],
    ["Method","វិធីសាស្ត្រ"],
    ["Opening cash","សាច់ប្រាក់ពេលបើកវេន"],
    ["Expected cash","សាច់ប្រាក់រំពឹងទុក"],
    ["Closing cash","សាច់ប្រាក់ពេលបិទវេន"],
    ["Variance","ចំនួនខុសគ្នា"],
    ["CASHIER","អ្នកគិតលុយ"],
    ["OPENED","ពេលបើក"],
    ["CLOSED","ពេលបិទ"],
    ["OPENING","សមតុល្យដើម"],
    ["EXPECTED","ចំនួនរំពឹងទុក"],
    ["CLOSING","សមតុល្យចុងក្រោយ"],
    ["VARIANCE","ចំនួនខុសគ្នា"],
    ["No permissions have been enabled for this account. Please contact the Owner.","គណនីនេះមិនទាន់មានសិទ្ធិប្រើប្រាស់ទេ។ សូមទាក់ទងម្ចាស់ប្រព័ន្ធ។"],
    ["You do not have permission to access this page.","អ្នកមិនមានសិទ្ធិចូលប្រើទំព័រនេះទេ។"],
    ["You do not have permission to access this page","អ្នកមិនមានសិទ្ធិចូលប្រើទំព័រនេះទេ"],
    ["POS permission required","ត្រូវការសិទ្ធិប្រើប្រាស់ប្រព័ន្ធលក់"],
    ["Product management permission required","ត្រូវការសិទ្ធិគ្រប់គ្រងមុខទំនិញ"],
    ["Stock adjustment permission required","ត្រូវការសិទ្ធិកែសម្រួលស្តុក"],
    ["Customer module migration is required.","ត្រូវដំឡើងមុខងារគ្រប់គ្រងអតិថិជនជាមុន។"],
    ["Supplier module migration is required.","ត្រូវដំឡើងមុខងារគ្រប់គ្រងអ្នកផ្គត់ផ្គង់ជាមុន។"],
    ["Purchase module migration is required.","ត្រូវដំឡើងមុខងារគ្រប់គ្រងការទិញចូលជាមុន។"],
    ["Return module migration is required.","ត្រូវដំឡើងមុខងារគ្រប់គ្រងការបង្វិលទំនិញជាមុន។"],
    ["Cashier shift module migration is required or shift permission is disabled.","ត្រូវដំឡើងមុខងារគ្រប់គ្រងវេនអ្នកគិតលុយ ឬបើកសិទ្ធិប្រើប្រាស់វេន។"],
    ["Camera scanner library offline. Use USB scanner.","បណ្ណាល័យស្កេនតាមកាមេរ៉ាមិនដំណើរការទេ។ សូមប្រើម៉ាស៊ីនស្កេន USB។"],
    ["Camera permission denied or unavailable.","មិនអនុញ្ញាតឱ្យប្រើកាមេរ៉ា ឬកាមេរ៉ាមិនអាចប្រើបានទេ។"],
    ["Customer (optional)","អតិថិជន (មិនចាំបាច់)"],
    ["Walk-in Customer","អតិថិជនមកទិញផ្ទាល់"],
    ["Barcode Label","ស្លាកបាកូដ"],
    ["Barcode not found:","រកមិនឃើញបាកូដ៖"],
    ["Payment pending verification","រង់ចាំការផ្ទៀងផ្ទាត់ការទូទាត់"],
    ["Payment successful:","ទូទាត់ប្រាក់ជោគជ័យ៖"],
    ["QR expired. Please create a new payment.","QR ផុតកំណត់។ សូមបង្កើតការទូទាត់ថ្មី។"],
    ["Stock updated","បានកែប្រែស្តុក"],
    ["Stock transferred","បានផ្ទេរស្តុក"],
    ["Stock take saved","បានរក្សាទុកការរាប់ស្តុក"],
    ["Sale completed","ការលក់បានបញ្ចប់"],
    ["Sale completed; customer link failed:","ការលក់បានជោគជ័យ ប៉ុន្តែភ្ជាប់អតិថិជនមិនបាន៖"],
    ["No categories found","រកមិនឃើញប្រភេទទំនិញទេ"],
    ["No categories yet","មិនទាន់មានប្រភេទទំនិញទេ"],
    ["Categories","ប្រភេទទំនិញ"],
    ["New category name:","ឈ្មោះប្រភេទថ្មី៖"],
    ["Deactivate this product? Existing sales history will be preserved.","បិទដំណើរការមុខទំនិញនេះ? ប្រវត្តិលក់ចាស់នឹងនៅរក្សាទុកដដែល។"],
    ["Product deactivated","បានបិទដំណើរការមុខទំនិញ"],
    ["Imported","បាននាំចូល"],
    ["Branch name:","ឈ្មោះសាខា៖"],
    ["Address (optional):","អាសយដ្ឋាន (មិនចាំបាច់)៖"],
    ["Phone (optional):","លេខទូរស័ព្ទ (មិនចាំបាច់)៖"],
    ["Full name:","ឈ្មោះពេញ៖"],
    ["Username:","ឈ្មោះអ្នកប្រើប្រាស់៖"],
    ["Assigned branch names, separated by commas:","ឈ្មោះសាខាដែលបានកំណត់ (បំបែកដោយសញ្ញាក្បៀស)៖"],
    ["Select at least one valid branch name","សូមជ្រើសរើសឈ្មោះសាខាដែលត្រឹមត្រូវយ៉ាងហោចណាស់មួយ"],
    ["Enter new password (minimum 8 characters):","បញ្ចូលពាក្យសម្ងាត់ថ្មី (យ៉ាងហោចណាស់ ៨ តួអក្សរ)៖"],
    ["Password must be at least 8 characters","ពាក្យសម្ងាត់ត្រូវមានយ៉ាងហោចណាស់ ៨ តួអក្សរ"],
    ["Delete this user permanently? This cannot be undone.","តើអ្នកចង់លុបគណនីនេះជាអចិន្ត្រៃយ៍មែនទេ? សកម្មភាពនេះមិនអាចត្រឡប់វិញបានទេ។"],
    ["Activate this account?","តើអ្នកចង់បើកដំណើរការគណនីនេះមែនទេ?"],
    ["Deactivate this account?","តើអ្នកចង់បិទដំណើរការគណនីនេះមែនទេ?"],
    ["Permissions","សិទ្ធិ"],
    ["Delete staff","លុបបុគ្គលិក"],
    ["បានរក្សាទុក Order រង់ចាំ","បានរក្សាទុកការបញ្ជាទិញរង់ចាំ"],
    ["គ្មាន Order រង់ចាំទេ","មិនមានការបញ្ជាទិញរង់ចាំទេ"],
    ["បានបន្ត Order","បានបន្តការបញ្ជាទិញ"],
    ["Owner មិនអាចចូលមើលទិន្នន័យ Branch របស់ Admin បានទេ","ម្ចាស់ប្រព័ន្ធមិនអាចចូលមើលទិន្នន័យសាខារបស់អ្នកគ្រប់គ្រងបានទេ"],
    ["Owner មិនអាចមើល ឬប្រើទិន្នន័យអាជីវកម្ម/Branch របស់ Admin បានទេ។","ម្ចាស់ប្រព័ន្ធមិនអាចមើល ឬប្រើទិន្នន័យអាជីវកម្ម និងសាខារបស់អ្នកគ្រប់គ្រងបានទេ។"],
    ["Owner មិនទាន់បើក Permission ឱ្យគណនីនេះទេ។ សូមទាក់ទង Owner។","ម្ចាស់ប្រព័ន្ធមិនទាន់បើកសិទ្ធិឱ្យគណនីនេះទេ។ សូមទាក់ទងម្ចាស់ប្រព័ន្ធ។"],
    ["Owner មិនមានសិទ្ធិមើល ឬគ្រប់គ្រង Branch របស់ Admin ទេ។","ម្ចាស់ប្រព័ន្ធមិនមានសិទ្ធិមើល ឬគ្រប់គ្រងសាខារបស់អ្នកគ្រប់គ្រងទេ។"],
    ["គ្រប់គ្រងគណនី Owner / Admin / Staff និងសិទ្ធិតាមសាខា","គ្រប់គ្រងគណនីម្ចាស់ប្រព័ន្ធ អ្នកគ្រប់គ្រង បុគ្គលិក និងសិទ្ធិតាមសាខា"],
    ["បាន Copy Username ហើយ","បានចម្លងឈ្មោះអ្នកប្រើប្រាស់ហើយ"],
    ["ចុចដើម្បី Copy Username","ចុចដើម្បីចម្លងឈ្មោះអ្នកប្រើប្រាស់"],
    ["គ្រប់សាខាទាំងអស់ (All Branches)","គ្រប់សាខាទាំងអស់"],
    ["បានលុប Category ហើយ","បានលុបប្រភេទទំនិញហើយ"],
    ["សូមជ្រើស Category ជាមុន","សូមជ្រើសរើសប្រភេទជាមុន"],
    ["មិនអាចលុប Other បានទេ","មិនអាចលុបប្រភេទផ្សេងៗបានទេ"],
    ["សូមដំណើរការ SQL Migration សម្រាប់ Finance Categories ជាមុន","សូមដំឡើងមុខងារគ្រប់គ្រងប្រភេទចំណូល និងចំណាយជាមុន"],
    ["រក្សាទុកទំនិញជោគជ័យ!","បានរក្សាទុកមុខទំនិញជោគជ័យ!"],
    ["បន្ថែមទៅកន្ត្រក","បន្ថែមទៅក្នុងកន្ត្រក"],
    ["PRODUCT","មុខទំនិញ"],
    ["PRODUCTS","មុខទំនិញ"],
    ["BARCODE","បាកូដ"],
    ["ON HAND","ចំនួននៅសល់"],
    ["MIN STOCK","ស្តុកអប្បបរមា"],
    ["QUICK ADJUST","កែសម្រួលរហ័ស"],
    ["COST","តម្លៃដើម"],
    ["PRICE","តម្លៃលក់"],
    ["STOCK","ស្តុក"],
    ["INVOICE","វិក្កយបត្រ"],
    ["DATE","កាលបរិច្ឆេទ"],
    ["PAYMENT","ការទូទាត់"],
    ["STATUS","ស្ថានភាព"],
    ["TOTAL","សរុប"],
    ["RECEIPT","វិក្កយបត្រ"],
    ["Item","មុខទំនិញ"],
    ["Qty","ចំនួន"],
    ["Subtotal:","សរុបរង៖"],
    ["Discount:","បញ្ចុះតម្លៃ៖"],
    ["PAYMENT METHOD","វិធីសាស្ត្រទូទាត់"],
    ["TRANSACTIONS","ប្រតិបត្តិការ"],
    ["TOTAL AMOUNT","ទឹកប្រាក់សរុប"],
    ["Account","គណនី"],
    ["Income","ចំណូល"],
    ["Expense","ចំណាយ"],
    ["Net","សមតុល្យសុទ្ធ"],
    ["Units Sold","ចំនួនដែលបានលក់"],
    ["Best Selling Products","មុខទំនិញលក់ដាច់"],
    ["Sales by Payment Method","ការលក់តាមវិធីទូទាត់"],
    ["Cash / Bank by Currency","សាច់ប្រាក់ / ធនាគារតាមរូបិយប័ណ្ណ"],
    ["Record Income / Expense","កត់ត្រាចំណូល / ចំណាយ"],
    ["Income & Expense Ledger","បញ្ជីចំណូល និងចំណាយ"],
    ["Finance category","ប្រភេទហិរញ្ញវត្ថុ"],
    ["Add category","បន្ថែមប្រភេទ"],
    ["Amount","ចំនួនទឹកប្រាក់"],
    ["Description","ការពិពណ៌នា"],
    ["Optional","មិនចាំបាច់"],
    ["Select category","ជ្រើសរើសប្រភេទ"],
    ["From","ចាប់ពី"],
    ["To","ដល់"],
    ["Print Report","បោះពុម្ពរបាយការណ៍"],
    ["Print","បោះពុម្ព"],
    ["Void","បោះបង់"],
    ["Reason for voiding this order:","មូលហេតុនៃការបោះបង់ការបញ្ជាទិញនេះ៖"],
    ["A reason is required","ត្រូវបញ្ចូលមូលហេតុ"],
    ["Order voided and stock restored","បានបោះបង់ការបញ្ជាទិញ និងស្តារស្តុកវិញ"],
    ["Invoice:","វិក្កយបត្រ៖"],
    ["Date:","កាលបរិច្ឆេទ៖"],
    ["Staff:","បុគ្គលិក៖"],
    ["Payment:","ការទូទាត់៖"],
    ["Status:","ស្ថានភាព៖"],
    ["Quantity × Cost Price","ចំនួន × តម្លៃដើម"],
    ["Stock Transfer","ផ្ទេរស្តុក"],
    ["Stock Take","រាប់ស្តុក"],
    ["Save Record","រក្សាទុក"],
    ["Record saved successfully","បានរក្សាទុកទិន្នន័យជោគជ័យ"],
    ["Category deleted","បានលុបប្រភេទ"],
    ["Category updated","បានកែប្រែប្រភេទ"],
    ["Product saved to Cloud","បានរក្សាទុកមុខទំនិញក្នុង Cloud"],
    ["No other accessible branch available","មិនមានសាខាផ្សេងទៀតដែលអាចប្រើបានទេ"],
    ["Transfer to branch:","ផ្ទេរទៅសាខា៖"],
    ["Enter number:","បញ្ចូលលេខ៖"],
    ["Enter product SKU / barcode:","បញ្ចូល SKU / បាកូដទំនិញ៖"],
    ["Quantity to transfer (available","ចំនួនត្រូវផ្ទេរ (មានស្តុក"],
    ["Reference / note (optional):","លេខយោង / កំណត់ចំណាំ (មិនចាំបាច់)៖"],
    ["Enter product SKU / barcode to count:","បញ្ចូល SKU / បាកូដទំនិញដើម្បីរាប់៖"],
    ["Physical counted quantity for","ចំនួនដែលរាប់បានសម្រាប់"],
    ["Stock take note (optional):","កំណត់ចំណាំការរាប់ស្តុក (មិនចាំបាច់)៖"],
    ["Inventory Value ·","តម្លៃស្តុក ·"],
    ["Filter movement history","ស្វែងរកប្រវត្តិចលនាស្តុក"],
    ["Products","មុខទំនិញ"],
    ["Inventory","ស្តុក"],
    ["Stock In / Stock Out","ស្តុកចូល / ស្តុកចេញ"],
    ["Stock In","ស្តុកចូល"],
    ["Stock Out","ស្តុកចេញ"],
    ["Barcode / SKU","បាកូដ / SKU"],
    ["Current Stock","ស្តុកបច្ចុប្បន្ន"],
    ["Movement Type","ប្រភេទចលនាស្តុក"],
    ["Note / Reference (optional)","ចំណាំ / លេខយោង (មិនចាំបាច់)"],
    ["Camera","កាមេរ៉ា"],
    ["Confirm Stock Movement","បញ្ជាក់ការកែប្រែស្តុក"],
    ["Scan or type barcode, then press Enter","ស្កេន ឬវាយបាកូដ រួចចុច Enter"],
    ["USB/Bluetooth scanners work directly in the barcode field.","អាចប្រើម៉ាស៊ីនស្កេន USB/Bluetooth ដោយផ្ទាល់ក្នុងប្រអប់បាកូដ។"],
    ["Stock after movement: —","ស្តុកក្រោយកែប្រែ៖ —"],
    ["e.g. New delivery / Damaged items","ឧ. ទំនិញចូលថ្មី / ទំនិញខូច"],
    ["Sales History","ប្រវត្តិលក់"],
    ["Reports","របាយការណ៍"],
    ["Branches","សាខា"],
    ["Staff & Roles","បុគ្គលិក និងសិទ្ធិ"],
    ["Settings","ការកំណត់"],
    ["Customers","អតិថិជន"],
    ["Suppliers","អ្នកផ្គត់ផ្គង់"],
    ["Purchases","ការទិញចូល"],
    ["Sales Returns","ការបង្វិលទំនិញ"],
    ["Cashier Shifts","វេនអ្នកគិតលុយ"],
    ["Search","ស្វែងរក"],
    ["Search product or barcode...","ស្វែងរកមុខទំនិញ ឬបាកូដ..."],
    ["Search product / SKU","ស្វែងរកមុខទំនិញ / SKU"],
    ["Search customer name / phone","ស្វែងរកឈ្មោះអតិថិជន / លេខទូរស័ព្ទ"],
    ["Search supplier name / phone","ស្វែងរកឈ្មោះអ្នកផ្គត់ផ្គង់ / លេខទូរស័ព្ទ"],
    ["Search invoice number...","ស្វែងរកលេខវិក្កយបត្រ..."],
    ["Search admin name or username...","ស្វែងរកឈ្មោះ Admin ឬ Username..."],
    ["Export CSV","នាំចេញ CSV"],
    ["Import CSV","នាំចូល CSV"],
    ["Add Product","បន្ថែមទំនិញ"],
    ["Add Customer","បន្ថែមអតិថិជន"],
    ["Add Supplier","បន្ថែមអ្នកផ្គត់ផ្គង់"],
    ["Add Branch","បន្ថែមសាខា"],
    ["Edit","កែប្រែ"],
    ["Delete","លុប"],
    ["Save","រក្សាទុក"],
    ["Cancel","បោះបង់"],
    ["Close","បិទ"],
    ["Refresh","ផ្ទុកឡើងវិញ"],
    ["Loading...","កំពុងដំណើរការ..."],
    ["Loading customers…","កំពុងទាញយកទិន្នន័យអតិថិជន…"],
    ["Loading suppliers…","កំពុងទាញយកទិន្នន័យអ្នកផ្គត់ផ្គង់…"],
    ["Loading activity log…","កំពុងទាញយកប្រវត្តិសកម្មភាព…"],
    ["No records found","មិនមានទិន្នន័យទេ"],
    ["No customers yet","មិនទាន់មានអតិថិជនទេ"],
    ["No suppliers yet","មិនទាន់មានអ្នកផ្គត់ផ្គង់ទេ"],
    ["No purchase records","មិនមានប្រវត្តិទិញចូលទេ"],
    ["No returns yet","មិនទាន់មានប្រវត្តិបង្វិលទំនិញទេ"],
    ["No shifts yet","មិនទាន់មានប្រវត្តិវេនទេ"],
    ["Name","ឈ្មោះ"],
    ["Phone","លេខទូរស័ព្ទ"],
    ["Email","អ៊ីមែល"],
    ["Address","អាសយដ្ឋាន"],
    ["Action","សកម្មភាព"],
    ["Actions","សកម្មភាព"],
    ["Product Name","ឈ្មោះទំនិញ"],
    ["Category","ប្រភេទ"],
    ["Stock","ស្តុក"],
    ["Min","អប្បបរមា"],
    ["Status","ស្ថានភាព"],
    ["Active","សកម្ម"],
    ["Inactive","អសកម្ម"],
    ["Available","មាន"],
    ["Out of Stock","អស់ស្តុក"],
    ["Low Stock","ស្តុកជិតអស់"],
    ["FULL NAME","ឈ្មោះពេញ"],
    ["USERNAME","ឈ្មោះអ្នកប្រើប្រាស់"],
    ["ROLE","តួនាទី"],
    ["ASSIGNED BRANCHES","សាខាដែលបានកំណត់"],
    ["ACTIONS","សកម្មភាព"],
    ["All Branches","គ្រប់សាខាទាំងអស់"],
    ["Your assigned branches","សាខាដែលបានកំណត់ឱ្យអ្នក"],
    ["Manage your business branches","គ្រប់គ្រងសាខាអាជីវកម្មរបស់អ្នក"],
    ["Switch to Branch","ប្តូរទៅសាខានេះ"],
    ["Deactivate","បិទដំណើរការ"],
    ["Activate","បើកដំណើរការ"],
    ["Current Order","ការបញ្ជាទិញបច្ចុប្បន្ន"],
    ["Decrease quantity","បន្ថយចំនួន"],
    ["Increase quantity","បង្កើនចំនួន"],
    ["Quantity","ចំនួន"],
    ["Remove item","ដកទំនិញចេញ"],
    ["Payment Method","វិធីសាស្ត្រទូទាត់"],
    ["Cash","សាច់ប្រាក់"],
    ["Card","កាត"],
    ["Stock Quantity","ចំនួនស្តុក"],
    ["Minimum Stock","ស្តុកអប្បបរមា"],
    ["Target Branch","សាខាគោលដៅ"],
    ["Inventory History","ប្រវត្តិស្តុក"],
    ["Reference","លេខយោង"],
    ["Supplier","អ្នកផ្គត់ផ្គង់"],
    ["Date","កាលបរិច្ឆេទ"],
    ["Total","សរុប"],
    ["Refund","ប្រាក់សងវិញ"],
    ["Reason","មូលហេតុ"],
    ["Cashier","អ្នកគិតលុយ"],
    ["Opened","ពេលបើក"],
    ["Closed","ពេលបិទ"],
    ["Opening","សមតុល្យដើម"],
    ["Expected","ចំនួនរំពឹងទុក"],
    ["Closing","សមតុល្យចុងក្រោយ"],
    ["Activity Log","ប្រវត្តិសកម្មភាព"],
    ["Choose appearance","ជ្រើសរើសរូបរាង"],
    ["Light","ភ្លឺ"],
    ["Dark","ងងឹត"],
    ["System","តាមប្រព័ន្ធ"],
    ["Select an active branch first.","សូមជ្រើសរើសសាខាដែលកំពុងដំណើរការជាមុនសិន។"],
    ["Admin or Owner access required.","ត្រូវការសិទ្ធិ Admin ឬ Owner។"],
    ["Create products first","សូមបង្កើតមុខទំនិញជាមុនសិន"],
    ["Product not found","រកមិនឃើញមុខទំនិញទេ"],
    ["Invalid quantity","ចំនួនមិនត្រឹមត្រូវ"],
    ["Invalid quantity / insufficient stock","ចំនួនមិនត្រឹមត្រូវ ឬស្តុកមិនគ្រប់គ្រាន់"],
    ["Enter a valid whole number","សូមបញ្ចូលចំនួនគត់ឱ្យបានត្រឹមត្រូវ"],
    ["No eligible paid sales","មិនមានការលក់ដែលអាចបង្វិលទំនិញបានទេ"],
    ["Invoice not found","រកមិនឃើញលេខវិក្កយបត្រទេ"],
    ["Sale processed successfully","ដំណើរការការលក់បានជោគជ័យ"],
    ["Stock received successfully","ទទួលស្តុកបានជោគជ័យ"],
    ["Customer saved","បានរក្សាទុកអតិថិជន"],
    ["Supplier saved","បានរក្សាទុកអ្នកផ្គត់ផ្គង់"],
    ["Branch created","បានបង្កើតសាខា"],
    ["Branch updated","បានកែប្រែសាខា"],
    ["Branch activated","បានបើកដំណើរការសាខា"],
    ["Branch deactivated","បានបិទដំណើរការសាខា"],
    ["Username copied","បានចម្លង Username"],
    ["Copy is not supported by this browser","កម្មវិធីរុករកនេះមិនគាំទ្រការចម្លងទេ"],
    ["Allow pop-ups to print barcode labels","សូមអនុញ្ញាត Pop-up ដើម្បីបោះពុម្ពស្លាកបាកូដ"],
    ["Please choose an image file","សូមជ្រើសរើសឯកសាររូបភាព"],
    ["Image must be 8 MB or smaller","ទំហំរូបភាពត្រូវតែតិចជាង ឬស្មើ 8 MB"],
    ["Could not process image","មិនអាចដំណើរការរូបភាពបានទេ"],
    ["Failed to save exchange rate","មិនអាចរក្សាទុកអត្រាប្តូរប្រាក់បានទេ"],
    ["Account is inactive. Contact Owner.","គណនីនេះត្រូវបានបិទដំណើរការ។ សូមទាក់ទង Owner។"],
    ["Please select at least one branch.","សូមជ្រើសរើសយ៉ាងហោចណាស់មួយសាខា។"],
    ["Creating...","កំពុងបង្កើត..."],
    ["User account created!","បានបង្កើតគណនីជោគជ័យ!"],
    ["Failed to create account","មិនអាចបង្កើតគណនីបានទេ"],
    ["User updated","បានកែប្រែគណនី"],
    ["Only the Admin can change this business exchange rate","មានតែ Admin ប៉ុណ្ណោះដែលអាចកែប្រែអត្រាប្តូរប្រាក់នេះបាន"],
    ["Enter a valid exchange rate","សូមបញ្ចូលអត្រាប្តូរប្រាក់ឱ្យបានត្រឹមត្រូវ"],
    ["Refresh activity","ផ្ទុកប្រវត្តិសកម្មភាពឡើងវិញ"],
    ["Connected to Supabase Cloud","បានភ្ជាប់ទៅ Supabase Cloud"],
    ["Cloud Status","ស្ថានភាព Cloud"],
    ["Security Active","សុវត្ថិភាពកំពុងដំណើរការ"],
    ["Loading cloud data...","កំពុងទាញយកទិន្នន័យពី Cloud..."],
    ["+ Add Customer","បន្ថែមអតិថិជន"],
    ["+ Add Supplier","បន្ថែមអ្នកផ្គត់ផ្គង់"],
    ["+ Receive Stock / New Purchase","ទទួលស្តុក / បង្កើតការទិញចូល"],
    ["+ Process Return / Refund","ដំណើរការបង្វិលទំនិញ / សងប្រាក់"],
    ["+ Open Cashier Shift","បើកវេនអ្នកគិតលុយ"],
  ];
  const ZH_UI_TEXT = {
    "+ Add Customer":"添加客户",
    "+ Add Supplier":"添加供应商",
    "+ Receive Stock / New Purchase":"收货 / 新采购",
    "+ Process Return / Refund":"处理退货 / 退款",
    "+ Open Cashier Shift":"开启收银班次",

    "Dashboard":"仪表盘","Returns":"退货","Log out":"退出登录","Open menu":"打开菜单","Language":"语言","Display currency":"显示货币","Show Khmer riel":"显示柬埔寨瑞尔","Show US dollars":"显示美元","Role":"角色","Role Security":"角色权限安全","MULTI-BRANCH":"多分店","Bank Transfer":"银行转账","Show Current Order":"显示当前订单","Hide Current Order":"隐藏当前订单","Hold order":"暂存订单","Resume order":"恢复订单","Tap to copy username":"点击复制用户名","Staff actions":"员工操作","Export products":"导出商品","Import products":"导入商品","Manage categories":"管理类别","Edit product":"编辑商品","Print barcode label":"打印条码标签","Deactivate product":"停用商品","Delete category":"删除类别","Delete user":"删除用户","Edit staff":"编辑员工","Reset password":"重置密码","Receive Stock / New Purchase":"收货 / 新采购","Process Return / Refund":"处理退货 / 退款","Open Cashier Shift":"开启收银班次","Close Current Shift":"关闭当前班次","Return Ref":"退货参考号","Sale ID":"销售编号","Method":"方式","Opening cash":"期初现金","Expected cash":"预期现金","Closing cash":"期末现金","Variance":"差额","CASHIER":"收银员","OPENED":"已开启","CLOSED":"已关闭","OPENING":"期初","EXPECTED":"预期","CLOSING":"期末","VARIANCE":"差额",
    "No permissions have been enabled for this account. Please contact the Owner.":"此账户尚未启用任何权限。请联系所有者。","You do not have permission to access this page.":"您没有权限访问此页面。","You do not have permission to access this page":"您没有权限访问此页面","POS permission required":"需要销售收银权限","Product management permission required":"需要商品管理权限","Stock adjustment permission required":"需要库存调整权限","Customer module migration is required.":"需要先启用客户模块。","Supplier module migration is required.":"需要先启用供应商模块。","Purchase module migration is required.":"需要先启用采购模块。","Return module migration is required.":"需要先启用退货模块。","Cashier shift module migration is required or shift permission is disabled.":"需要启用收银班次模块或班次权限。","Camera scanner library offline. Use USB scanner.":"摄像头扫描组件不可用，请使用 USB 扫描器。","Camera permission denied or unavailable.":"摄像头权限被拒绝或无法使用。","Customer (optional)":"客户（可选）","Walk-in Customer":"现场客户","Barcode Label":"条码标签","Barcode not found:":"未找到条码：","Payment pending verification":"付款待验证","Payment successful:":"付款成功：","QR expired. Please create a new payment.":"二维码已过期，请重新创建付款。","Stock updated":"库存已更新","Stock transferred":"库存已调拨","Stock take saved":"盘点已保存","Sale completed":"销售已完成","Sale completed; customer link failed:":"销售已完成，但客户关联失败：","No categories found":"未找到类别","No categories yet":"暂无类别","Categories":"类别","New category name:":"新类别名称：","Deactivate this product? Existing sales history will be preserved.":"确定停用此商品？现有销售记录将保留。","Product deactivated":"商品已停用","Imported":"已导入","Branch name:":"分店名称：","Address (optional):":"地址（可选）：","Phone (optional):":"电话（可选）：","Full name:":"姓名：","Username:":"用户名：","Assigned branch names, separated by commas:":"分配的分店名称，以逗号分隔：","Select at least one valid branch name":"请至少选择一个有效的分店名称","Enter new password (minimum 8 characters):":"输入新密码（至少 8 个字符）：","Password must be at least 8 characters":"密码至少需要 8 个字符","Delete this user permanently? This cannot be undone.":"确定永久删除此用户？此操作无法撤销。","Activate this account?":"确定启用此账户？","Deactivate this account?":"确定停用此账户？","Permissions":"权限","Reset password":"重置密码","Delete staff":"删除员工","PRODUCT":"商品","PRODUCTS":"商品","BARCODE":"条码","ON HAND":"现有库存","MIN STOCK":"最低库存","QUICK ADJUST":"快速调整","COST":"成本","PRICE":"价格","STOCK":"库存","INVOICE":"发票","DATE":"日期","PAYMENT":"付款","STATUS":"状态","TOTAL":"总计","RECEIPT":"收据","Item":"商品","Qty":"数量","Subtotal:":"小计：","Discount:":"折扣：","PAYMENT METHOD":"付款方式","TRANSACTIONS":"交易记录","TOTAL AMOUNT":"总金额","Account":"账户","Income":"收入","Expense":"支出","Net":"净额","Units Sold":"售出数量","Best Selling Products":"畅销商品","Sales by Payment Method":"按付款方式统计销售","Cash / Bank by Currency":"按货币统计现金 / 银行","Record Income / Expense":"记录收入 / 支出","Income & Expense Ledger":"收支明细账","Finance category":"财务类别","Add category":"添加类别","Delete category":"删除类别","Amount":"金额","Description":"说明","Optional":"可选","Select category":"选择类别","From":"开始日期","To":"结束日期","Print Report":"打印报表","Print":"打印","Void":"作废","Reason for voiding this order:":"订单作废原因：","A reason is required":"请填写原因","Order voided and stock restored":"订单已作废，库存已恢复","Invoice:":"发票：","Date:":"日期：","Staff:":"员工：","Payment:":"付款：","Status:":"状态：","Quantity × Cost Price":"数量 × 成本价","Stock Transfer":"库存调拨","Stock Take":"库存盘点","Save Record":"保存记录","Record saved successfully":"记录保存成功","Category deleted":"类别已删除","Category updated":"类别已更新","Product saved to Cloud":"商品已保存到云端","No other accessible branch available":"没有其他可访问的分店","Transfer to branch:":"调拨至分店：","Enter number:":"输入数字：","Enter product SKU / barcode:":"输入商品 SKU / 条码：","Quantity to transfer (available":"调拨数量（可用库存","Reference / note (optional):":"参考编号 / 备注（可选）：","Enter product SKU / barcode to count:":"输入要盘点的商品 SKU / 条码：","Physical counted quantity for":"实盘数量：","Stock take note (optional):":"盘点备注（可选）：","Inventory Value ·":"库存价值 ·","Filter movement history":"筛选库存变动记录","Products":"商品","Inventory":"库存","Stock In / Stock Out":"入库 / 出库","Stock In":"入库","Stock Out":"出库","Current Stock":"当前库存","Movement Type":"变动类型","Note / Reference (optional)":"备注 / 参考编号（可选）","Camera":"摄像头","Confirm Stock Movement":"确认库存变动","Scan or type barcode, then press Enter":"扫描或输入条码，然后按 Enter","USB/Bluetooth scanners work directly in the barcode field.":"USB / 蓝牙扫描器可直接在条码栏使用。","Stock after movement: —":"变动后的库存：—","Sales History":"销售记录","Reports":"报表","Branches":"分店","Staff & Roles":"员工与角色","Settings":"设置","Customers":"客户","Suppliers":"供应商","Purchases":"采购","Sales Returns":"销售退货","Cashier Shifts":"收银班次","Search":"搜索","Search product or barcode...":"搜索商品或条码…","Search product / SKU":"搜索商品 / SKU","Search customer name / phone":"搜索客户姓名 / 电话","Search supplier name / phone":"搜索供应商姓名 / 电话","Search invoice number...":"搜索发票号码…","Filter movement history":"筛选库存变动记录","Search admin name or username...":"搜索管理员姓名或用户名…","Export CSV":"导出 CSV","Import CSV":"导入 CSV","Add Product":"添加商品","Add Customer":"添加客户","Add Supplier":"添加供应商","Add Branch":"添加分店","Edit":"编辑","Delete":"删除","Save":"保存","Cancel":"取消","Close":"关闭","Refresh":"刷新","Loading...":"加载中…","Loading customers…":"正在加载客户…","Loading suppliers…":"正在加载供应商…","Loading activity log…":"正在加载活动记录…","No records found":"未找到记录","No customers yet":"暂无客户","No suppliers yet":"暂无供应商","No purchase records":"暂无采购记录","No returns yet":"暂无退货记录","No shifts yet":"暂无班次记录","Name":"名称","Phone":"电话","Email":"邮箱","Address":"地址","Action":"操作","Actions":"操作","Product Name":"商品名称","Barcode / SKU":"条码 / SKU","Category":"类别","Stock":"库存","Min":"最低","Status":"状态","Active":"启用","Inactive":"停用","Available":"可用","Out of Stock":"缺货","Low Stock":"库存不足","FULL NAME":"姓名","USERNAME":"用户名","ROLE":"角色","ASSIGNED BRANCHES":"分配的分店","STATUS":"状态","ACTIONS":"操作","All Branches":"所有分店","Your assigned branches":"分配给您的分店","Manage your business branches":"管理您的业务分店","Switch to Branch":"切换到此分店","Deactivate":"停用","Activate":"启用","Current Order":"当前订单","Decrease quantity":"减少数量","Increase quantity":"增加数量","Quantity":"数量","Remove item":"移除商品","Payment Method":"付款方式","Cash":"现金","Card":"银行卡","Stock Quantity":"库存数量","Minimum Stock":"最低库存","Target Branch":"目标分店","Inventory History":"库存历史","Reference":"参考编号","Supplier":"供应商","Refund":"退款","Reason":"原因","Cashier":"收银员","Opened":"已开启","Closed":"已关闭","Opening":"期初","Expected":"预期","Closing":"期末","Variance":"差额","Activity Log":"活动日志","Choose appearance":"选择外观","Light":"浅色","Dark":"深色","System":"跟随系统","Select an active branch first.":"请先选择一个启用的分店。","Admin or Owner access required.":"需要管理员或所有者权限。","Create products first":"请先创建商品","Product not found":"未找到商品","Invalid quantity":"数量无效","Invalid quantity / insufficient stock":"数量无效或库存不足","Enter a valid whole number":"请输入有效整数","No eligible paid sales":"没有符合条件的已付款销售记录","Invoice not found":"未找到发票","Sale processed successfully":"销售处理成功","Stock received successfully":"收货成功","Customer saved":"客户已保存","Supplier saved":"供应商已保存","Branch created":"分店已创建","Branch updated":"分店已更新","Branch activated":"分店已启用","Branch deactivated":"分店已停用","Username copied":"用户名已复制","Copy is not supported by this browser":"此浏览器不支持复制","Allow pop-ups to print barcode labels":"请允许弹出窗口以打印条码标签","Please choose an image file":"请选择图片文件","Image must be 8 MB or smaller":"图片大小不能超过 8 MB","Could not process image":"无法处理图片","Failed to save exchange rate":"保存汇率失败","Account is inactive. Contact Owner.":"账户已停用，请联系所有者。","Please select at least one branch.":"请至少选择一个分店。","Creating...":"正在创建…","User account created!":"用户账户已创建！","Failed to create account":"创建账户失败","User updated":"用户已更新","Only the Admin can change this business exchange rate":"只有管理员可以更改此业务汇率","Enter a valid exchange rate":"请输入有效汇率","Refresh activity":"刷新活动记录","Connected to Supabase Cloud":"已连接到 Supabase 云服务","Cloud Status":"云服务状态","Security Active":"安全保护已启用","Loading cloud data...":"正在加载云端数据…",
    "owner@example.com or staff username":"所有者邮箱或员工用户名",
    "Scan barcode or enter SKU & press Enter...":"扫描条码或输入 SKU 并按 Enter…",
    "Filter by product name or category...":"按商品名称或类别筛选…",
    "Cash (សាច់ប្រាក់)":"现金",
    "បានរក្សាទុក Order រង់ចាំ":"待处理订单已保存",
    "គ្មាន Order រង់ចាំទេ":"没有待处理订单",
    "បានបន្ត Order":"订单已恢复",
    "Owner មិនអាចចូលមើលទិន្នន័យ Branch របស់ Admin បានទេ":"所有者无法查看管理员的分店数据",
    "Owner មិនអាចមើល ឬប្រើទិន្នន័យអាជីវកម្ម/Branch របស់ Admin បានទេ។":"所有者无法查看或使用管理员的业务 / 分店数据。",
    "Owner មិនទាន់បើក Permission ឱ្យគណនីនេះទេ។ សូមទាក់ទង Owner។":"所有者尚未为此账户启用权限。请联系所有者。",
    "Owner មិនមានសិទ្ធិមើល ឬគ្រប់គ្រង Branch របស់ Admin ទេ។":"所有者无权查看或管理管理员的分店。",
    "គ្រប់គ្រងគណនី Owner / Admin / Staff និងសិទ្ធិតាមសាខា":"管理所有者、管理员和员工账户及分店权限",
    "បាន Copy Username ហើយ":"用户名已复制",
    "ចុចដើម្បី Copy Username":"点击复制用户名",
    "គ្រប់សាខាទាំងអស់ (All Branches)":"所有分店",
    "បានលុប Category ហើយ":"类别已删除",
    "សូមជ្រើស Category ជាមុន":"请先选择类别",
    "មិនអាចលុប Other បានទេ":"无法删除“其他”类别",
    "សូមដំណើរការ SQL Migration សម្រាប់ Finance Categories ជាមុន":"请先运行财务类别数据库迁移",
    "e.g. New delivery / Damaged items":"例如：新到货 / 商品损坏",
    "Date":"日期",
    "Total":"总计",
    "រក្សាទុកទំនិញជោគជ័យ!":"商品保存成功！",
    "បន្ថែមទៅកន្ត្រក":"加入购物车"
  };
  const EN_TO_KM = new Map(UI_TEXT_PAIRS);
  const KM_TO_EN = new Map(UI_TEXT_PAIRS.map(([en, km]) => [km, en]));
  const ZH_TO_EN = new Map(Object.entries(ZH_UI_TEXT).map(([source, chinese]) => [
    chinese,
    EN_TO_KM.has(source) ? source : (KM_TO_EN.get(source) || source)
  ]));
  const ZH_TO_KM = new Map(Object.entries(ZH_UI_TEXT).map(([source, chinese]) => [
    chinese,
    EN_TO_KM.get(source) || source
  ]));
  const UI_TRANSLATION_MAP = {
    km: new Map([...UI_TEXT_PAIRS, ...ZH_TO_KM]),
    en: new Map([...KM_TO_EN, ...ZH_TO_EN]),
    zh: new Map(UI_TEXT_PAIRS.flatMap(([en, km]) => [[en, ZH_UI_TEXT[en] || en], [km, ZH_UI_TEXT[en] || en]]))
  };
  function translateUiString(value) {
    const original = String(value ?? "");
    const trimmed = original.trim();
    if (!trimmed) return value;
    const dictionary = UI_TRANSLATION_MAP[lang] || UI_TRANSLATION_MAP.km;
    const exact = dictionary.get(trimmed);
    if (exact) return original.replace(trimmed, exact);
    const prefixes = lang === "km" ? [
      ["Enter product SKU or exact product name:", "សូមបញ្ចូល SKU ឬឈ្មោះមុខទំនិញឱ្យត្រឹមត្រូវ៖"],
      ["Enter invoice number:", "សូមបញ្ចូលលេខវិក្កយបត្រ៖"],
      ["Enter product SKU / barcode:", "សូមបញ្ចូល SKU / បាកូដទំនិញ៖"],
      ["Enter product SKU / barcode to count:", "សូមបញ្ចូល SKU / បាកូដទំនិញដើម្បីរាប់៖"],
      ["Transfer to branch:", "ផ្ទេរទៅសាខា៖"],
      ["Categories:", "បញ្ជីប្រភេទទំនិញ៖"],
      ["Manage \"", "គ្រប់គ្រងប្រភេទ \""],
      ["Physical counted quantity for ", "ចំនួនដែលរាប់បានសម្រាប់ "],
      ["Quantity to transfer (available ", "ចំនួនត្រូវផ្ទេរ (មានស្តុក "],
      ["Barcode: ", "បាកូដ៖ "],
      ["Customer name:", "ឈ្មោះអតិថិជន៖"],["Supplier name:", "ឈ្មោះអ្នកផ្គត់ផ្គង់៖"],["Phone:", "លេខទូរស័ព្ទ៖"],["Email:", "អ៊ីមែល៖"],["Address:", "អាសយដ្ឋាន៖"],["Note:", "កំណត់ចំណាំ៖"],["Reference number (optional):", "លេខយោង (មិនចាំបាច់)៖"],["Receive quantity:", "ចំនួនត្រូវទទួល៖"],["Unit cost (USD):", "តម្លៃដើមក្នុងមួយឯកតា (USD)៖"],["Supplier name (optional):", "ឈ្មោះអ្នកផ្គត់ផ្គង់ (មិនចាំបាច់)៖"],["Return reason:", "មូលហេតុនៃការបង្វិល៖"],["Refund method (cash / bank transfer):", "វិធីសងប្រាក់ (សាច់ប្រាក់ / ផ្ទេរប្រាក់)៖"],["Opening cash (USD):", "សាច់ប្រាក់ពេលបើកវេន (USD)៖"],["Counted closing cash (USD):", "សាច់ប្រាក់រាប់បានពេលបិទវេន (USD)៖"],["Return quantity for ", "ចំនួនត្រូវបង្វិលសម្រាប់ "]
    ] : [
      ["សូមបញ្ចូល SKU ឬឈ្មោះមុខទំនិញឱ្យត្រឹមត្រូវ៖", "Enter product SKU or exact product name:"],
      ["សូមបញ្ចូលលេខវិក្កយបត្រ៖", "Enter invoice number:"],
      ["សូមបញ្ចូល SKU / បាកូដទំនិញ៖", "Enter product SKU / barcode:"],
      ["សូមបញ្ចូល SKU / បាកូដទំនិញដើម្បីរាប់៖", "Enter product SKU / barcode to count:"],
      ["ផ្ទេរទៅសាខា៖", "Transfer to branch:"],
      ["បញ្ជីប្រភេទទំនិញ៖", "Categories:"],
      ["គ្រប់គ្រងប្រភេទ \"", "Manage \""],
      ["ចំនួនដែលរាប់បានសម្រាប់ ", "Physical counted quantity for "],
      ["ចំនួនត្រូវផ្ទេរ (មានស្តុក ", "Quantity to transfer (available "],
      ["បាកូដ៖ ", "Barcode: "]
    ];
    if (lang === "zh") {
      const zhPrefixes = [
        ["Enter product SKU or exact product name:", "请输入商品 SKU 或准确名称："],
        ["Enter invoice number:", "请输入发票号码："],
        ["Enter product SKU / barcode:", "请输入商品 SKU / 条码："],
        ["Enter product SKU / barcode to count:", "请输入要盘点的商品 SKU / 条码："],
        ["Transfer to branch:", "调拨至分店："],
        ["Categories:", "类别："],
        ["Manage \"", "管理类别“"],
        ["Physical counted quantity for ", "实盘数量："],
        ["Quantity to transfer (available ", "调拨数量（可用库存 "],
        ["Barcode: ", "条码："],
        ["Customer name:", "客户姓名："], ["Supplier name:", "供应商名称："], ["Phone:", "电话："], ["Email:", "邮箱："], ["Address:", "地址："], ["Note:", "备注："], ["Reference number (optional):", "参考编号（可选）："], ["Receive quantity:", "收货数量："], ["Unit cost (USD):", "单位成本（美元）："], ["Supplier name (optional):", "供应商名称（可选）："], ["Return reason:", "退货原因："], ["Refund method (cash / bank transfer):", "退款方式（现金 / 银行转账）："], ["Opening cash (USD):", "期初现金（美元）："], ["Counted closing cash (USD):", "实点期末现金（美元）："], ["Return quantity for ", "退货数量："]
      ];
      const match = zhPrefixes.find(([from]) => trimmed.startsWith(from));
      if (match) return original.replace(trimmed, match[1] + trimmed.slice(match[0].length));
    }
    const match = prefixes.find(([from]) => trimmed.startsWith(from));
    return match ? original.replace(trimmed, match[1] + trimmed.slice(match[0].length)) : value;
  }
  const nativePrompt = window.prompt.bind(window);
  const nativeConfirm = window.confirm.bind(window);
  window.prompt = (message, defaultValue) => nativePrompt(translateUiString(message), defaultValue);
  window.confirm = message => nativeConfirm(translateUiString(message));
  const UI_DATA_EXCLUSIONS = ".pos-product-card, .product-management-row, .product-category-heading span, .pos-category-heading, .cart-item-name, #receiptPrintArea tbody td:first-child, .staff-fullwidth-table tbody td:first-child, .data-table tbody td:first-child, .branch-card h3, .branch-box option, #branchSelect option, #pBranch option, #pCategory option, #financeCategory option, .category-permission-name, [data-preserve-translation]";
  function applyUiTranslations(root = document) {
    const dictionary = UI_TRANSLATION_MAP[lang] || UI_TRANSLATION_MAP.km;
    const isExcluded = node => !!node?.parentElement?.closest?.(UI_DATA_EXCLUSIONS);
    const translateValue = value => {
      const trimmed = String(value ?? "").trim();
      if (!trimmed) return value;
      const prefix = String(value).slice(0, String(value).indexOf(trimmed));
      const suffix = String(value).slice(String(value).indexOf(trimmed) + trimmed.length);
      const translated = translateUiString(value);
      return translated !== value ? translated : value;
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(node => {
      if (isExcluded(node)) return;
      const translated = translateValue(node.nodeValue);
      if (translated !== node.nodeValue) node.nodeValue = translated;
    });
    const elements = root.nodeType === 1 ? [root, ...root.querySelectorAll("*")] : [...root.querySelectorAll("*")];
    elements.forEach(el => {
      if (el.closest?.(UI_DATA_EXCLUSIONS)) return;
      ["placeholder", "title", "aria-label", "alt"].forEach(attr => {
        if (!el.hasAttribute(attr)) return;
        const current = el.getAttribute(attr);
        const translated = translateValue(current);
        if (translated !== current) el.setAttribute(attr, translated);
      });
    });
  }
  const uiTranslationObserver = new MutationObserver(records => {
    records.forEach(record => {
      record.addedNodes.forEach(node => {
        if (node.nodeType === 1) applyUiTranslations(node);
        else if (node.nodeType === 3 && !node.parentElement?.closest?.(UI_DATA_EXCLUSIONS)) {
          const dictionary = UI_TRANSLATION_MAP[lang] || UI_TRANSLATION_MAP.km;
          const current = node.nodeValue.trim();
          if (dictionary.has(current)) node.nodeValue = node.nodeValue.replace(current, dictionary.get(current));
        }
      });
      if (record.type === "attributes" && record.target?.nodeType === 1) applyUiTranslations(record.target);
    });
  });
  uiTranslationObserver.observe(document.documentElement, {
    childList: true, subtree: true, attributes: true, attributeFilter: ["placeholder", "title", "aria-label", "alt"]
  });


  function applyCurrency() {
    document.querySelectorAll("[data-currency]").forEach(button => {
      const selected = button.dataset.currency === displayCurrency;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", selected ? "true" : "false");
    });
    const step = displayCurrency === "KHR" ? "1" : "0.01";
    ["pCostUsd", "pPriceUsd", "pCostKhr", "pPriceKhr"].forEach(id => { if ($(id)) $(id).step = id.endsWith("Khr") ? "1" : "0.01"; });

  }

  function setDisplayCurrency(next) {
    if (!["USD", "KHR"].includes(next) || next === displayCurrency) return;
    displayCurrency = next;
    localStorage.setItem("yukk_pos_currency", displayCurrency);
    applyCurrency();
    if (profile) render();
  }

  let cloudConnectionState = "checking";
  function renderConnectionStatus() {
    const status = $("connectionStatus");
    if (!status) return;
    const key = cloudConnectionState === "online" ? "cloud_online" : cloudConnectionState === "offline" ? "cloud_offline" : cloudConnectionState === "unavailable" ? "cloud_unavailable" : "cloud_checking";
    status.innerHTML = svgIcon("circle-dot") + " " + (I18N[lang]?.[key] || I18N.en[key] || "Checking Cloud…");
    status.classList.toggle("is-online", cloudConnectionState === "online");
    status.classList.toggle("is-offline", cloudConnectionState !== "online");
    status.classList.toggle("is-checking", cloudConnectionState === "checking");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
  }
  async function checkCloudConnection() {
    if (!navigator.onLine) { cloudConnectionState = "offline"; renderConnectionStatus(); return; }
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) { cloudConnectionState = "unavailable"; renderConnectionStatus(); return; }
    cloudConnectionState = "checking"; renderConnectionStatus();
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetch(cfg.supabaseUrl.replace(/\/$/, "") + "/auth/v1/health", {
        method: "GET", cache: "no-store", signal: controller.signal,
        headers: { apikey: cfg.supabaseAnonKey }
      });
      cloudConnectionState = response.ok ? "online" : "unavailable";
    } catch (_) {
      cloudConnectionState = navigator.onLine ? "unavailable" : "offline";
    } finally {
      window.clearTimeout(timeout);
      renderConnectionStatus();
    }
  }

  function applyLanguage(newLang) {
    lang = newLang;
    document.documentElement.lang = lang;
    localStorage.setItem("yukk_pos_lang", lang);
    document.querySelectorAll("[data-i18n]").forEach(el => {
      const k = el.getAttribute("data-i18n");
      if (I18N[lang]?.[k]) el.textContent = I18N[lang][k];
    });
    document.querySelectorAll(".language-picker [data-lang]").forEach(btn => {
      const selected = btn.dataset.lang === lang;
      btn.classList.toggle("active", selected);
      btn.setAttribute("aria-pressed", selected ? "true" : "false");
    });
    document.querySelectorAll("[data-language-label]").forEach(label => {
      label.textContent = ({ km: "ខ្មែរ", en: "English", zh: "中文" })[lang] || "ខ្មែរ";
    });
    document.querySelectorAll(".language-picker > summary").forEach(summary => {
      summary.setAttribute("aria-label", ({ km: "ជ្រើសរើសភាសា", en: "Choose language", zh: "选择语言" })[lang] || "Choose language");
    });
    document.querySelectorAll(".language-picker").forEach(picker => { picker.open = false; });
    applyCurrency();
    renderConnectionStatus();
    document.documentElement.lang = lang;
    applyUiTranslations(document);
    if (profile) {
      updatePageHeader();
      render();
    }
  }

  // Role Helpers
  function isOwner() { return profile?.role === "owner"; }
  function isAdminOrOwner() { return profile?.role === "owner" || profile?.role === "admin"; }

  // Native YUKK POS prompt dialog. Keeps input flows inside the app instead of browser chrome.
  async function yukkPrompt(message, defaultValue = "") {
    if (document.querySelector("dialog.yukk-prompt-dialog[open]")) return null;
    const dialog = document.createElement("dialog");
    dialog.className = "yukk-prompt-dialog";
    dialog.setAttribute("aria-labelledby", "yukkPromptTitle");
    const form = document.createElement("form");
    form.className = "yukk-prompt-form";
    form.noValidate = true;
    const title = document.createElement("h2");
    title.id = "yukkPromptTitle";
    title.textContent = lang === "km" ? "បញ្ចូលព័ត៌មាន" : lang === "zh" ? "输入信息" : "Enter information";
    const description = document.createElement("p");
    description.className = "yukk-prompt-message";
    description.textContent = translateUiString(message);
    const input = document.createElement("input");
    const promptText = String(message ?? "");
    input.type = /password/i.test(promptText) ? "password" : "text";
    input.value = defaultValue == null ? "" : String(defaultValue);
    input.autocomplete = input.type === "password" ? "new-password" : "off";
    input.setAttribute("aria-label", promptText.slice(0, 120) || "Input");
    if (/quantity|cash|cost|counted quantity|exchange rate/i.test(promptText)) {
      input.inputMode = "decimal";
      input.type = "number";
      input.step = "any";
      input.min = "0";
    }
    const actions = document.createElement("div");
    actions.className = "yukk-prompt-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn ghost";
    cancel.textContent = t("cancel");
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "btn primary";
    submit.textContent = lang === "km" ? "បន្ត" : lang === "zh" ? "继续" : "Continue";
    actions.append(cancel, submit);
    form.append(title, description, input, actions);
    dialog.append(form);
    document.body.append(dialog);
    return new Promise(resolve => {
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        dialog.close();
        dialog.remove();
        resolve(value);
      };
      cancel.addEventListener("click", () => finish(null));
      form.addEventListener("submit", event => {
        event.preventDefault();
        finish(input.value);
      });
      dialog.addEventListener("cancel", event => {
        event.preventDefault();
        finish(null);
      });
      dialog.addEventListener("click", event => {
        if (event.target === dialog) finish(null);
      });
      dialog.showModal();
      requestAnimationFrame(() => input.focus());
    });
  }

  // Native YUKK POS confirmation dialog for destructive and state-changing actions.
  async function yukkConfirm(message) {
    if (document.querySelector("dialog.yukk-prompt-dialog[open]")) return false;
    const dialog = document.createElement("dialog");
    dialog.className = "yukk-prompt-dialog";
    dialog.setAttribute("aria-labelledby", "yukkConfirmTitle");
    const form = document.createElement("form");
    form.className = "yukk-prompt-form";
    const title = document.createElement("h2");
    title.id = "yukkConfirmTitle";
    title.textContent = lang === "km" ? "បញ្ជាក់សកម្មភាព" : lang === "zh" ? "确认操作" : "Confirm action";
    const description = document.createElement("p");
    description.className = "yukk-prompt-message";
    description.textContent = translateUiString(message);
    const actions = document.createElement("div");
    actions.className = "yukk-prompt-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn ghost";
    cancel.textContent = t("cancel");
    const approve = document.createElement("button");
    approve.type = "submit";
    const destructive = /delete|permanently|void|deactivate|លុប|បោះបង់|បិទដំណើរការ/i.test(String(message));
    approve.className = destructive ? "btn danger" : "btn primary";
    approve.textContent = lang === "km" ? "បញ្ជាក់" : lang === "zh" ? "确认" : "Confirm";
    actions.append(cancel, approve);
    form.append(title, description, actions);
    dialog.append(form);
    document.body.append(dialog);
    return new Promise(resolve => {
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        dialog.close();
        dialog.remove();
        resolve(value);
      };
      cancel.addEventListener("click", () => finish(false));
      form.addEventListener("submit", event => {
        event.preventDefault();
        finish(true);
      });
      dialog.addEventListener("cancel", event => {
        event.preventDefault();
        finish(false);
      });
      dialog.addEventListener("click", event => {
        if (event.target === dialog) finish(false);
      });
      dialog.showModal();
      requestAnimationFrame(() => (destructive ? cancel : approve).focus());
    });
  }

  function toast(message, status = "success") {
    const el = $("toast");
    el.dataset.status = status === "error" ? "error" : "success";
    el.textContent = translateUiString(message);
    if (typeof el.showPopover === "function") {
      try { if (!el.matches(":popover-open")) el.showPopover(); } catch (error) { console.warn("Toast popover unavailable:", error); }
    } else {
      const activeDialog = [...document.querySelectorAll("dialog[open]")].pop();
      if (activeDialog && !activeDialog.contains(el)) activeDialog.appendChild(el);
    }
    el.classList.add("show");
    clearTimeout(el._toastTimer);
    el._toastTimer = setTimeout(() => {
      el.classList.remove("show");
      if (typeof el.hidePopover === "function") {
        try { if (el.matches(":popover-open")) el.hidePopover(); } catch (error) { console.warn("Toast popover close failed:", error); }
      } else if (el.parentElement !== document.body) {
        document.body.appendChild(el);
      }
    }, 5000);
  }

  function fail(error) {
    console.error(error);
    toast(error?.message || (lang === "km" ? "មានបញ្ហា សូមព្យាយាមម្ដងទៀត" : "An error occurred"), "error");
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
    const isAiGenerated = $("pImage").dataset.imageSource === "ai" && file.type === "image/png";
    let blob, extension, contentType;
    if (isAiGenerated) {
      // Preserve the transparent rounded corners created during AI image normalization.
      blob = file;
      extension = "png";
      contentType = "image/png";
    } else {
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      const sx = Math.floor((image.naturalWidth - side) / 2), sy = Math.floor((image.naturalHeight - side) / 2);
      const canvas = document.createElement("canvas"); canvas.width = 800; canvas.height = 800;
      canvas.getContext("2d").drawImage(image, sx, sy, side, side, 0, 0, 800, 800);
      blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.88));
      extension = "jpg";
      contentType = "image/jpeg";
    }
    URL.revokeObjectURL(image.src);
    if (!blob) throw new Error("Could not process image");
    const path = `${productId}/${Date.now()}.${extension}`;
    const { error: uploadError } = await cloud.storage.from("product-images").upload(path, blob, { contentType, upsert: true });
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
    held.unshift({ id: crypto.randomUUID(), created_at: new Date().toISOString(), cart: cart.map(x => ({...x})), discount: discountAmount, discountPercent });
    localStorage.setItem(heldOrdersKey(), JSON.stringify(held.slice(0, 30)));
    cart = []; discountAmount = 0; discountPercent = 0; drawCart();
    toast(lang === "km" ? "បានរក្សាទុក Order រង់ចាំ" : "Order held");
  }

  function resumeHeldOrder() {
    const held = getHeldOrders();
    if (!held.length) return toast(lang === "km" ? "គ្មាន Order រង់ចាំទេ" : "No held orders");
    const item = held.shift();
    localStorage.setItem(heldOrdersKey(), JSON.stringify(held));
    cart = item.cart || [];
    const subtotal = cart.reduce((sum, line) => { const product = products.find(p => p.id === line.id); return sum + (product ? priceOf(product) * line.quantity : 0); }, 0);
    discountPercent = Number.isFinite(Number(item.discountPercent)) ? Math.max(0, Math.min(100, Number(item.discountPercent))) : (subtotal > 0 ? Math.max(0, Math.min(100, Number(item.discount || 0) / subtotal * 100)) : 0);
    discountAmount = subtotal * discountPercent / 100;
    drawCart();
    toast(lang === "km" ? "បានបន្ត Order" : "Order resumed");
  }

  // Data Loading with Branch Security Enforcement
  async function loadCore() {
    const [bRes, ubRes] = await Promise.all([
      cloud.from("branches").select("id,name,address,phone,is_active,created_at").order("created_at", { ascending: true }).order("id", { ascending: true }),
      cloud.from("user_branches").select("branch_id").eq("user_id", profile.id)
    ]);
    for (const r of [bRes, ubRes]) {
      if (r.error) throw r.error;
    }

    allBranches = bRes.data || [];
    userBranchIds = (ubRes.data || []).map(x => x.branch_id);

    // Branch access is tenant-scoped: Admin sees only owned branches,
    // Staff sees only assigned branches, and Owner sees no Admin branches.
    branches = allBranches.filter(b => b.is_active && userBranchIds.includes(b.id)).sort((a, b) => {
      const createdA = Date.parse(a.created_at || 0) || 0;
      const createdB = Date.parse(b.created_at || 0) || 0;
      return createdA - createdB || String(a.id).localeCompare(String(b.id));
    });

    const allowedBranchIds = branches.map(b => b.id);
    if (allowedBranchIds.length === 0) {
      currentBranch = null;
      $("branchSelect").innerHTML = "";
      products = []; inventory = []; sales = []; expenseRecords = []; financeCategories = []; financeCategoryTableReady = false;
      return;
    }
    // Cost columns are intentionally excluded from direct table reads.
    // Finance-authorized users load them through permission-checked RPCs below.
    const productColumns = "id,name,sku,category,selling_price,selling_price_usd,selling_price_khr,min_stock,is_active,image_path,image_url";
    const inventoryProductColumns = "name,sku,selling_price,selling_price_usd,selling_price_khr,min_stock";
    const [pRes, iRes, sRes, mRes, eRes, cRes] = await Promise.all([
      cloud.from("products").select(productColumns).order("name"),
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
        : Promise.resolve({ data: [], error: null }),
      allowedBranchIds.length && (hasPermission("reports.view") || hasPermission("finance.view") || hasPermission("finance.manage"))
        ? cloud.from("finance_categories").select("id,branch_id,name").in("branch_id", allowedBranchIds).order("name")
        : Promise.resolve({ data: [], error: null })
    ]);
    for (const r of [pRes, iRes, sRes]) {
      if (r.error) throw r.error;
    }

    let productCostRows = [];
    if (hasPermission("finance.view") && (pRes.data || []).length) {
      const { data, error } = await cloud.rpc("yukk_get_product_costs", {
        p_product_ids: pRes.data.map(product => product.id)
      });
      if (error) throw error;
      productCostRows = data || [];
    }
    const productCostById = new Map(productCostRows.map(row => [row.product_id, row]));
    products = (pRes.data || []).map(product => {
      const cost = productCostById.get(product.id);
      return cost ? { ...product, cost_price: cost.cost_price, cost_price_usd: cost.cost_price_usd, cost_price_khr: cost.cost_price_khr } : product;
    });
    inventory = (iRes.data || []).map(row => {
      const cost = productCostById.get(row.product_id);
      return cost && row.products
        ? { ...row, products: { ...row.products, cost_price: cost.cost_price, cost_price_usd: cost.cost_price_usd, cost_price_khr: cost.cost_price_khr } }
        : row;
    });
    sales = sRes.data || [];
    stockMovements = mRes.error ? [] : (mRes.data || []);
    expenseRecords = eRes.error ? [] : (eRes.data || []);
    financeCategoryTableReady = !cRes.error;
    financeCategories = cRes.error ? [] : (cRes.data || []);

    if (!currentBranch || !branches.some(x => x.id === currentBranch)) {
      currentBranch = branches[0]?.id || null;
    }

    $("branchSelect").innerHTML = branches.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
    $("branchSelect").value = currentBranch || "";
    $("currentBranchLabel").textContent = branchName(currentBranch) || (lang === "km" ? "ជ្រើសរើសសាខា" : "Select branch");
    $("currentBranchMenu").innerHTML = branches.map(branch => `
      <button type="button" class="current-branch-option ${branch.id === currentBranch ? "active" : ""}" role="option" aria-selected="${branch.id === currentBranch}" data-current-branch="${branch.id}">
        <span class="current-branch-option-icon">${svgIcon("branch")}</span><span>${esc(branch.name)}</span>${branch.id === currentBranch ? `<span class="current-branch-check" aria-hidden="true">${svgIcon("check")}</span>` : ""}
      </button>`).join("") || '<div class="current-branch-empty">No branches available</div>';
    $("currentBranchTrigger").disabled = branches.length <= 1;
    $("currentBranchTrigger").setAttribute("aria-expanded", "false");
    $("currentBranchMenu").hidden = true;
  }

  async function loadSaleItems() {
    if (!sales.length) { saleItems = []; return; }
    const ids = sales.map(s => s.id);
    const { data, error } = await cloud.from("sale_items")
      .select("id,sale_id,product_id,product_name,quantity,unit_price")
      .in("sale_id", ids);
    if (error) throw error;
    saleItems = data || [];
    if (hasPermission("finance.view") && saleItems.length) {
      const saleIds = [...new Set(saleItems.map(item => item.sale_id))];
      const { data: costRows, error: costError } = await cloud.rpc("yukk_get_sale_item_costs", {
        p_sale_ids: saleIds
      });
      if (costError) throw costError;
      const costByItemId = new Map((costRows || []).map(row => [row.sale_item_id, Number(row.unit_cost || 0)]));
      saleItems = saleItems.map(item => ({ ...item, unit_cost: costByItemId.get(item.id) ?? 0 }));
    }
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
      // Retain Admin branch memberships for Staff Details branch assignment.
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

  function stat(label, value, icon, foot, extraClass = "") {
    return `<div class="stat-card ${extraClass}"><div class="stat-top"><span>${label}</span><span class="stat-icon">${svgIcon(icon)}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></div>`;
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
      settings: t("nav_settings"), "pwa-explore": lang === "km" ? "ស្វែងរក" : "Explore", customers:"Customers", suppliers:"Suppliers", purchases:"Purchases", returns:"Sales Returns", shifts:"Cashier Shifts"
    };
    $("pageTitle").textContent = titles[page] || "Dashboard";
  }

  const PAGE_PERMISSION = { dashboard:"dashboard.view", pos:"pos.use", products:"products.view", inventory:"inventory.view", sales:"sales.view", reports:"reports.view", branches:"branches.manage", staff:"staff.manage", settings:"settings.manage", customers:"customers.view", suppliers:"suppliers.view", purchases:"purchases.view", returns:"returns.view", shifts:"shifts.view" };

  function syncAppNavigation() {
    const isPwa = document.documentElement.classList.contains("yukk-pwa-app");
    document.querySelectorAll("#pwaTabbar [data-app-page]").forEach(tab => {
      const key = tab.dataset.appPage;
      const source = document.querySelector(`#mainNav [data-page="${key}"]`);
      tab.hidden = key === "pwa-explore"
        ? (!isPwa || (!isOwner() && !myPermissionsLoaded))
        : (!source || source.hidden);
      tab.classList.toggle("active", key === page);
      tab.setAttribute("aria-current", key === page ? "page" : "false");
    });
  }

  function syncNavigation() {
    const navItems = Array.from(document.querySelectorAll("#mainNav .nav-link"));
    // Do not treat an unfinished permission request as an account with zero access.
    if (!isOwner() && !myPermissionsLoaded) {
      navItems.forEach(el => {
        el.hidden = true;
        el.setAttribute("aria-hidden", "true");
        el.classList.add("hidden");
      });
      updatePageHeader();
      syncAppNavigation();
      return;
    }
    const staffNavLabel = document.querySelector('#mainNav [data-page="staff"] [data-i18n="nav_staff"], #mainNav [data-page="staff"] [data-i18n="nav_admin_management"]');
    if (staffNavLabel) staffNavLabel.dataset.i18n = isOwner() ? "nav_admin_management" : "nav_staff";
    navItems.forEach(el => {
      const key = PAGE_PERMISSION[el.dataset.page];
      const allowed = Boolean(key && (!isOwner() || OWNER_PAGES.has(el.dataset.page)) && hasPermission(key));
      el.hidden = !allowed;
      el.setAttribute("aria-hidden", allowed ? "false" : "true");
      el.classList.toggle("hidden", !allowed);
    });
    $("branchSelect")?.closest(".branch-box")?.classList.toggle("hidden", isOwner());
    const activeAllowed = (document.documentElement.classList.contains("yukk-pwa-app") && page === "pwa-explore") || Boolean(PAGE_PERMISSION[page] && (!isOwner() || OWNER_PAGES.has(page)) && hasPermission(PAGE_PERMISSION[page]));
    if (!activeAllowed) {
      const firstAllowed = navItems.find(el => !el.hidden);
      page = firstAllowed?.dataset.page || "no-access";
    }
    navItems.forEach(el => el.classList.toggle("active", el.dataset.page === page));
    updatePageHeader();
    syncAppNavigation();
  }
  function setPage(next) {
    if (isOwner() && !(document.documentElement.classList.contains("yukk-pwa-app") && next === "pwa-explore") && !OWNER_PAGES.has(next)) return toast(lang === "km" ? "Owner មិនអាចចូលមើលទិន្នន័យ Branch របស់ Admin បានទេ" : "Owner cannot access Admin business pages");
    if (PAGE_PERMISSION[next] && !hasPermission(PAGE_PERMISSION[next])) return toast(lang === "km" ? "អ្នកមិនមានសិទ្ធិប្រើមុខងារនេះទេ" : "You do not have permission to access this page");
    if (next !== "pos") posCurrentView = "products";
    page = next;
    document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.page === page));
    updatePageHeader();
    syncAppNavigation();
    $("sidebar").classList.remove("open");
    render();
  }

  function render() {
    const root = $("pageContent");
    root.dataset.page = page;
    // Permission state is unknown until Supabase returns the signed-in user's rows.
    // Keep the app in a neutral loading state instead of showing a false no-access alert.
    if (!isOwner() && !myPermissionsLoaded) {
      root.innerHTML = `<div class="notice" role="status" aria-live="polite">${lang === "km" ? "កំពុងផ្ទុកសិទ្ធិប្រើប្រាស់..." : "Loading account permissions..."}</div>`;
      return;
    }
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
    if (isOwner() && !(document.documentElement.classList.contains("yukk-pwa-app") && page === "pwa-explore") && !OWNER_PAGES.has(page)) { root.innerHTML = `<div class="notice">${lang === "km" ? "Owner មិនអាចមើល ឬប្រើទិន្នន័យអាជីវកម្ម/Branch របស់ Admin បានទេ។" : "Owner cannot view or use Admin business or branch data."}</div>`; return; }
    if (page === "no-access") { root.innerHTML = `<div class="notice">${lang === "km" ? "Owner មិនទាន់បើក Permission ឱ្យគណនីនេះទេ។ សូមទាក់ទង Owner។" : "No permissions have been enabled for this account. Please contact the Owner."}</div>`; return; }
    if (pagePermission[page] && !hasPermission(pagePermission[page])) { root.innerHTML = `<div class="notice">${lang === "km" ? "អ្នកមិនមានសិទ្ធិប្រើមុខងារនេះទេ" : "You do not have permission to access this page."}</div>`; return; }
    if (document.documentElement.classList.contains("yukk-pwa-app") && page === "pwa-explore") pwaExplorePage(root);
    else (pages[page] || dashboardPage)(root);

    // Page-level title headers are intentionally omitted across all screens.

    // Add semantic labels to every data table so mobile layouts can render each row as a readable card.
    root.querySelectorAll(".data-table").forEach(table => {
      const headerRow = table.tHead?.rows?.[table.tHead.rows.length - 1];
      const labels = Array.from(headerRow?.cells || []).map(cell => cell.textContent.replace(/\s+/g, " ").trim());
      Array.from(table.tBodies || []).forEach(body => Array.from(body.rows).forEach(row => {
        Array.from(row.cells).forEach((cell, index) => {
          if (cell.tagName === "TD" && !cell.hasAttribute("colspan") && !cell.dataset.label) {
            cell.dataset.label = labels[index] || "";
          }
        });
      }));
    });
    applyUiTranslations(root);
  }

  // 1. DASHBOARD PAGE
  function dashboardPage(root) {
    if (isOwner()) {
      const admins = staffList.filter(user => user.role === "admin");
      if (document.documentElement.classList.contains("yukk-pwa-app")) {
        root.innerHTML = `<div class="pwa-home">
          <section class="pwa-home-welcome"><div><span class="pwa-overline">SYSTEM ADMINISTRATION</span><h2>${lang === "km" ? "សូមស្វាគមន៍ 👋" : "Welcome, Owner."}</h2><p>${lang === "km" ? "គ្រប់គ្រងគណនី Admin របស់អ្នក" : "Manage your YUKK POS platform."}</p></div></section>
          <section class="pwa-revenue-card"><div class="pwa-card-topline"><span>ADMIN ACCOUNTS</span><span class="pwa-live-indicator"><i></i>SECURE ACCESS</span></div><strong>${admins.length}</strong><small>${lang === "km" ? "គណនី Admin សរុប" : "Total Admin accounts"}</small><div class="pwa-revenue-metrics"><div><b>${admins.filter(user => user.is_active).length}</b><span>${lang === "km" ? "សកម្ម" : "Active"}</span></div><div><b>${admins.filter(user => !user.is_active).length}</b><span>${lang === "km" ? "អសកម្ម" : "Inactive"}</span></div><div><b>1</b><span>${lang === "km" ? "Owner" : "Owner"}</span></div></div></section>
          <section class="pwa-start-section"><div class="pwa-section-heading"><div><span class="pwa-overline">ADMINISTRATION</span><h3>${lang === "km" ? "គ្រប់គ្រងប្រព័ន្ធ" : "System Management"}</h3></div></div><button type="button" class="pwa-primary-action" data-pwa-go="staff"><span class="pwa-action-symbol">${svgIcon("shield")}</span><span><b>${lang === "km" ? "គ្រប់គ្រង Admin" : "Manage Admins"}</b><small>${lang === "km" ? "បង្កើត និងគ្រប់គ្រងគណនី Admin" : "Create and manage Admin accounts"}</small></span>${svgIcon("chevron-right")}</button></section>
          <section class="panel"><h2>${lang === "km" ? "សិទ្ធិ និងសុវត្ថិភាព" : "Access & Security"}</h2><p class="muted">${lang === "km" ? "Owner គ្រប់គ្រងតែគណនី Admin ប៉ុណ្ណោះ។ Staff និង Branch របស់ Admin នីមួយៗត្រូវបានបំបែកដាច់ដោយឡែក។" : "Owner manages Admin accounts only. Each Admin manages their own staff and branches."}</p></section>
        </div>`;
        root.querySelector('[data-pwa-go="staff"]')?.addEventListener("click", () => setPage("staff"));
      } else {
        root.innerHTML = `<div class="stats-grid">${stat(lang === "km" ? "ចំនួន Admin" : "Admin Accounts", admins.length, "users", "Business accounts")}${stat(lang === "km" ? "Admin សកម្ម" : "Active Admins", admins.filter(user => user.is_active).length, "shield", "Currently active")}${stat(lang === "km" ? "សិទ្ធិគ្រប់គ្រង" : "Access Scope", lang === "km" ? "Admin ប៉ុណ្ណោះ" : "Admins only", "shield", "Staff is managed by each Admin")}</div><div class="panel"><h2>${lang === "km" ? "ការគ្រប់គ្រងប្រព័ន្ធ" : "System Administration"}</h2><p class="muted">${lang === "km" ? "Owner អាចគ្រប់គ្រងតែគណនី Admin ប៉ុណ្ណោះ។ Staff និង Branch របស់ Admin នីមួយៗត្រូវបានបំបែកដាច់ដោយឡែក។" : "Owner manages Admin accounts only. Each Admin exclusively manages their own Staff and branches."}</p><button class="btn primary" id="ownerOpenStaff">${lang === "km" ? "គ្រប់គ្រង Admin" : "Manage Admins"}</button></div>`;
        $("ownerOpenStaff").onclick = () => setPage("staff");
      }
      return;
    }
    const inv = branchInventory();
    const daySales = sales.filter(s => s.branch_id === currentBranch
      && localDateKey(s.created_at) === today()
      && s.payment_status !== "void");
    const paidDaySales = daySales.filter(s => s.payment_status === "paid");
    const revenue = paidDaySales
      .filter(s => (s.currency || "USD") === displayCurrency)
      .reduce((total, sale) => total + Number(sale.total || 0), 0);
    const low = inv.filter(x => Number(x.quantity) > 0 && Number(x.quantity) <= Number(x.products?.min_stock || 0)).length;
    const out = inv.filter(x => Number(x.quantity) <= 0).length;
    const canViewSales = hasPermission("sales.view");
    const canUsePos = hasPermission("pos.use");
    const canViewProducts = hasPermission("products.view");
    const canViewInventory = hasPermission("inventory.view");

    if (document.documentElement.classList.contains("yukk-pwa-app")) {
      const pwaRecentSales = canViewSales ? sales.filter(s => s.branch_id === currentBranch).slice(0, 4) : [];
      const pwaLowStock = canViewInventory ? inv.filter(x => Number(x.quantity) <= Number(x.products?.min_stock || 0)) : [];
      const canOpen = key => {
        const item = document.querySelector(`#mainNav [data-page="${key}"]`);
        return Boolean(item && !item.hidden);
      };
      const shortcuts = [
        { page:"pos", icon:"basket", title:lang === "km" ? "លក់ថ្មី" : "New Sale", desc:lang === "km" ? "ចាប់ផ្តើមការលក់" : "Start checkout", primary:true },
        { page:"products", icon:"box", title:lang === "km" ? "មុខទំនិញ" : "Products", desc:lang === "km" ? "គ្រប់គ្រងមុខទំនិញ" : "Product catalog" },
        { page:"customers", icon:"branch", title:lang === "km" ? "អតិថិជន" : "Customers", desc:lang === "km" ? "គ្រប់គ្រងអតិថិជន" : "Customer directory" },
        { page:"sales", icon:"receipt", title:lang === "km" ? "ប្រវត្តិលក់" : "Sales History", desc:lang === "km" ? "មើលប្រតិបត្តិការ" : "Review transactions" },
        { page:"inventory", icon:"box", title:lang === "km" ? "ស្តុក" : "Inventory", desc:lang === "km" ? "ត្រួតពិនិត្យស្តុក" : "Stock control" },
        { page:"reports", icon:"trend", title:lang === "km" ? "របាយការណ៍" : "Reports", desc:lang === "km" ? "វិភាគអាជីវកម្ម" : "Business analytics" },
        { page:"purchases", icon:"cart", title:lang === "km" ? "ការទិញចូល" : "Purchases", desc:lang === "km" ? "គ្រប់គ្រងការទិញ" : "Supplier purchases" },
        { page:"suppliers", icon:"store", title:lang === "km" ? "អ្នកផ្គត់ផ្គង់" : "Suppliers", desc:lang === "km" ? "បញ្ជីអ្នកផ្គត់ផ្គង់" : "Supplier directory" },
        { page:"returns", icon:"refresh", title:lang === "km" ? "ការបង្វិលទំនិញ" : "Returns", desc:lang === "km" ? "គ្រប់គ្រងការបង្វិល" : "Sales returns" },
        { page:"shifts", icon:"refresh", title:lang === "km" ? "វេនអ្នកគិតលុយ" : "Cashier Shifts", desc:lang === "km" ? "គ្រប់គ្រងវេន" : "Cashier sessions" }
      ].filter(item => canOpen(item.page));
      root.innerHTML = `
        <div class="pwa-home">
          <section class="pwa-home-welcome">
            <div><span class="pwa-overline">${lang === "km" ? "មជ្ឈមណ្ឌលប្រតិបត្តិការ" : "DAILY OPERATIONS"}</span><h2>${lang === "km" ? "សូមស្វាគមន៍ 👋" : "Let's get to work."}</h2><p>${lang === "km" ? "គ្រប់គ្រងអាជីវកម្មរបស់អ្នកនៅកន្លែងតែមួយ" : "Everything you need to run your business."}</p></div>
            <span class="pwa-branch-chip">${esc(branchName())}</span>
          </section>
          <section class="pwa-revenue-card">
            <div class="pwa-card-topline"><span>${lang === "km" ? "ចំណូលថ្ងៃនេះ" : "TODAY'S REVENUE"}</span><span class="pwa-live-indicator"><i></i>${lang === "km" ? "ទិន្នន័យផ្ទាល់" : "LIVE DATA"}</span></div>
            <strong>${canViewSales ? formatMoney(revenue, displayCurrency) : "—"}</strong>
            <small>${lang === "km" ? "សរុបប្រតិបត្តិការដែលបានបង់ប្រាក់" : "Paid transactions · " + esc(branchName())}</small>
            <div class="pwa-revenue-metrics">
              <div><b>${canViewSales ? daySales.length : "—"}</b><span>${lang === "km" ? "ប្រតិបត្តិការ" : "Orders today"}</span></div>
              <div><b>${canViewProducts ? activeProducts().length : "—"}</b><span>${lang === "km" ? "មុខទំនិញសកម្ម" : "Active products"}</span></div>
              <div><b>${canViewInventory ? low : "—"}</b><span>${lang === "km" ? "ស្តុកជិតអស់" : "Low stock"}</span></div>
            </div>
          </section>
          <section class="pwa-start-section">
            <div class="pwa-section-heading"><div><span class="pwa-overline">${lang === "km" ? "ចាប់ផ្តើមលក់" : "GET STARTED"}</span><h3>${lang === "km" ? "អ្វីដែលអ្នកចង់ធ្វើ?" : "What would you like to do?"}</h3></div></div>
            <div class="pwa-primary-actions">
              ${canUsePos ? `<button type="button" class="pwa-primary-action" data-pwa-go="pos"><span class="pwa-action-symbol">${svgIcon("basket")}</span><span><b>${lang === "km" ? "លក់ថ្មី" : "New Sale"}</b><small>${lang === "km" ? "បើកផ្ទាំងគិតលុយ" : "Open POS checkout"}</small></span>${svgIcon("chevron-right")}</button>` : ""}
              ${canUsePos ? `<button type="button" class="pwa-secondary-action" data-pwa-scan><span class="pwa-action-symbol">${svgIcon("scan")}</span><span><b>${lang === "km" ? "ស្កេនបាកូដ" : "Scan Item"}</b><small>${lang === "km" ? "ស្វែងរកទំនិញរហ័ស" : "Find products quickly"}</small></span>${svgIcon("chevron-right")}</button>` : ""}
            </div>
          </section>
          <section class="pwa-work-section">
            <div class="pwa-section-heading"><div><span class="pwa-overline">${lang === "km" ? "មុខងារសំខាន់ៗ" : "YOUR WORKSPACE"}</span><h3>${lang === "km" ? "មុខងាររហ័ស" : "Quick Access"}</h3></div><button type="button" class="pwa-text-link" data-pwa-go="pwa-explore">${lang === "km" ? "មើលទាំងអស់" : "View all"} ${svgIcon("chevron-right")}</button></div>
            <div class="pwa-work-grid">${shortcuts.filter(item => item.page !== "pos").slice(0, 8).map(item => `<button type="button" class="pwa-work-item" data-pwa-go="${item.page}"><span class="pwa-work-icon">${svgIcon(item.icon)}</span><b>${item.title}</b><small>${item.desc}</small></button>`).join("")}</div>
          </section>
          ${canViewSales ? `<section class="panel pwa-recent-panel"><div class="section-row"><h2>${t("recent_tx")}</h2><button type="button" class="pwa-text-link" data-pwa-go="sales">${t("view_all")} ${svgIcon("chevron-right")}</button></div>${recentSales(pwaRecentSales)}</section>` : ""}
          ${canViewInventory ? `<section class="panel pwa-stock-panel"><div class="section-row"><h2>${t("inv_alerts")}</h2><span class="pwa-stock-count">${pwaLowStock.length}</span></div>${stockTable(pwaLowStock)}</section>` : ""}
        </div>`;
      root.querySelectorAll("[data-pwa-go]").forEach(button => button.addEventListener("click", () => setPage(button.dataset.pwaGo)));
      root.querySelector("[data-pwa-scan]")?.addEventListener("click", () => {
        setPage("pos");
        $("openPosScanner")?.click();
      });
      return;
    }


    root.innerHTML = `
      <div class="stats-grid dashboard-stats-grid">
        ${canViewSales ? stat(t("today_sales"), formatMoney(revenue, displayCurrency), "trend", esc(branchName()), "dashboard-stat-card dashboard-stat-today-sales") : ""}
        ${canViewSales ? stat(t("orders_today"), daySales.length, "cart", today(), "dashboard-stat-card dashboard-stat-orders") : ""}
        ${canViewProducts ? stat(t("active_products"), activeProducts().length, "box", "Catalog", "dashboard-stat-card dashboard-stat-products") : ""}
        ${stat(t("accessible_branches"), branches.length, "store", profile.role.toUpperCase(), "dashboard-stat-card dashboard-stat-branches")}
        ${canViewInventory ? stat(t("low_stock"), low, "alert", "Needs reorder", "dashboard-stat-card dashboard-stat-low-stock") : ""}
        ${canViewInventory ? stat(t("out_of_stock"), out, "ban", "Zero stock", "dashboard-stat-card dashboard-stat-out-of-stock") : ""}
      </div>
      <div class="panel dashboard-low-stock-panel" ${canViewInventory ? "" : "hidden"}>
        <div class="section-row"><h2>${t("inv_alerts")}</h2><div class="low-stock-panel-actions"><span class="muted">${esc(branchName())}</span></div></div>
        ${stockTable(canViewInventory ? inv.filter(x => Number(x.quantity) <= Number(x.products?.min_stock || 0)) : [])}
      </div>
      <div class="panel dashboard-recent-panel" ${canViewSales ? "" : "hidden"}>
        <div class="section-row"><h2>${t("recent_tx")}</h2><button class="btn ghost" data-go="sales" ${canViewSales ? "" : "hidden"}>${t("view_all")}</button></div>
        ${recentSales(canViewSales ? sales.filter(s => s.branch_id === currentBranch).slice(0, 6) : [])}
      </div>
    `;
    root.querySelector("[data-go]")?.addEventListener("click", () => setPage("sales"));
  }


  // PWA V13 Explore library. Every destination is sourced from the existing permission-filtered navigation.
  function pwaExplorePage(root) {
    const groups = [
      { key:"sales", title:lang === "km" ? "លក់ និងប្រតិបត្តិការ" : "Sales & Transactions", pages:["pos","sales","purchases","returns","shifts"] },
      { key:"catalog", title:lang === "km" ? "ទំនិញ និងស្តុក" : "Products & Inventory", pages:["products","inventory"] },
      { key:"people", title:lang === "km" ? "អតិថិជន និងក្រុមការងារ" : "People & Team", pages:["customers","suppliers","staff"] },
      { key:"business", title:lang === "km" ? "គ្រប់គ្រងអាជីវកម្ម" : "Business Management", pages:["reports","branches","settings"] }
    ];
    const allowed = new Map(Array.from(document.querySelectorAll("#mainNav .nav-link")).filter(item => !item.hidden).map(item => [item.dataset.page,item]));
    const cards = groups.map(group => {
      const items = group.pages.map(key => allowed.get(key)).filter(Boolean);
      if (!items.length) return "";
      return `<section class="pwa-explore-group" data-explore-group="${group.key}"><h3>${group.title}</h3><div class="pwa-explore-grid">${items.map(item => {
        const key = item.dataset.page;
        const label = item.querySelector("span:not(.nav-ico)")?.textContent?.trim() || item.textContent.trim();
        const icon = item.querySelector(".nav-ico")?.innerHTML || svgIcon("box");
        return `<button type="button" class="pwa-explore-card" data-explore-go="${key}" data-explore-search="${esc(label.toLowerCase())}"><span class="pwa-explore-icon">${icon}</span><span class="pwa-explore-copy"><b>${esc(label)}</b><small>${lang === "km" ? "បើកមុខងារ" : "Open workspace"}</small></span>${svgIcon("chevron-right")}</button>`;
      }).join("")}</div></section>`;
    }).join("");
    root.innerHTML = `<div class="pwa-explore"><div class="pwa-explore-intro"><span class="pwa-overline">${lang === "km" ? "បណ្ណាល័យមុខងារ" : "WORKSPACE LIBRARY"}</span><h2>${lang === "km" ? "ស្វែងរកមុខងារ" : "Explore tools"}</h2><p>${lang === "km" ? "មុខងារទាំងអស់ដែលគណនីរបស់អ្នកមានសិទ្ធិប្រើ" : "All tools available to your account."}</p></div><label class="pwa-explore-search"><span>${svgIcon("search")}</span><input id="pwaExploreSearch" type="search" placeholder="${lang === "km" ? "ស្វែងរកមុខងារ..." : "Search functions..."}" autocomplete="off"></label><div class="pwa-explore-filters" role="group" aria-label="Filter functions"><button type="button" class="active" data-explore-filter="all">${lang === "km" ? "ទាំងអស់" : "All"}</button>${groups.map(group => `<button type="button" data-explore-filter="${group.key}">${group.title}</button>`).join("")}</div><div class="pwa-explore-groups">${cards || `<div class="empty">${lang === "km" ? "មិនមានមុខងារដែលអាចប្រើបានទេ" : "No available tools."}</div>`}</div></div>`;
    let activeFilter = "all";
    const search = $("pwaExploreSearch");
    const applyFilter = () => {
      const query = search.value.trim().toLocaleLowerCase();
      root.querySelectorAll(".pwa-explore-group").forEach(group => {
        const groupMatch = activeFilter === "all" || group.dataset.exploreGroup === activeFilter;
        let visible = 0;
        group.querySelectorAll(".pwa-explore-card").forEach(card => {
          const show = groupMatch && (!query || card.dataset.exploreSearch.includes(query));
          card.hidden = !show;
          if (show) visible++;
        });
        group.hidden = visible === 0;
      });
    };
    search.addEventListener("input", applyFilter);
    root.querySelectorAll("[data-explore-filter]").forEach(button => button.addEventListener("click", () => {
      activeFilter = button.dataset.exploreFilter;
      root.querySelectorAll("[data-explore-filter]").forEach(item => item.classList.toggle("active", item === button));
      applyFilter();
    }));
    root.querySelectorAll("[data-explore-go]").forEach(button => button.addEventListener("click", () => setPage(button.dataset.exploreGo)));
  }

  function stockTable(rows) {
    return `<div class="table-wrap low-stock-table-wrap"><table class="data-table low-stock-table"><thead><tr><th>PRODUCT</th><th>BARCODE / SKU</th><th>STOCK</th><th>MIN</th><th>STATUS</th></tr></thead><tbody>${
      rows.map(x => `<tr><td><b>${esc(x.products?.name || "")}</b></td><td>${esc(x.products?.sku || "")}</td><td><b>${x.quantity}</b></td><td>${x.products?.min_stock ?? 0}</td><td>${Number(x.quantity) <= 0 ? '<span class="pill out">Out</span>' : '<span class="pill low">Low</span>'}</td></tr>`).join("") ||
      `<tr><td colspan="5" class="empty">${t("no_data")}</td></tr>`
    }</tbody></table></div>`;
  }

  function recentSales(rows) {
    return rows.map(s => `<div class="activity"><div><b>${esc(s.invoice_no)}</b><span class="muted">${new Date(s.created_at).toLocaleString()} · ${esc(s.payment_method)}</span></div><strong>${formatMoney(s.total, s.currency || "USD")}</strong></div>`).join("") || `<div class="empty">${t("no_data")}</div>`;
  }

  // 2. POS & BARCODE SCANNER PAGE
  function posPage(root) {
    root.innerHTML = `
      <div class="pos-layout">
        <div class="pos-products-view">
          <div class="barcode-bar">
            <input id="barcodeInput" placeholder="${lang === "km" ? "ស្កេនបាកូដ ឬវាយ SKU រួចចុច Enter..." : "Scan barcode or enter SKU & press Enter..."}" autofocus>
            <button type="button" class="btn outline" id="openPosScanner">${t("scan_btn")}</button>
          </div>
          <div class="toolbar pos-toolbar">
            <input id="posSearch" placeholder="${lang === "km" ? "ស្វែងរកឈ្មោះទំនិញ ឬប្រភេទ..." : "Filter by product name or category..."}">
            <button type="button" class="pos-cart-toggle" id="toggleCurrentOrder" aria-label="${lang === "km" ? "កន្ត្រក" : "Current Order"}" aria-expanded="false" title="${lang === "km" ? "កន្ត្រក" : "Current Order"}">
              ${svgIcon("basket")}
              <span class="pos-cart-count" id="posCartCount">0</span>
            </button>
          </div>
          <div id="posProducts" class="pos-category-list"></div>
        </div>

        <button type="button" class="pos-cart-floating" id="toggleCurrentOrderFloating" aria-label="${lang === "km" ? "កន្ត្រក" : "Current Order"}" title="${lang === "km" ? "កន្ត្រក" : "Current Order"}" hidden>
          ${svgIcon("basket")}
          <span class="pos-cart-count" id="posCartCountFloating">0</span>
        </button>

        <div class="panel cart-panel is-hidden">
          <div class="section-row pos-order-header">
            <button type="button" class="pos-back-products" id="backToProducts" aria-label="${lang === "km" ? "ត្រឡប់ទៅមុខទំនិញ" : "Back to Products"}" title="${lang === "km" ? "ត្រឡប់ទៅមុខទំនិញ" : "Back to Products"}">${svgIcon("arrow-left")}</button>
            <h2>${t("current_order")}</h2>
            <div class="row-actions">
              <button type="button" class="mini current-order-action hold" id="holdCart" aria-label="Hold order" title="Hold order">${svgIcon("pause")}</button>
              <button type="button" class="mini current-order-action resume" id="resumeCart" aria-label="Resume order" title="Resume order">${svgIcon("play")}</button>
              <button type="button" class="mini current-order-action clear" id="clearCart" aria-label="Clear order" title="Clear order">${svgIcon("trash")}</button>
              <div class="currency-toggle" id="currencyToggle" role="group" aria-label="Display currency">
                <button type="button" class="currency-btn" data-currency="KHR" aria-label="Show Khmer riel" aria-pressed="false">៛</button>
                <button type="button" class="currency-btn" data-currency="USD" aria-label="Show US dollars" aria-pressed="true">$</button>
              </div>
            </div>
          </div>
          <div class="pos-order-section-title">${lang === "km" ? "មុខទំនិញក្នុងការបញ្ជាទិញ" : "Order Items"}</div>
          <div id="cartLines"></div>
          <div class="pos-order-footer">
            <div class="pos-order-section-title pos-summary-title">${lang === "km" ? "សង្ខេបការបញ្ជាទិញ" : "Order Summary"}</div>
            ${posSettings.discount_enabled ? `<div class="discount-row discount-pos-row">
              <div class="discount-percent-control discount-pos-control">
                <button type="button" class="category-picker-trigger discount-pos-trigger" id="cartDiscountTrigger" aria-expanded="false" aria-haspopup="listbox">
                  <span>${Number(discountPercent) > 0 ? `${Number(discountPercent).toFixed(1)}%` : (lang === "km" ? "ជ្រើសរើសបញ្ចុះតម្លៃ" : "Select discount")}</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                </button>
                <div class="category-permission-popover discount-pos-popover" id="cartDiscountPopover" style="display:none" role="listbox" aria-label="Saved discount percentages">
                  <button type="button" class="category-permission-row discount-pos-option" data-discount-percent="0" role="option" aria-selected="${Number(discountPercent) === 0}"><span class="category-permission-name">${lang === "km" ? "មិនបញ្ចុះតម្លៃ" : "No discount"}</span></button>
                  ${(posSettings.discount_presets || []).map(value => `<button type="button" class="category-permission-row discount-pos-option" data-discount-percent="${Number(value)}" role="option" aria-selected="${Math.abs(Number(discountPercent) - Number(value)) < 0.001}"><span class="category-permission-name">${Number(value).toFixed(1)}%</span></button>`).join("") || `<div class="category-empty-state discount-pos-empty">${lang === "km" ? "មិនទាន់មាន Discount ដែលបានរក្សាទុកទេ" : "No saved discounts yet"}</div>`}
                </div>
              </div>
            </div>` : ""}
            <div id="cartTotals"></div>
            ${posSettings.customer_enabled && hasPermission("customers.view") ? `<label class="field-label" for="posCustomer">Customer (optional)</label><select id="posCustomer" style="width:100%"><option value="">Walk-in Customer</option></select>` : ""}
            <label class="field-label">${t("payment_method")}</label>
            <div class="pos-payment-methods" id="posPaymentMethods" role="group" aria-label="Payment Method">
              <button type="button" class="pos-payment-option payment-cash active" data-payment-method="cash" aria-pressed="true"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 9h.01M18 15h.01"/></svg><span>Cash</span></button>
              <button type="button" class="pos-payment-option payment-khqr" data-payment-method="khqr" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 14h2M14 18h2M18 18h2v2h-2z"/></svg><span>KHQR</span></button>
              <button type="button" class="pos-payment-option payment-aba" data-payment-method="aba payway" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h18L12 4 3 9Z"/><path d="M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18"/></svg><span>ABA PAYWAY</span></button>
              <button type="button" class="pos-payment-option payment-bank" data-payment-method="bank transfer" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h18L12 4 3 9Z"/><path d="M5 10v7M9 10v7M15 10v7M19 10v7M3 19h18M7 21h10"/></svg><span>Bank</span></button>
              <button type="button" class="pos-payment-option payment-card" data-payment-method="card" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></svg><span>Card</span></button>
            </div>
            <select id="payMethod" aria-hidden="true" tabindex="-1" style="display:none!important">
              <option value="cash">Cash (សាច់ប្រាក់)</option>
              <option value="khqr">KHQR / Bakong</option>
              <option value="aba payway">ABA PayWay</option>
              <option value="bank transfer">Bank Transfer</option>
              <option value="card">Card</option>
            </select>
            <button class="btn primary full" id="checkoutBtn">${t("complete_sale")}</button>
          </div>
        </div>
      </div>
    `;

    // Currency is scoped to Current Order; Owner accounts cannot open the POS page.
    applyCurrency();

    const posCategoryName = p => {
      const name = String(p.category || "").trim();
      return name && name.toLowerCase() !== "general" ? name : "Other";
    };
    const drawProducts = () => {
      const q = $("posSearch").value.trim().toLocaleLowerCase();
      const availableProducts = activeProducts();
      const categoryMap = new Map();
      availableProducts.forEach(product => {
        const category = posCategoryName(product);
        if (!categoryMap.has(category)) categoryMap.set(category, []);
        categoryMap.get(category).push(product);
      });
      const categories = [...categoryMap.keys()].sort((a, b) =>
        a.localeCompare(b, "en", { sensitivity: "base", numeric: true })
      );
      const sections = categories.map(category => {
        const matchingProducts = categoryMap.get(category).filter(product =>
          [product.name, product.sku, product.category].join(" ").toLocaleLowerCase().includes(q)
        );
        if (!matchingProducts.length) return "";
        return `
          <section class="pos-category-group">
            <h3 class="pos-category-heading">${esc(category)}</h3>
            <div class="product-grid pos-category-products">
              ${matchingProducts.map(product => {
                const stock = qty(product.id);
                return `
                  <article class="product-tile pos-product-card">
                    <span class="tile-image">${product.image_url ? `<img src="${esc(product.image_url)}" alt="${esc(product.name)}" loading="lazy">` : svgIcon("box")}</span>
                    <span class="tile-info">
                      <b>${esc(product.name)}</b>
                      <small>Barcode / SKU: ${esc(product.sku || "—")}</small>
                    </span>
                    <div class="pos-product-meta">
                      <strong class="pos-product-price">${product.selling_price_khr != null ? dualPrice(product.selling_price_usd ?? product.selling_price, product.selling_price_khr) : money(priceOf(product))}</strong>
                      <span class="pos-stock-line"><small>Stock</small><span class="pill ${stock <= 0 ? "out" : stock <= product.min_stock ? "low" : ""}">${stock}</span></span>
                    </div>
                    <button type="button" class="btn primary pos-add-cart" data-add="${product.id}" aria-label="${lang === "km" ? "បន្ថែមទៅកន្ត្រក" : "Add to Cart"}" title="${lang === "km" ? "បន្ថែមទៅកន្ត្រក" : "Add to Cart"}" ${stock <= 0 ? "disabled" : ""}>${svgIcon("cart")}</button>
                  </article>
                `;
              }).join("")}
            </div>
          </section>
        `;
      }).join("");
      $("posProducts").innerHTML = sections || `<div class="empty">${t("no_data")}</div>`;
    };

    if (currentBranch && posSettings.customer_enabled && hasPermission("customers.view")) { cloud.from("customers").select("id,name,phone").eq("branch_id",currentBranch).order("name").then(({data,error}) => { if (!error && $("posCustomer")) $("posCustomer").innerHTML = `<option value="">Walk-in Customer</option>` + (data||[]).map(c=>`<option value="${c.id}">${esc(c.name)}${c.phone ? " · "+esc(c.phone) : ""}</option>`).join(""); }); }
    // Fixed product density: 7 cards per row on computers; CSS switches to 2 on iPhone.
    $("posProducts").style.setProperty("--pos-card-columns", "7");
    drawProducts();
    // Coalesce rapid keystrokes so the product grid is rebuilt once after typing pauses.
    let posSearchRenderTimer = null;
    $("posSearch").oninput = () => {
      clearTimeout(posSearchRenderTimer);
      posSearchRenderTimer = setTimeout(drawProducts, 100);
    };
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
    let mainOrderToggleVisible = true;
    const setPosView = view => {
      const layout = document.querySelector(".pos-layout");
      const panel = document.querySelector(".cart-panel");
      const mobileOrderPage = window.matchMedia("(max-width: 680px)").matches;
      const showOrder = mobileOrderPage && view === "order";
      posCurrentView = showOrder ? "order" : "products";
      layout?.classList.toggle("current-order-page", showOrder);
      layout?.classList.toggle("current-order-open", showOrder);
      panel?.classList.toggle("is-hidden", mobileOrderPage && !showOrder);
      const backButton = $("backToProducts");
      if (backButton) backButton.hidden = !mobileOrderPage;
      $("toggleCurrentOrder").setAttribute("aria-expanded", String(showOrder));
      $("toggleCurrentOrder").setAttribute("aria-label", showOrder ? (lang === "km" ? "ត្រឡប់ទៅមុខទំនិញ" : "Back to Products") : (lang === "km" ? "កន្ត្រក" : "Current Order"));
      $("toggleCurrentOrder").setAttribute("title", showOrder ? (lang === "km" ? "ត្រឡប់ទៅមុខទំនិញ" : "Back to Products") : (lang === "km" ? "កន្ត្រក" : "Current Order"));
      $("toggleCurrentOrder").classList.toggle("active", showOrder);
      const floatingToggle = $("toggleCurrentOrderFloating");
      if (floatingToggle) {
        floatingToggle.hidden = mainOrderToggleVisible || showOrder;
        floatingToggle.setAttribute("aria-label", showOrder ? (lang === "km" ? "ត្រឡប់ទៅមុខទំនិញ" : "Back to Products") : (lang === "km" ? "កន្ត្រក" : "Current Order"));
        floatingToggle.setAttribute("title", showOrder ? (lang === "km" ? "ត្រឡប់ទៅមុខទំនិញ" : "Back to Products") : (lang === "km" ? "កន្ត្រក" : "Current Order"));
      }
      if (mobileOrderPage) {
        // iPhone Safari can retain the product-list scroll offset after the
        // products view is hidden. Reset the page scroller before showing the
        // full-screen Current Order panel so it always starts at the top.
        requestAnimationFrame(() => {
          window.scrollTo({ top: 0, left: 0, behavior: "auto" });
          const mainArea = document.querySelector("#appShell .main-area");
          const pageContent = document.querySelector("#appShell .page-content");
          if (mainArea) mainArea.scrollTop = 0;
          if (pageContent) pageContent.scrollTop = 0;
          if (showOrder && panel) panel.scrollIntoView({ behavior: "auto", block: "start" });
        });
      } else if (view === "order") {
        panel?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    };
    $("toggleCurrentOrder").onclick = () => setPosView("order");
    $("toggleCurrentOrderFloating").onclick = () => setPosView(posCurrentView === "order" ? "products" : "order");
    const mainOrderToggle = $("toggleCurrentOrder");
    const floatingOrderToggle = $("toggleCurrentOrderFloating");
    if ("IntersectionObserver" in window && mainOrderToggle && floatingOrderToggle) {
      const orderToggleObserver = new IntersectionObserver(entries => {
        mainOrderToggleVisible = Boolean(entries[0]?.isIntersecting);
        floatingOrderToggle.hidden = mainOrderToggleVisible || posCurrentView === "order";
      }, { threshold: 0.05 });
      orderToggleObserver.observe(mainOrderToggle);
    }
    $("backToProducts").onclick = () => setPosView("products");
    // Preserve the selected POS sub-page when currency changes and POS re-renders.
    setPosView(posCurrentView);

    $("posProducts").onclick = e => {
      const id = e.target.closest("[data-add]")?.dataset.add;
      if (id) addToCart(id);
    };

    const cartDiscountTrigger = $("cartDiscountTrigger");
    const cartDiscountPopover = $("cartDiscountPopover");
    if (cartDiscountTrigger && cartDiscountPopover) {
      const discountPopoverHome = cartDiscountPopover.parentElement;
      const closeCartDiscountMenu = () => {
        cartDiscountTrigger.setAttribute("aria-expanded", "false");
        cartDiscountPopover.style.setProperty("display", "none", "important");
        cartDiscountPopover.removeAttribute("data-floating");
        if (discountPopoverHome && cartDiscountPopover.parentElement !== discountPopoverHome) discountPopoverHome.appendChild(cartDiscountPopover);
      };
      cartDiscountTrigger.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        const opening = cartDiscountTrigger.getAttribute("aria-expanded") !== "true";
        closeCartDiscountMenu();
        if (!opening) return;
        document.body.appendChild(cartDiscountPopover);
        cartDiscountPopover.setAttribute("data-floating", "true");
        const triggerRect = cartDiscountTrigger.getBoundingClientRect();
        cartDiscountPopover.style.setProperty("position", "fixed", "important");
        cartDiscountPopover.style.setProperty("z-index", "2147483000", "important");
        cartDiscountPopover.style.setProperty("display", "flex", "important");
        cartDiscountPopover.style.setProperty("left", `${Math.max(8, Math.min(triggerRect.left, window.innerWidth - triggerRect.width - 8))}px`, "important");
        cartDiscountPopover.style.setProperty("width", `${Math.min(triggerRect.width, window.innerWidth - 16)}px`, "important");
        cartDiscountPopover.style.setProperty("top", `${triggerRect.bottom + 6}px`, "important");
        cartDiscountPopover.style.setProperty("bottom", "auto", "important");
        const availableBelow = window.innerHeight - triggerRect.bottom - 16;
        const availableAbove = triggerRect.top - 16;
        const openBelow = availableBelow >= 100 || availableBelow >= availableAbove;
        const availableHeight = Math.max(72, Math.min(260, window.innerHeight * 0.38, openBelow ? availableBelow : availableAbove));
        cartDiscountPopover.style.setProperty("max-height", `${availableHeight}px`, "important");
        if (!openBelow) {
          const menuHeight = cartDiscountPopover.getBoundingClientRect().height;
          cartDiscountPopover.style.setProperty("top", `${Math.max(8, triggerRect.top - menuHeight - 6)}px`, "important");
        }
        cartDiscountTrigger.setAttribute("aria-expanded", "true");
      });
      cartDiscountPopover.addEventListener("click", event => {
        event.stopPropagation();
        const option = event.target.closest("[data-discount-percent]");
        if (!option) return;
        discountPercent = Math.max(0, Math.min(100, Number(option.dataset.discountPercent) || 0));
        closeCartDiscountMenu();
        drawCart();
      });
      document.addEventListener("click", event => {
        if (!cartDiscountPopover.contains(event.target) && !cartDiscountTrigger.contains(event.target)) closeCartDiscountMenu();
      });
      window.addEventListener("resize", closeCartDiscountMenu);
      window.addEventListener("scroll", event => {
        if (!cartDiscountPopover.contains(event.target)) closeCartDiscountMenu();
      }, true);
    }

    $("clearCart").onclick = () => { cart = []; discountAmount = 0; discountPercent = 0; drawCart(); };
    $("holdCart").onclick = saveHeldOrder;
    $("resumeCart").onclick = resumeHeldOrder;
    const paymentSelect = $("payMethod");
    const paymentButtons = $("posPaymentMethods");
    paymentButtons?.addEventListener("click", event => {
      const button = event.target.closest("[data-payment-method]");
      if (!button || !paymentSelect) return;
      paymentSelect.value = button.dataset.paymentMethod;
      paymentButtons.querySelectorAll("[data-payment-method]").forEach(option => {
        const selected = option === button;
        option.classList.toggle("active", selected);
        option.setAttribute("aria-pressed", String(selected));
      });
    });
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
    const cartItemCount = String(cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0));
    if (countBadge) countBadge.textContent = cartItemCount;
    const floatingCountBadge = $("posCartCountFloating");
    if (floatingCountBadge) floatingCountBadge.textContent = cartItemCount;
    lines.innerHTML = cart.map((c, index) => {
      const p = products.find(x => x.id === c.id);
      return `
        <div class="cart-line">
          <span class="cart-item-number" aria-label="${lang === "km" ? "លេខរៀង" : "Item number"}">${String(index + 1).padStart(2, "0")}</span>
          <span class="cart-item-image">${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">` : svgIcon("box")}</span>
          <div class="cart-item-info">
            <b class="cart-item-name">${esc(p.name)}</b>
            <div class="cart-item-unit-price">${money(priceOf(p))}</div>
          </div>
          <div class="cart-item-summary">
            <b class="cart-item-total">${money(priceOf(p) * c.quantity)}</b>
            <div class="qty-control cart-item-actions">
              <button type="button" aria-label="Decrease quantity" title="Decrease quantity" data-q="${p.id}" data-d="-1">${svgIcon("minus")}</button>
              <input aria-label="Quantity" class="cart-qty-input" type="number" min="1" max="${qty(p.id)}" value="${c.quantity}" data-qty-input="${p.id}">
              <button type="button" aria-label="Increase quantity" title="Increase quantity" data-q="${p.id}" data-d="1">${svgIcon("plus")}</button>
              <button type="button" class="mini danger" title="Remove" aria-label="Remove item" data-remove="${p.id}">${svgIcon("trash")}</button>
            </div>
          </div>
        </div>
      `;
    }).join("") || `<div class="empty">${t("cart_empty")}</div>`;

    const subtotal = cart.reduce((a, c) => a + priceOf(products.find(p => p.id === c.id)) * c.quantity, 0);
    discountPercent = posSettings.discount_enabled ? Math.max(0, Math.min(100, Number(discountPercent) || 0)) : 0;
    discountAmount = subtotal * discountPercent / 100;
    const discountTriggerLabel = $("cartDiscountTrigger")?.querySelector("span");
    if (discountTriggerLabel) discountTriggerLabel.textContent = discountPercent > 0
      ? `${discountPercent.toFixed(1)}%`
      : (lang === "km" ? "ជ្រើសរើសបញ្ចុះតម្លៃ" : "Select discount");
    $("cartDiscountPopover")?.querySelectorAll("[data-discount-percent]").forEach(option => {
      option.setAttribute("aria-selected", String(Math.abs(Number(option.dataset.discountPercent) - discountPercent) < 0.001));
    });
    const grand = Math.max(0, subtotal - discountAmount);

    $("cartTotals").innerHTML = `
      <div class="total-line"><span>${t("subtotal_label")}</span><span>${money(subtotal)}</span></div>
      ${posSettings.discount_enabled ? `<div class="total-line"><span>${lang === "km" ? "បញ្ចុះតម្លៃ" : "Discount"} (${discountPercent.toFixed(1)}%)</span><span>−${money(discountAmount)}</span></div>` : ""}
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

  async function cancelAbaPayment() {
    const current = activeAbaPayment;
    if (!current) return;
    const button = $("cancelAbaPayment");
    if (button) button.disabled = true;
    if ($("abaPaymentStatus")) {
      $("abaPaymentStatus").textContent = lang === "km"
        ? "កំពុងពិនិត្យការទូទាត់ និងបោះបង់ QR..."
        : "Checking payment status and cancelling QR...";
    }
    try {
      const { data, error } = await cloud.functions.invoke("aba-payway-cancel", {
        body: { payment_transaction_id: current.payment_transaction_id }
      });
      if (error) throw error;
      if (data?.paid || data?.status === "paid") {
        await finishAbaPayment(current);
        return;
      }
      if (data?.status === "cancelled" || data?.status === "expired" || data?.status === "failed") {
        activeAbaPayment = null;
        if (abaPaymentPollTimer) clearTimeout(abaPaymentPollTimer);
        abaPaymentPollTimer = null;
        if ($("abaPaymentDialog")?.open) $("abaPaymentDialog").close();
        await refresh();
        toast(lang === "km"
          ? "បានបោះបង់ QR ហើយ។ Stock ត្រូវបានដោះការកក់វិញ។"
          : "QR cancelled. Reserved stock has been released.");
        return;
      }
      throw new Error(data?.error || "QR cancellation was not confirmed");
    } catch (error) {
      console.warn("ABA PayWay cancellation:", error);
      if ($("abaPaymentStatus")) {
        $("abaPaymentStatus").textContent = lang === "km"
          ? "មិនអាចបោះបង់បានទេ។ ប្រព័ន្ធនឹងបន្តពិនិត្យការទូទាត់។"
          : "Cancellation could not be confirmed. Payment monitoring will continue.";
      }
      toast(error?.message || (lang === "km" ? "បោះបង់ QR មិនបានទេ" : "Could not cancel QR"));
    } finally {
      if (button) button.disabled = false;
    }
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
      total: payment.total,
      currency: payment.currency || "USD"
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
    discountPercent = 0;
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

    const requestFingerprint = JSON.stringify({
      branch_id: currentBranch,
      payment_method: method,
      currency: displayCurrency,
      discount: savedDiscount,
      items: rpcItems.map(item => ({ product_id: item.product_id, quantity: item.quantity }))
        .sort((a, b) => a.product_id.localeCompare(b.product_id))
    });
    if (!checkoutAttempt || checkoutAttempt.fingerprint !== requestFingerprint) {
      checkoutAttempt = { fingerprint: requestFingerprint, key: crypto.randomUUID() };
    }

    const { data, error } = await cloud.rpc("pos_checkout", {
      p_branch_id: currentBranch,
      p_payment_method: method,
      p_items: rpcItems,
      p_discount: discountAmount,
      p_currency: displayCurrency,
      p_idempotency_key: checkoutAttempt.key
    });
    if (error) throw error;
    checkoutAttempt = null;
    const selectedCustomer = posSettings.customer_enabled ? ($("posCustomer")?.value || null) : null;
    if (selectedCustomer && hasPermission("customers.view")) { const linked = await cloud.rpc("yukk_attach_sale_customer", { p_sale_id: data.sale_id, p_customer_id: selectedCustomer }); if (linked.error) toast("Sale completed; customer link failed: " + linked.error.message); }

    const invoiceNo = data?.invoice_no || "INV-" + Date.now();
    cart = [];
    discountAmount = 0;
    discountPercent = 0;

    await refresh();
    await logActivity("checkout", "sale", { invoice_no: invoiceNo, branch_id: currentBranch, payment_method: method, payment_status: data?.payment_status || "unknown", total });
    const paymentStatus = data?.payment_status || (method === "cash" ? "paid" : "pending");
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

  // Load the camera scanner only when the user opens it.
  // This keeps the large QR library out of the initial page/login download.
  let html5QrLibraryPromise = null;
  function loadHtml5Qrcode() {
    if (window.Html5Qrcode) return Promise.resolve(true);
    if (!html5QrLibraryPromise) {
      html5QrLibraryPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js";
        script.async = true;
        script.onload = () => window.Html5Qrcode ? resolve(true) : reject(new Error("QR scanner library did not initialize"));
        script.onerror = () => reject(new Error("QR scanner library could not be downloaded"));
        document.head.appendChild(script);
      }).catch(error => {
        html5QrLibraryPromise = null;
        throw error;
      });
    }
    return html5QrLibraryPromise;
  }

  function setProductImageLoading(mode = "") {
    const loading = $("pImageLoading");
    const label = $("pImageLoadingText");
    if (!loading || !label) return;
    if (!mode) {
      loading.hidden = true;
      loading.dataset.mode = "";
      return;
    }
    loading.dataset.mode = mode;
    label.textContent = mode === "generate"
      ? (lang === "km" ? "កំពុងបង្កើតរូប Product…" : "Generating product image…")
      : (lang === "km" ? "កំពុងស្វែងរករូប Product…" : "Searching product photo…");
    loading.hidden = false;
  }

  // Normalize catalog or AI images to a clean square photo and feed the existing image input.
  async function setProductImageFromBlob(sourceBlob, requestId, barcode, source) {
    if (!sourceBlob?.type?.startsWith("image/") || sourceBlob.size > 8 * 1024 * 1024) throw new Error("Product image is not a supported image");
    const sourceUrl = URL.createObjectURL(sourceBlob);
    try {
      const image = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Product image could not be decoded"));
        img.src = sourceUrl;
      });
      const canvas = document.createElement("canvas");
      canvas.width = 800; canvas.height = 800;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Image canvas is unavailable");
      const isAiGenerated = source === "ai";
      if (isAiGenerated) {
        // Keep the generated studio background, but make the image file itself a transparent rounded PNG.
        context.clearRect(0, 0, 800, 800);
        const scale = Math.min(800 / image.naturalWidth, 800 / image.naturalHeight);
        const width = Math.round(image.naturalWidth * scale);
        const height = Math.round(image.naturalHeight * scale);
        context.drawImage(image, Math.round((800 - width) / 2), Math.round((800 - height) / 2), width, height);
        const radius = 36;
        context.globalCompositeOperation = "destination-in";
        context.beginPath();
        context.moveTo(radius, 0);
        context.lineTo(800 - radius, 0);
        context.arcTo(800, 0, 800, radius, radius);
        context.lineTo(800, 800 - radius);
        context.arcTo(800, 800, 800 - radius, 800, radius);
        context.lineTo(radius, 800);
        context.arcTo(0, 800, 0, 800 - radius, radius);
        context.lineTo(0, radius);
        context.arcTo(0, 0, radius, 0, radius);
        context.closePath();
        context.fill();
        context.globalCompositeOperation = "source-over";
      } else {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, 800, 800);
        const scale = Math.min(720 / image.naturalWidth, 720 / image.naturalHeight);
        const width = Math.round(image.naturalWidth * scale);
        const height = Math.round(image.naturalHeight * scale);
        context.drawImage(image, Math.round((800 - width) / 2), Math.round((800 - height) / 2), width, height);
      }
      const outputMime = isAiGenerated ? "image/png" : "image/jpeg";
      const cleanBlob = await new Promise(resolve => canvas.toBlob(resolve, outputMime, 0.92));
      if (!cleanBlob) throw new Error("Clean product image could not be created");
      if (requestId !== productBarcodeLookupSequence || $("pSku").value.trim() !== barcode) return false;
      if ($("pImage").files?.[0] && $("pImage").dataset.autoSelected !== "true") return false;
      const file = new File([cleanBlob], "product-" + barcode.replace(/[^a-z0-9_-]/gi, "") + (isAiGenerated ? ".png" : ".jpg"), { type: outputMime });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      $("pImage").files = transfer.files;
      $("pImage").dataset.autoSelected = "true";
      $("pImage").dataset.imageSource = source;
      const preview = $("pImagePreview");
      if (preview.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl);
      preview.dataset.objectUrl = URL.createObjectURL(cleanBlob);
      preview.src = preview.dataset.objectUrl;
      preview.alt = source === "ai" ? "AI-generated product image preview" : "Clean catalog product image preview";
      preview.style.display = "block";
      return cleanBlob;
    } finally {
      URL.revokeObjectURL(sourceUrl);
    }
  }

  async function setProductImageFromUrl(rawUrl, requestId, barcode, source) {
    const url = String(rawUrl || "").trim();
    if (!/^https?:\/\//i.test(url)) throw new Error("Invalid product image URL");
    const response = await fetch(url, { mode: "cors", credentials: "omit", signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error("Product image download failed");
    return await setProductImageFromBlob(await response.blob(), requestId, barcode, source);
  }

  // Search real product photos with OpenAI's hosted web image search.
  // Results are suggestions only: the user must verify and select the exact package.
  async function searchProductImagesWithAI(productName, barcode, requestId) {
    const panel = $("productImageSearchResults");
    if (!cloud?.functions?.invoke) throw new Error("Product image search service unavailable");
    if (panel) {
      panel.hidden = false;
      panel.innerHTML = '<div class="product-image-search-head">' + (lang === "km" ? "កំពុងស្វែងរករូបផលិតផលតាម Internet…" : "Searching product photos across the web…") + '</div>';
    }
    const { data, error } = await cloud.functions.invoke("search-product-images", {
      body: { productName: String(productName || "").slice(0, 180), barcode: String(barcode || "").slice(0, 40) }
    });
    if (requestId !== productBarcodeLookupSequence || $("pSku").value.trim() !== String(barcode || "").trim()) return [];
    if (error) {
      let detail = "";
      const response = error.context;
      if (response && typeof response.clone === "function") {
        try { const payload = await response.clone().json(); detail = String(payload?.error || payload?.message || ""); } catch {}
      }
      throw new Error(detail || error.message || "OpenAI image search failed");
    }
    const results = Array.isArray(data?.results) ? data.results : [];
    renderProductImageSearchResults(results, requestId, barcode);
    return results;
  }

  function renderProductImageSearchResults(results, requestId, barcode) {
    const panel = $("productImageSearchResults");
    if (!panel) return;
    panel.replaceChildren();
    panel.hidden = false;
    const heading = document.createElement("div");
    heading.className = "product-image-search-head";
    heading.textContent = lang === "km" ? "រូបភាពពី Internet · សូមផ្ទៀងផ្ទាត់មុនជ្រើសរើស" : "Web image results · Verify the exact package before selecting";
    panel.appendChild(heading);
    const note = document.createElement("p");
    note.className = "product-image-search-note";
    note.textContent = lang === "km"
      ? "រូបទាំងនេះជាលទ្ធផលស្វែងរក មិនទាន់បានផ្ទៀងផ្ទាត់ 100% ទេ។ ពិនិត្យ Brand និងទំហំមុន Save។"
      : "Search results are not guaranteed matches. Check the brand, variant and size before saving.";
    panel.appendChild(note);
    if (!results.length) {
      const empty = document.createElement("div");
      empty.className = "product-image-search-empty";
      empty.textContent = lang === "km" ? "រកមិនឃើញរូបភាពទេ។ សាកល្បងបញ្ចូលឈ្មោះផលិតផលឱ្យពេញ។" : "No image results found. Try entering the full product name and brand.";
      panel.appendChild(empty);
      return;
    }
    const grid = document.createElement("div");
    grid.className = "product-image-search-grid";
    results.forEach((result, index) => {
      const card = document.createElement("article");
      card.className = "product-image-search-card";
      const image = document.createElement("img");
      image.src = result.thumbnailUrl || result.imageUrl;
      image.alt = result.caption || "Product image search result " + (index + 1);
      image.loading = "lazy";
      image.referrerPolicy = "no-referrer";
      image.onerror = () => { image.hidden = true; };
      card.appendChild(image);
      const caption = document.createElement("div");
      caption.className = "product-image-search-caption";
      caption.textContent = result.caption || (lang === "km" ? "រូបផលិតផលពី Internet" : "Product image from the web");
      card.appendChild(caption);
      if (result.sourceUrl) {
        const source = document.createElement("a");
        source.className = "product-image-search-source";
        source.href = result.sourceUrl;
        source.target = "_blank";
        source.rel = "noopener noreferrer";
        try { source.textContent = new URL(result.sourceUrl).hostname; } catch { source.textContent = lang === "km" ? "ប្រភពរូបភាព" : "Image source"; }
        card.appendChild(source);
      }
      const select = document.createElement("button");
      select.type = "button";
      select.className = "btn secondary product-image-search-select";
      select.textContent = lang === "km" ? "ប្រើរូបនេះ" : "Use this photo";
      select.addEventListener("click", async () => {
        if (requestId !== productBarcodeLookupSequence || $("pSku").value.trim() !== String(barcode || "").trim()) return;
        select.disabled = true;
        select.textContent = lang === "km" ? "កំពុងដាក់រូប…" : "Applying…";
        try {
          const applied = await setProductImageFromUrl(result.imageUrl, requestId, String(barcode || ""), "web-search");
          if (!applied) throw new Error("The product form changed before the image could be applied");
          panel.querySelectorAll(".product-image-search-select").forEach(button => {
            button.disabled = true;
            button.textContent = button === select ? (lang === "km" ? "បានជ្រើសរើស" : "Selected") : (lang === "km" ? "រូបនេះមិនបានជ្រើស" : "Not selected");
          });
          toast(lang === "km" ? "បានដាក់រូបពី Internet។ សូមពិនិត្យថាជាកញ្ចប់ផលិតផលត្រឹមត្រូវ មុន Save។" : "Web photo applied. Verify the package is an exact match before saving.");
        } catch (error) {
          select.disabled = false;
          select.textContent = lang === "km" ? "សាកល្បងម្តងទៀត" : "Try again";
          toast((lang === "km" ? "មិនអាចទាញរូបនេះបាន៖ " : "Could not download this image: ") + (error?.message || "Unknown error"));
        }
      });
      card.appendChild(select);
      grid.appendChild(card);
    });
    panel.appendChild(grid);
  }

  // Compress a camera/gallery photo once before sending it to AI services.
  // Keep the original file as the user's fallback/product photo; only the AI request uses this JPEG.
  const aiPreparedPhotoCache = new WeakMap();
  async function prepareProductPhotoForAI(sourceBlob, maxSide = 1280) {
    if (!(sourceBlob instanceof Blob)) throw new Error("Product photo is missing");
    const cacheBySize = aiPreparedPhotoCache.get(sourceBlob) || new Map();
    if (cacheBySize.has(maxSide)) return await cacheBySize.get(maxSide);
    const task = (async () => {
      const sourceUrl = URL.createObjectURL(sourceBlob);
      try {
        const image = await new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error("Product photo could not be decoded"));
          img.src = sourceUrl;
        });
        const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Photo compression is unavailable");
        context.drawImage(image, 0, 0, width, height);
        let compressed = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.78));
        if (!compressed) throw new Error("Product photo could not be compressed");
        if (compressed.size > 1400 * 1024) {
          compressed = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.62));
        }
        if (!compressed || compressed.size > 1800 * 1024) throw new Error("Product photo is still too large after compression");
        return compressed;
      } finally {
        URL.revokeObjectURL(sourceUrl);
      }
    })();
    cacheBySize.set(maxSide, task);
    aiPreparedPhotoCache.set(sourceBlob, cacheBySize);
    try { return await task; }
    catch (error) { cacheBySize.delete(maxSide); throw error; }
  }

  // AI generation runs server-side so the provider key never enters browser code.
  // A real catalog photo is sent as a reference so the edit preserves the actual package.
  // Generate a fresh image from product identity and recognized package details only.
  // Source photos are used for recognition, never as an image-generation reference.
  async function generateProductImageWithAI(productName, requestId, barcode, packagingDetails = null) {
    if (!cloud?.functions?.invoke) throw new Error("Image generation service unavailable");
    const body = {
      productName: String(productName || "").slice(0, 180),
      barcode: String(barcode || "").slice(0, 40)
    };
    if (packagingDetails && typeof packagingDetails === "object") body.packagingDetails = packagingDetails;
    const { data, error } = await cloud.functions.invoke("generate-product-image", { body });
    if (error) {
      let detail = "";
      const response = error.context;
      if (response && typeof response.clone === "function") {
        try {
          const payload = await response.clone().json();
          detail = String(payload?.error || payload?.message || "");
        } catch {
          try { detail = (await response.clone().text()).slice(0, 240); } catch {}
        }
      }
      throw new Error(detail || error.message || "Image service request failed");
    }
    if (!data?.imageBase64 || !data?.mimeType) throw new Error(data?.error || "AI image generation returned no image");
    const binary = atob(data.imageBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const applied = await setProductImageFromBlob(new Blob([bytes], { type: data.mimeType }), requestId, barcode, "ai");
    if (!applied) throw new Error("AI image was not applied because the form changed");
    return applied;
  }

  // Identify a retail product from its full package photo using server-side vision AI.
  // The Pollinations key remains in Supabase secrets and is never exposed to the browser.
  async function identifyProductFromPhoto(photo) {
    if (!(photo instanceof Blob) || !cloud?.functions?.invoke) throw new Error("AI product recognition is unavailable");
    photo = await prepareProductPhotoForAI(photo);
    const mimeType = "image/jpeg";
    const bytes = new Uint8Array(await photo.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    const { data, error } = await cloud.functions.invoke("identify-product-from-image", {
      body: { imageBase64: btoa(binary), mimeType }
    });
    if (error) throw error;
    if (!data || typeof data !== "object") throw new Error("AI product recognition returned no details");
    return data;
  }

  // If the package photo does not show its barcode, search a product catalog by the AI-read name.
  // Only accept a close, unambiguous title match; never guess a barcode from a weak match.
  async function findBarcodeForVisualProduct(product) {
    const terms = [product?.brand, product?.product_name, product?.variant, product?.size].map(value => String(value || "").trim()).filter(Boolean);
    const query = [...new Set(terms)].join(" ").slice(0, 180);
    if (!query) return "";
    try {
      const response = await fetch("https://api.upcitemdb.com/prod/trial/search?s=" + encodeURIComponent(query), {
        headers: { Accept: "application/json" }
      });
      if (!response.ok) return "";
      const data = await response.json();
      const normalize = value => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const expected = normalize(terms.join(" "));
      const expectedTokens = new Set(expected.split(/\s+/).filter(token => token.length > 1));
      const matches = (Array.isArray(data.items) ? data.items : []).map(item => {
        const title = normalize([item.brand, item.title, item.dimension, item.weight].filter(Boolean).join(" "));
        const tokens = new Set(title.split(/\s+/).filter(token => token.length > 1));
        const overlap = [...expectedTokens].filter(token => tokens.has(token)).length;
        const score = expectedTokens.size ? overlap / expectedTokens.size : 0;
        const code = String(item.upc || item.ean || "").replace(/\D/g, "");
        return { code, score, title: String(item.title || "") };
      }).filter(item => item.code && [8, 12, 13, 14].includes(item.code.length)).sort((x, y) => y.score - x.score);
      const best = matches[0];
      const runnerUp = matches[1];
      if (!best || best.score < 0.72 || (runnerUp && best.score - runnerUp.score < 0.12)) return "";
      return best.code;
    } catch (error) {
      console.warn("Product-name barcode catalog search unavailable:", error);
      return "";
    }
  }

  // Show possible online matches as reviewable cards; never treat search results as verified barcode data.
  function renderBarcodeSuggestions(barcode, visible, matches = []) {
    const panel = $("barcodeSuggestions");
    if (!panel) return;
    if (!visible) { panel.hidden = true; panel.innerHTML = ""; return; }
    const code = String(barcode || "").trim();
    const updateLinks = () => {
      const name = String($("pName")?.value || "").trim();
      const activeCode = panel.dataset.barcode || code;
      const query = name ? (name + " " + activeCode + " Cambodia") : (activeCode + " product Cambodia");
      const productGuruQuery = name ? (name + " " + activeCode) : activeCode;
      const google = panel.querySelector('[data-barcode-search="google"]');
      const shopping = panel.querySelector('[data-barcode-search="shopping"]');
      const foodpanda = panel.querySelector('[data-barcode-search="foodpanda"]');
      const grabmart = panel.querySelector('[data-barcode-search="grabmart"]');
      const guru = panel.querySelector('[data-barcode-search="guru"]');
      const retailerQuery = name ? (name + " " + activeCode) : activeCode;
      if (google) google.href = "https://www.google.com/search?q=" + encodeURIComponent(query);
      if (shopping) shopping.href = "https://www.google.com/search?tbm=shop&q=" + encodeURIComponent(retailerQuery);
      if (foodpanda) foodpanda.href = "https://www.google.com/search?q=" + encodeURIComponent("site:foodpanda.com.kh " + retailerQuery);
      if (grabmart) grabmart.href = "https://www.google.com/search?q=" + encodeURIComponent("site:grab.com " + retailerQuery + " Cambodia");
      if (guru) guru.href = "https://myproduct.guru/search?q=" + encodeURIComponent(productGuruQuery);
    };
    panel.innerHTML = '<div class="barcode-suggestions-head">' + (matches.length
      ? (lang === "km" ? "ផលិតផលដែលអាចផ្គូផ្គងបាន" : "Possible product matches")
      : (lang === "km" ? "ស្វែងរកផលិតផល Online" : "Find possible online matches")) + '</div>'
      + '<p>' + (lang === "km"
        ? "លទ្ធផលទាំងនេះមិនមែនជាការផ្ទៀងផ្ទាត់ Barcode ទេ។ សូមពិនិត្យឈ្មោះ ម៉ាក និងទំហំ មុនជ្រើសរើស។"
        : "These are possible matches, not verified barcode records. Check the product name, brand and size before selecting.") + '</p>';
    panel.hidden = false;
    panel.dataset.barcode = code;
    if (matches.length) {
      const list = document.createElement("div");
      list.className = "barcode-match-list";
      matches.forEach((match, index) => {
        const card = document.createElement("article");
        card.className = "barcode-match-card";
        if (match.image) {
          const image = document.createElement("img");
          image.className = "barcode-match-image";
          image.src = match.image;
          image.alt = "";
          image.loading = "lazy";
          image.referrerPolicy = "no-referrer";
          image.onerror = () => { image.hidden = true; };
          card.appendChild(image);
        }
        const details = document.createElement("div");
        details.className = "barcode-match-details";
        const title = document.createElement("div");
        title.className = "barcode-match-title";
        title.textContent = match.title || (lang === "km" ? "មិនស្គាល់ឈ្មោះផលិតផល" : "Unnamed product");
        details.appendChild(title);
        const meta = [match.brand, match.category, match.size].filter(Boolean).join(" · ");
        if (meta) {
          const note = document.createElement("div");
          note.className = "barcode-match-meta";
          note.textContent = meta;
          details.appendChild(note);
        }
        if (match.priceLabel) {
          const price = document.createElement("div");
          price.className = "barcode-match-meta";
          price.textContent = match.priceLabel;
          details.appendChild(price);
        }
        if (match.sourceUrl) {
          const source = document.createElement("a");
          source.className = "barcode-match-meta";
          source.href = match.sourceUrl;
          source.target = "_blank";
          source.rel = "noopener noreferrer";
          source.textContent = match.sourceLabel || "View retailer listing";
          details.appendChild(source);
        }
        const select = document.createElement("button");
        select.type = "button";
        select.className = "btn secondary barcode-match-select";
        select.textContent = lang === "km" ? "ជ្រើសរើសផលិតផលនេះ" : "Use this match";
        select.addEventListener("click", async () => {
          if (panel.dataset.barcode !== code || $("pSku").value.trim() !== code) return;
          const productName = match.brand && String(match.title || "").toLowerCase().includes(String(match.brand).toLowerCase()) ? match.title : [match.brand, match.title].filter(Boolean).join(" ").trim();
          $("pName").value = productName || match.title || "";
          $("pName").dataset.barcodeAutofilled = "true";
          if (match.category) {
            const categoryInput = $("pCategoryInput");
            const categorySelect = $("pCategory");
            const category = String(match.category).split(/[>\\/|,]/).map(part => part.trim()).filter(Boolean).pop() || match.category;
            if (![...categorySelect.options].some(option => option.value.toLowerCase() === category.toLowerCase())) {
              categorySelect.add(new Option(category, category));
            }
            categorySelect.value = category;
            categoryInput.value = category;
            categoryInput.dataset.barcodeAutofilled = "true";
          }
          if (match.image && !$("pImage").files?.[0]) {
            setProductImageLoading("search");
            try {
              await setProductImageFromUrl(match.image, productBarcodeLookupSequence, code, "catalog");
            } catch (error) {
              console.warn("Suggested product image could not be imported:", error);
            } finally {
              if (panel.dataset.barcode === code) setProductImageLoading("");
            }
          }
          renderBarcodeSuggestions(code, false);
          toast(lang === "km"
            ? "បានជ្រើសរើសផលិតផលដែលអាចផ្គូផ្គងបាន។ សូមពិនិត្យព័ត៌មានមុន Save។"
            : "Possible match selected. Verify all product details before saving.");
        });
        details.appendChild(select);
        card.appendChild(details);
        list.appendChild(card);
      });
      panel.appendChild(list);
    }
    const links = document.createElement("div");
    links.className = "barcode-suggestion-links";
    links.innerHTML = '<a data-barcode-search="google" target="_blank" rel="noopener noreferrer">Google Web</a>'
      + '<a data-barcode-search="shopping" target="_blank" rel="noopener noreferrer">Google Shopping</a>'
      + '<a data-barcode-search="foodpanda" target="_blank" rel="noopener noreferrer">Foodpanda Cambodia</a>'
      + '<a data-barcode-search="grabmart" target="_blank" rel="noopener noreferrer">GrabMart Cambodia</a>'
      + '<a data-barcode-search="guru" target="_blank" rel="noopener noreferrer">ProductGuru</a>';
    panel.appendChild(links);
    updateLinks();
    if (!$("pName").dataset.barcodeSuggestionListener) {
      $("pName").addEventListener("input", updateLinks);
      $("pName").dataset.barcodeSuggestionListener = "true";
    }
  }
  // Clear stale values whenever a different barcode is scanned in Add New Product.
  // Photo recognition can preserve its already-detected name/category and camera reference photo.
  function clearProductFieldsForBarcodeScan({ preserveDetectedFields = false } = {}) {
    if (!preserveDetectedFields) {
      $("pName").value = "";
      $("pName").dataset.barcodeAutofilled = "false";
      $("pCategoryInput").value = "";
      $("pCategoryInput").dataset.barcodeAutofilled = "false";
      $("pImage").value = "";
      $("pImage").dataset.autoSelected = "false";
      $("pImage").dataset.imageSource = "";
      const preview = $("pImagePreview");
      if (preview.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl);
      delete preview.dataset.objectUrl;
      preview.removeAttribute("src");
      preview.style.display = "none";
    }
    $("pCategory").value = "General";
    for (const id of ["pCostUsd", "pCostKhr", "pPriceUsd", "pPriceKhr", "pStock", "pMin"]) {
      $(id).value = "";
    }
    const suggestions = $("barcodeSuggestions");
    if (suggestions) { suggestions.innerHTML = ""; suggestions.hidden = true; }
    const imageResults = $("productImageSearchResults");
    if (imageResults) { imageResults.replaceChildren(); imageResults.hidden = true; }
  }

  // Look up a newly scanned product without changing the Add New Product form layout.
  // UPCitemdb provides product titles and recent retailer offers; Open Food Facts is a name-only fallback.
  async function lookupProductDetailsByBarcode(rawBarcode, { preserveDetectedFields = false } = {}) {
    const barcode = String(rawBarcode || "").trim();
    if (!barcode || $("productId").value) return;
    const requestId = ++productBarcodeLookupSequence;
    clearProductFieldsForBarcodeScan({ preserveDetectedFields });
    renderBarcodeSuggestions(barcode, false);
    const nameInput = $("pName");
    const mayFillName = !nameInput.value.trim() || nameInput.dataset.barcodeAutofilled === "true";
    const categoryInput = $("pCategoryInput");
    const categorySelect = $("pCategory");
    const mayFillCategory = !categoryInput.value.trim() || categoryInput.dataset.barcodeAutofilled === "true";
    let item = null;
    let productName = "";
    let productImageUrl = "";
    let productCategory = "";
    let referenceOffer = null;
    const mayFillImage = !$("pImage").files?.[0] || $("pImage").dataset.autoSelected === "true";
    if (mayFillImage) setProductImageLoading("search");

    try {
      try {
        const response = await fetch("https://api.upcitemdb.com/prod/trial/lookup?upc=" + encodeURIComponent(barcode), { headers: { Accept: "application/json" } });
      if (response.ok) {
        const data = await response.json();
        item = Array.isArray(data.items) ? data.items[0] : null;
      }
    } catch (error) {
      console.warn("UPC barcode lookup unavailable:", error);
    }

    if (requestId !== productBarcodeLookupSequence || $("productId").value || $("pSku").value.trim() !== barcode) return;
    if (item) {
      productName = String(item.title || "").trim();
      productCategory = String(item.category || "").trim();
      const brand = String(item.brand || "").trim();
      if (productName && brand && !productName.toLowerCase().includes(brand.toLowerCase())) productName = brand + " " + productName;
      productImageUrl = (Array.isArray(item.images) ? item.images : []).find(url => /^https?:\/\//i.test(String(url))) || String(item.image || "");
      const recentOffers = (Array.isArray(item.offers) ? item.offers : []).filter(offer => {
        const price = Number(offer.price);
        const currency = String(offer.currency || "").toUpperCase();
        const updated = Number(offer.updated_t || 0);
        const recent = !updated || (Date.now() / 1000 - updated) <= 180 * 24 * 60 * 60;
        const available = !/out of stock|unavailable|discontinued/i.test(String(offer.availability || ""));
        return Number.isFinite(price) && price > 0 && ["USD", "KHR"].includes(currency) && recent && available;
      }).sort((a, b) => Number(b.updated_t || 0) - Number(a.updated_t || 0));
      referenceOffer = recentOffers[0] || null;
    }

    // Universal Open Products Facts lookup: product_type=all routes the barcode to
    // the matching Food, Beauty, Pet Food, or general Products catalog automatically.
    // Keep the existing UPCitemdb and per-catalog lookups as complementary fallbacks.
    if (!productName || !productImageUrl || !productCategory) {
      try {
        const fields = "product_name,product_name_en,generic_name,brands,quantity,categories,categories_tags,categories_hierarchy,main_category,main_category_en,product_type,image_front_url,image_url";
        const universalUrl = "https://world.openfoodfacts.org/api/v3/product/" + encodeURIComponent(barcode)
          + "?product_type=all&fields=" + encodeURIComponent(fields);
        const response = await fetch(universalUrl, { headers: { Accept: "application/json" } });
        if (response.ok) {
          const data = await response.json();
          const product = data?.product;
          if (data?.status === 1 && product) {
            if (!productName) {
              let candidateName = String(product.product_name_en || product.product_name || product.generic_name || "").trim();
              const brand = String(product.brands || "").split(",")[0].trim();
              const quantity = String(product.quantity || "").trim();
              if (candidateName && brand && !candidateName.toLowerCase().includes(brand.toLowerCase())) candidateName = brand + " " + candidateName;
              if (candidateName && quantity && !candidateName.toLowerCase().includes(quantity.toLowerCase())) candidateName += " " + quantity;
              if (candidateName) productName = candidateName;
            }
            if (!productImageUrl) productImageUrl = String(product.image_front_url || product.image_url || "");
            if (!productCategory) {
              const taxonomy = Array.isArray(product.categories_hierarchy) && product.categories_hierarchy.length
                ? product.categories_hierarchy[product.categories_hierarchy.length - 1]
                : (Array.isArray(product.categories_tags) && product.categories_tags.length
                  ? product.categories_tags[product.categories_tags.length - 1]
                  : (product.main_category_en || product.main_category || (Array.isArray(product.categories) ? product.categories[product.categories.length - 1] : product.categories)));
              const productType = String(data.product_type || product.product_type || "").toLowerCase();
              const typeCategory = ({ beauty: "Beauty & Personal Care", food: "Food & Grocery", petfood: "Pet Supplies" })[productType] || "";
              productCategory = String(taxonomy || typeCategory).trim();
            }
          }
        }
      } catch (error) {
        console.warn("Universal barcode catalog lookup unavailable:", error);
      }
    }

    // ProductGuru is an additional broad retail barcode index (EAN/UPC/GTIN).
    // Its public JSON endpoint is CORS-enabled and does not require an API key.
    // It does not provide product images or prices; only fill identity fields it actually returns.
    if (!productName || !productCategory) {
      try {
        const response = await fetch("https://myproduct.guru/lookup/" + encodeURIComponent(barcode) + ".json", {
          headers: { Accept: "application/json" }
        });
        if (response.ok) {
          const data = await response.json();
          if (data?.found === true) {
            const candidateName = String(data.name || "").trim();
            const brand = String(data.brand || "").trim();
            if (!productName && candidateName) {
              productName = candidateName;
              if (brand && !productName.toLowerCase().includes(brand.toLowerCase())) productName = brand + " " + productName;
            }
            if (!productCategory) productCategory = String(data.category_name || "").trim();
          }
        }
      } catch (error) {
        console.warn("ProductGuru barcode lookup unavailable:", error);
      }
    }

    // Search multiple community-maintained catalogs, not only food products.
    // These catalogs cover different categories, but no public catalog contains every product worldwide.
    if (!productName || !productImageUrl || !productCategory) {
      const catalogHosts = [
        "https://world.openfoodfacts.org",
        "https://world.openbeautyfacts.org",
        "https://world.openproductsfacts.org",
        "https://world.openpetfoodfacts.org"
      ];
      const catalogResults = await Promise.allSettled(catalogHosts.map(async host => {
        const response = await fetch(host + "/api/v2/product/" + encodeURIComponent(barcode) + ".json?fields=product_name,product_name_en,generic_name,brands,quantity,categories,categories_tags,categories_hierarchy,main_category,main_category_en,product_type,image_front_url,image_url", {
          headers: { Accept: "application/json" }
        });
        if (!response.ok) throw new Error("Catalog HTTP " + response.status);
        return response.json();
      }));
      for (const result of catalogResults) {
        if (result.status !== "fulfilled" || result.value?.status !== 1 || !result.value.product) continue;
        const product = result.value.product;
        if (!productName) {
          let candidateName = String(product.product_name_en || product.product_name || product.generic_name || "").trim();
          const brand = String(product.brands || "").split(",")[0].trim();
          const quantity = String(product.quantity || "").trim();
          if (candidateName && brand && !candidateName.toLowerCase().includes(brand.toLowerCase())) candidateName = brand + " " + candidateName;
          if (candidateName && quantity && !candidateName.toLowerCase().includes(quantity.toLowerCase())) candidateName += " " + quantity;
          if (candidateName) productName = candidateName;
        }
        if (!productImageUrl) productImageUrl = String(product.image_front_url || product.image_url || "");
        if (!productCategory) {
          const taxonomy = Array.isArray(product.categories_hierarchy) && product.categories_hierarchy.length
            ? product.categories_hierarchy[product.categories_hierarchy.length - 1]
            : (Array.isArray(product.categories_tags) && product.categories_tags.length
              ? product.categories_tags[product.categories_tags.length - 1]
              : (product.main_category_en || product.main_category || (Array.isArray(product.categories) ? product.categories[product.categories.length - 1] : product.categories)));
          productCategory = String(taxonomy || product.product_type || "").trim();
        }
        if (productName && productImageUrl) break;
      }
    }

    // Cambodia product matches confirmed from local retailer/user checks.
    // These exact barcode records take priority over incomplete international catalog entries.
    const cambodiaBarcodeMatches = {
      "8847113850045": {
        title: "Healthy Plus 100% Soybean Oil 1L",
        brand: "Healthy Plus",
        category: "Food & Grocery",
        size: "1L",
        priceLabel: "Foodpanda listed price: $3.70 (reference only)",
        sourceLabel: "View Foodpanda Cambodia listing",
        sourceUrl: "https://www.foodpanda.com.kh/en/shop/lq06/chip-mong-supermarket-grand-phnom-penh/campaign/banner-6aec536856e8a640516a24aa"
      },
      "8846000047773": {
        title: "Hi-Tech Drinking Water 1.5L",
        brand: "Hi-Tech",
        category: "Beverages",
        size: "1.5L"
      }
    };
    const exactRetailerMatch = cambodiaBarcodeMatches[barcode] || null;
    if (exactRetailerMatch && mayFillName) {
      productName = exactRetailerMatch.title;
      productCategory = exactRetailerMatch.category;
    }

    // Search UPCitemdb by the scanned digits when exact barcode catalogs have no record.
    // The free search endpoint needs no key but is rate-limited; results remain suggestions only.
    let onlineMatches = [];
    if (!productName) {
      try {
        const response = await fetch("https://api.upcitemdb.com/prod/trial/search?s=" + encodeURIComponent(barcode), {
          headers: { Accept: "application/json" }
        });
        if (response.ok) {
          const data = await response.json();
          const seen = new Set();
          onlineMatches = (Array.isArray(data.items) ? data.items : []).map(candidate => {
            const title = String(candidate.title || "").trim();
            const brand = String(candidate.brand || "").trim();
            const key = (brand + " " + title).toLowerCase();
            if (!title || seen.has(key)) return null;
            seen.add(key);
            const images = Array.isArray(candidate.images) ? candidate.images : [];
            return {
              title,
              brand,
              category: String(candidate.category || "").trim(),
              size: String(candidate.dimension || candidate.weight || candidate.model || "").trim(),
              image: images.find(url => String(url).startsWith("https://") || String(url).startsWith("http://")) || String(candidate.image || "")
            };
          }).filter(Boolean).slice(0, 5);
        } else if (response.status === 429) {
          console.warn("UPCitemdb search rate limit reached; external search links remain available.");
        }
      } catch (error) {
        console.warn("UPCitemdb online product search unavailable:", error);
      }
    }

    // Retailer catalogue match is not manufacturer/GS1 verification or a live API response.
    // The listed retailer price is informational only and never overwrites store pricing.

    if (requestId !== productBarcodeLookupSequence || $("productId").value || $("pSku").value.trim() !== barcode) return;
    if (productName && mayFillName) {
      nameInput.value = productName;
      nameInput.dataset.barcodeAutofilled = "true";
    }
    // Use the barcode catalog's own taxonomy; prefer an existing store category, otherwise add a clean category label.
    if (productCategory && mayFillCategory && requestId === productBarcodeLookupSequence) {
      const taxonomyParts = String(productCategory).split(/[>\\/|,]/).map(part => part.trim()).filter(Boolean);
      let categoryLeaf = taxonomyParts[taxonomyParts.length - 1] || "";
      categoryLeaf = categoryLeaf.replace(/^[a-z]{2,3}:/i, "").replace(/[_-]+/g, " ").replace(/\\s+/g, " ").trim();
      const titleCase = value => value.replace(/\\b[a-z]/g, letter => letter.toUpperCase());
      const rules = [
        { label: "Beverages", pattern: /beverage|drink|soda|soft drink|water|juice|coffee|tea|energy drink/i },
        { label: "Food & Grocery", pattern: /food|grocery|snack|cereal|rice|pasta|bread|dairy|meat|seafood|fruit|vegetable|sauce|condiment/i },
        { label: "Beauty & Personal Care", pattern: /beauty|cosmetic|skin care|skincare|hair care|shampoo|conditioner|makeup|personal care|perfume/i },
        { label: "Health & Wellness", pattern: /health|wellness|vitamin|supplement|medical|pharmacy|medicine/i },
        { label: "Household", pattern: /household|cleaning|laundry|detergent|home care/i },
        { label: "Pet Supplies", pattern: /pet|animal|dog|cat|pet food/i },
        { label: "Baby Products", pattern: /baby|infant|diaper|nappy/i },
        { label: "Electronics", pattern: /electronic|computer|phone|mobile|audio|camera|accessory/i },
        { label: "Clothing & Accessories", pattern: /clothing|apparel|fashion|shoe|footwear|accessor/i },
        { label: "Office & Stationery", pattern: /office|stationery|paper|pen|notebook|school supply/i },
        { label: "Toys & Games", pattern: /toy|game|puzzle/i },
        { label: "Sports & Outdoors", pattern: /sport|outdoor|fitness|exercise|camping/i },
        { label: "Automotive", pattern: /automotive|car part|vehicle|motorcycle/i },
        { label: "Home & Kitchen", pattern: /home|kitchen|cookware|appliance|furniture/i }
      ];
      const rule = rules.find(entry => entry.pattern.test(categoryLeaf) || entry.pattern.test(productCategory));
      const suggestedCategory = rule?.label || titleCase(categoryLeaf);
      if (suggestedCategory) {
        const existingCategories = [...categorySelect.options].map(option => option.value).filter(value => value && value.toLowerCase() !== "general");
        const matchingCategory = existingCategories.find(value => value.toLowerCase() === suggestedCategory.toLowerCase())
          || (rule ? existingCategories.find(value => rule.pattern.test(value)) : null)
          || existingCategories.find(value => value.toLowerCase() === categoryLeaf.toLowerCase());
        const selectedCategory = matchingCategory || suggestedCategory;
        if (!matchingCategory && ![...categorySelect.options].some(option => option.value.toLowerCase() === selectedCategory.toLowerCase())) {
          categorySelect.add(new Option(selectedCategory, selectedCategory));
          const categoryOptions = $("productCategoryOptions");
          if (categoryOptions && ![...categoryOptions.options].some(option => option.value.toLowerCase() === selectedCategory.toLowerCase())) {
            categoryOptions.add(new Option(selectedCategory, selectedCategory));
          }
        }
        categorySelect.value = selectedCategory;
        categoryInput.value = selectedCategory;
        categoryInput.dataset.barcodeAutofilled = "true";
      }
    }

    if (referenceOffer) {
      const amount = Number(referenceOffer.price);
      if (String(referenceOffer.currency).toUpperCase() === "USD") {
        $("pPriceUsd").value = amount.toFixed(2);
        $("pPriceKhr").value = String(Math.round(amount * exchangeRate));
      } else {
        $("pPriceKhr").value = String(Math.round(amount));
        $("pPriceUsd").value = (amount / exchangeRate).toFixed(2);
      }
    }

    let imageNote = "";
    let referenceImageBlob = null;
    if (mayFillImage && productImageUrl && requestId === productBarcodeLookupSequence) {
      try {
        referenceImageBlob = await setProductImageFromUrl(productImageUrl, requestId, barcode, "catalog");
        if (referenceImageBlob) imageNote = lang === "km" ? " · បានទាញរូប Product ពិត" : " · Original product photo found";
      } catch (error) { console.warn("Catalog product image could not be prepared:", error); }
    }
    let aiImageUnavailable = false;
    let webImageSearchUnavailable = false;
    if (mayFillImage && referenceImageBlob && productName && requestId === productBarcodeLookupSequence) {
      setProductImageLoading("generate");
      try {
        await generateProductImageWithAI(productName, requestId, barcode);
        imageNote = lang === "km"
          ? " · AI កែលម្អរូបផលិតផលពិត ដោយរក្សាកញ្ចប់ដើម"
          : " · AI enhanced the real catalog photo while preserving its package";
      } catch (error) {
        aiImageUnavailable = true;
        console.warn("AI product image enhancement unavailable; keeping original catalog image:", error);
      }
    } else if (mayFillImage && (productName || barcode) && requestId === productBarcodeLookupSequence) {
      setProductImageLoading("search");
      try {
        const imageSearchName = productName || nameInput.value.trim();
        const imageResults = await searchProductImagesWithAI(imageSearchName, barcode, requestId);
        if (imageResults.length) imageNote = lang === "km"
          ? " · រកឃើញរូប Internet — សូមជ្រើសរើសរូបត្រឹមត្រូវខាងក្រោម"
          : " · Web photos found — choose the exact product image below";
      } catch (error) {
        webImageSearchUnavailable = true;
        console.warn("OpenAI product image search unavailable:", error);
      }
    }
    if (productName) {
      const priceNote = referenceOffer
        ? (lang === "km" ? " · បានបំពេញតម្លៃយោង សូមពិនិត្យតម្លៃលក់ក្នុងស្រុក" : " · Reference offer price filled; verify your local selling price")
        : (exactRetailerMatch
          ? (lang === "km" ? " · តម្លៃ Foodpanda $3.70 ជាតម្លៃយោងប៉ុណ្ណោះ សូមកំណត់តម្លៃលក់របស់ហាង" : " · Foodpanda listed price $3.70 is reference only; set your own store price")
          : (lang === "km" ? " · មិនមានតម្លៃលក់យោងទេ សូមបញ្ចូលតម្លៃដោយដៃ" : " · No reliable offer price; enter your selling price manually"));
      const imageFallbackNote = !imageNote && mayFillImage
        ? (webImageSearchUnavailable
          ? (lang === "km" ? " · OpenAI Image Search មិនទាន់ដំណើរការ៖ ត្រូវកំណត់ OPENAI_API_KEY នៅ Supabase" : " · Web image search needs OPENAI_API_KEY in Supabase")
          : (aiImageUnavailable
            ? (lang === "km" ? " · AI កែលម្អរូបមិនបានទេ ប៉ុន្តែរូប Catalog ដើមនៅដដែល" : " · AI enhancement failed; original catalog photo was kept")
            : (lang === "km" ? " · សូមជ្រើសរើសរូប Internet ខាងក្រោម ឬបញ្ចូលរូបដោយដៃ" : " · Choose a web image below or add a photo manually")))
        : "";
      renderBarcodeSuggestions(barcode, false);
      toast((lang === "km" ? "បានរកឃើញទំនិញ៖ " : "Product found: ") + (mayFillName ? productName : (lang === "km" ? "ឈ្មោះដែលអ្នកបញ្ចូលត្រូវបានរក្សាទុក" : "your product name was kept")) + priceNote + imageNote + imageFallbackNote);
    } else {
      renderBarcodeSuggestions(barcode, true, onlineMatches);
      toast(lang === "km" ? "បានស្កេន Barcode ហើយ ប៉ុន្តែមិនទាន់មានព័ត៌មានក្នុង Catalog ទេ។ Barcode ត្រូវបានរក្សាទុក អ្នកអាចបញ្ចូលឈ្មោះ និងព័ត៌មានដោយដៃបាន។" : "Barcode scanned and preserved, but no catalog details were found. You can enter the product information manually.");
    }
    } finally {
      if (requestId === productBarcodeLookupSequence) setProductImageLoading("");
    }
  }

  // 3. CAMERA BARCODE SCANNER (html5-qrcode)
  async function startBarcodeScanner(mode) {
    scanTargetMode = mode;
    $("scannerDialog").showModal();
    if (!window.Html5Qrcode) {
      $("qrReader").innerHTML = `<div class="empty" style="color:#fff">Loading camera scanner…</div>`;
      try {
        await loadHtml5Qrcode();
      } catch (error) {
        console.warn("YUKK POS scanner library load failed:", error);
        if ($("scannerDialog").open) $("qrReader").innerHTML = `<div class="empty" style="color:#fff">Camera scanner unavailable. Check your internet connection or use USB scanner.</div>`;
        return;
      }
    }
    if (!$("scannerDialog").open) return;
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
          lookupProductDetailsByBarcode(decodedText).catch(error => console.warn("Product barcode lookup failed:", error));
        } else if (scanTargetMode === "inventory") {
          inventoryBarcodeCallback?.(decodedText);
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
        ${canEdit ? `<button class="btn outline product-tool-btn" id="exportProducts" title="Export products" aria-label="Export products"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5"/><path d="M5 17v3h14v-3"/></svg><span>Export CSV</span></button><button class="btn outline product-tool-btn" id="importProducts" title="Import products" aria-label="Import products"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m-5 5 5-5 5 5"/><path d="M5 14v6h14v-6"/></svg><span>Import CSV</span></button><button class="btn outline product-tool-btn" id="manageCategories" title="Manage categories" aria-label="Manage categories"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/><circle cx="18" cy="18" r="2"/></svg><span>Categories</span></button><input id="productCsvFile" type="file" accept=".csv,text/csv" hidden><button class="btn primary product-tool-btn" id="addProduct"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>${t("add_product_btn")}</span></button>` : ""}
      </div>
      <div id="productSelectionToolbar" class="product-selection-toolbar">
        <span class="product-selection-hint">${lang === "km" ? "ចុចលើ Card ទំនិញ ដើម្បីជ្រើសរើស" : "Tap a product card to select it"}</span>
        <span id="productSelectionCount" class="product-selection-count" hidden></span>
        <div class="product-selection-actions">
          <button type="button" class="btn outline" id="clearSelectedProducts" hidden>${lang === "km" ? "សម្អាត" : "Clear Selection"}</button>
          ${isAdminOrOwner() ? `<button type="button" class="btn danger" id="deleteSelectedProducts" hidden>${lang === "km" ? "លុបដែលបានជ្រើស" : "Delete Selected"}</button>` : ""}
        </div>
      </div>
      <div id="productRows"></div>
    `;

    const selectedProductIds = new Set();
    const updateProductSelectionUi = () => {
      const count = selectedProductIds.size;
      const countLabel = $("productSelectionCount");
      const clearButton = $("clearSelectedProducts");
      const deleteButton = $("deleteSelectedProducts");
      if (countLabel) {
        countLabel.hidden = count === 0;
        countLabel.textContent = lang === "km" ? "បានជ្រើសរើស " + count + " មុខទំនិញ" : count + " selected";
      }
      if (clearButton) clearButton.hidden = count === 0;
      if (deleteButton) {
        deleteButton.hidden = count === 0;
        deleteButton.textContent = lang === "km" ? "លុប " + count + " មុខទំនិញ" : "Delete Selected (" + count + ")";
      }
    };
    const toggleProductSelection = id => {
      if (!id) return;
      if (selectedProductIds.has(id)) selectedProductIds.delete(id);
      else selectedProductIds.add(id);
      draw();
    };
    const draw = () => {
      const q = $("productSearch").value.toLowerCase();
      const rows = products.filter(p => (p.name + p.sku + p.category).toLowerCase().includes(q));
      const groupedRows = new Map();
      rows.forEach(p => {
        const rawCategory = String(p.category || "").trim();
        const categoryName = !rawCategory || rawCategory.toLowerCase() === "general" ? "Other" : rawCategory;
        if (!groupedRows.has(categoryName)) groupedRows.set(categoryName, []);
        groupedRows.get(categoryName).push(p);
      });
      const categoryGroups = [...groupedRows.entries()].sort((a,b) => a[0].localeCompare(b[0]));
      $("productRows").innerHTML = categoryGroups.length ? `
        <div class="product-category-groups">
          ${categoryGroups.map(([categoryName, categoryProducts]) => `
            <section class="product-category-group">
              <div class="product-category-heading">
                <span>${esc(categoryName)}</span>
                <small>${categoryProducts.length} ${categoryProducts.length === 1 ? "Product" : "Products"}</small>
              </div>
              <div class="product-management-list">
                ${categoryProducts.map(p => `
                  <article class="product-management-row ${p.is_active ? "" : "product-management-row-inactive"} ${selectedProductIds.has(p.id) ? "is-selected" : ""}" data-product-select-card="${p.id}" tabindex="0" aria-label="${esc(lang === "km" ? "ជ្រើសរើស " + p.name : "Select " + p.name)}" aria-pressed="${selectedProductIds.has(p.id) ? "true" : "false"}">
                    <span class="product-select-indicator" aria-hidden="true">${selectedProductIds.has(p.id) ? svgIcon("check") : ""}</span>
                    <div class="tile-image product-management-image" style="border-radius:12px;overflow:hidden;isolation:isolate"><div class="product-management-image-clip" style="width:100%;height:100%;overflow:hidden;border-radius:inherit;clip-path:inset(0 round 12px)">${p.image_url ? `<img src="${esc(p.image_url)}" alt="" style="display:block;width:100%;height:100%;object-fit:contain;border-radius:inherit;clip-path:inset(0 round 12px)">` : svgIcon("box")}</div></div>
                    <div class="tile-info product-management-info">
                      <b>${esc(p.name)}</b>
                      <small>${esc(p.sku)}</small>
                    </div>
                    <div class="product-management-numbers">
                      
                      <span class="product-price"><small>PRICE</small>${dualPrice(p.selling_price_usd ?? p.selling_price,p.selling_price_khr)}</span>
                      <span class="product-stock"><small>STOCK</small><b class="pill ${qty(p.id) <= 0 ? "out" : qty(p.id) <= p.min_stock ? "low" : ""}">${qty(p.id)}</b></span>
                    </div>
                    ${canEdit ? `<div class="product-management-actions"><button class="mini product-icon-action" data-edit="${p.id}" title="Edit product" aria-label="Edit product"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5M4 20l4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20Z"/></svg></button>${p.is_active ? '<button class="mini product-icon-action" data-label="'+p.id+'" title="Print barcode label" aria-label="Print barcode label"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v5H6zM6 17H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6zM8 17h2m2 0h1m2 0h1"/></svg><span>Label</span></button><button class="mini danger product-icon-action" data-product-disable="'+p.id+'" title="Deactivate product" aria-label="Deactivate product"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg></button>' : '<button class="mini product-icon-action" data-product-activate="'+p.id+'" title="Activate product" aria-label="Activate product"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg></button>'}${isAdminOrOwner() ? '<button class="mini danger product-icon-action" data-product-delete="'+p.id+'" title="Delete product permanently" aria-label="Delete product permanently"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg></button>' : ""}</div>` : ""}
                  </article>
                `).join("")}
              </div>
            </section>
          `).join("")}
        </div>
      ` : `<div class="empty">${t("no_data")}</div>`;
      updateProductSelectionUi();
    };

    draw();
    $("productSearch").oninput = draw;
    $("clearSelectedProducts")?.addEventListener("click", () => {
      selectedProductIds.clear();
      draw();
    });
    $("deleteSelectedProducts")?.addEventListener("click", async () => {
      if (!isAdminOrOwner()) return toast(lang === "km" ? "ត្រូវការ Admin ឬ Owner ដើម្បីលុបមុខទំនិញ" : "Only Admin or Owner can delete products", "error");
      const ids = [...selectedProductIds].filter(id => products.some(product => product.id === id));
      if (!ids.length) return;
      const promptText = lang === "km"
        ? "លុបមុខទំនិញចំនួន " + ids.length + " ជាអចិន្ត្រៃយ៍មែនទេ? ស្តុក និងប្រវត្តិចលនាស្តុកនឹងត្រូវលុប ប៉ុន្តែប្រវត្តិលក់ចាស់នឹងនៅរក្សាទុក។"
        : "Permanently delete " + ids.length + " selected products? Their inventory and stock movement history will be removed, while historical sales records are preserved.";
      if (!await yukkConfirm(promptText)) return;
      const button = $("deleteSelectedProducts");
      if (button) {
        button.disabled = true;
        button.textContent = lang === "km" ? "កំពុងលុប..." : "Deleting...";
      }
      let deletedCount = 0;
      const failures = [];
      try {
        for (const id of ids) {
          const product = products.find(item => item.id === id);
          const { error } = await cloud.rpc("admin_delete_product", { p_product_id: id });
          if (error) failures.push(product?.name || id);
          else deletedCount++;
        }
        if (deletedCount) {
          await refresh();
          selectedProductIds.clear();
          render();
        }
        if (failures.length) {
          toast(
            lang === "km"
              ? "បានលុប " + deletedCount + " មុខទំនិញ។ មិនអាចលុប " + failures.length + " មុខ៖ " + failures.slice(0, 3).join(", ")
              : "Deleted " + deletedCount + " products. Failed: " + failures.slice(0, 3).join(", "),
            "error"
          );
        } else {
          toast(lang === "km" ? "បានលុបមុខទំនិញ " + deletedCount + " ជាស្ថាពរ" : "Successfully deleted " + deletedCount + " products");
        }
      } catch (error) {
        fail(error);
      } finally {
        if (button?.isConnected) button.disabled = false;
      }
    });
    if (canEdit) {
      $("addProduct").onclick = () => openProduct();
      $("exportProducts").onclick = () => exportCsv("yukk-products.csv", [["Name","SKU","Category","Cost USD","Cost KHR","Price USD","Price KHR","Min Stock","Active"], ...products.map(p => [p.name,p.sku,p.category,p.cost_price_usd ?? p.cost_price,p.cost_price_khr,p.selling_price_usd ?? p.selling_price,p.selling_price_khr,p.min_stock,p.is_active])]);
      $("importProducts").onclick = () => $("productCsvFile").click();
      $("manageCategories").onclick = async () => {
        const categories = [...new Set(products.map(p => String(p.category || "General").trim()).filter(Boolean))].sort();
        if (!categories.length) return toast("No categories found");
        const chosen = await yukkPrompt(`Categories:\n${categories.map((c,i)=>`${i+1}. ${c}`).join("\n")}\nEnter category number to manage:`);
        const oldName = categories[Number(chosen)-1]; if (!oldName) return;
        const action = await yukkPrompt(`Manage "${oldName}". Type R to rename or D to move products to General:`);
        if (!action) return;
        try {
          if (action.toLowerCase() === "r") { const newName = await yukkPrompt("New category name:", oldName); if (!newName?.trim()) return; const { error } = await cloud.rpc("admin_update_product_category", { p_old_category: oldName, p_new_category: newName.trim() }); if (error) throw error; }
          else if (action.toLowerCase() === "d") { if (!await yukkConfirm(`Move all products in ${oldName} to General?`)) return; const { error } = await cloud.rpc("admin_update_product_category", { p_old_category: oldName, p_new_category: "General" }); if (error) throw error; }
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
        const selectionCard = e.target.closest("[data-product-select-card]");
        if (selectionCard && !e.target.closest("button, a, input, select, textarea")) {
          toggleProductSelection(selectionCard.dataset.productSelectCard);
          return;
        }
        const labelId = e.target.closest("[data-label]")?.dataset.label;
        if (labelId) { const product = products.find(p => p.id === labelId); if (product) printBarcodeLabel(product); return; }
        const editId = e.target.closest("[data-edit]")?.dataset.edit;
        if (editId) openProduct(products.find(p => p.id === editId));
        const disableId = e.target.closest("[data-product-disable]")?.dataset.productDisable;
        if (disableId && await yukkConfirm(lang === "km" ? "តើអ្នកចង់បិទដំណើរការមុខទំនិញនេះមែនទេ? អ្នកអាចបើកដំណើរការវាវិញបាន។" : "Deactivate this product? You can activate it again later.")) {
          const { error } = await cloud.rpc("admin_set_product_active", { p_product_id: disableId, p_is_active: false });
          if (error) return fail(error);
          await refresh(); render(); toast(lang === "km" ? "បានបិទដំណើរការមុខទំនិញ" : "Product deactivated");
          return;
        }
        const activateId = e.target.closest("[data-product-activate]")?.dataset.productActivate;
        if (activateId) {
          const { error } = await cloud.rpc("admin_set_product_active", { p_product_id: activateId, p_is_active: true });
          if (error) return fail(error);
          await refresh(); render(); toast(lang === "km" ? "បានបើកដំណើរការមុខទំនិញវិញ" : "Product activated");
          return;
        }
        const deleteId = e.target.closest("[data-product-delete]")?.dataset.productDelete;
        if (deleteId && isAdminOrOwner() && await yukkConfirm(lang === "km" ? "លុបមុខទំនិញនេះជាអចិន្ត្រៃយ៍មែនទេ? ស្តុក និងប្រវត្តិចលនាស្តុកនឹងត្រូវលុប ប៉ុន្តែប្រវត្តិលក់ចាស់នឹងនៅរក្សាទុក។" : "Permanently delete this product? Its inventory and stock movement history will be removed, while historical sales records are preserved.")) {
          const { error } = await cloud.rpc("admin_delete_product", { p_product_id: deleteId });
          if (error) return fail(error);
          await refresh(); render(); toast(lang === "km" ? "បានលុបមុខទំនិញជាស្ថាពរ" : "Product permanently deleted");
        }
      };
      $("productRows").onkeydown = e => {
        const card = e.target.closest("[data-product-select-card]");
        if (!card || e.target !== card || !["Enter", " "].includes(e.key)) return;
        e.preventDefault();
        toggleProductSelection(card.dataset.productSelectCard);
      };
    }
  }

  function openProduct(p = null) {
    if (!hasPermission("products.manage")) return toast("Product management permission required");
    $("productForm").reset();
    const productErrorBox = $("productFormError");
    if (productErrorBox) { productErrorBox.hidden = true; productErrorBox.textContent = ""; }
    $("productId").value = p?.id || "";
    $("productModalTitle").textContent = p ? (lang === "km" ? "កែប្រែទំនិញ" : "Edit Product") : (lang === "km" ? "បន្ថែមទំនិញថ្មី" : "Add New Product");
    $("pName").value = p?.name || "";
    $("pName").dataset.barcodeAutofilled = "false";
    productBarcodeLookupSequence++;
    $("pSku").value = p?.sku || "";
    const categorySelect = $("pCategory");
    const categoryNames = [...new Set(products.map(x => String(x.category || "").trim()).filter(name => name && name.toLowerCase() !== "general"))].sort((a,b) => a.localeCompare(b));
    const selectedCategory = String(p?.category || "").trim();
    if (selectedCategory && selectedCategory.toLowerCase() !== "general" && !categoryNames.includes(selectedCategory)) categoryNames.unshift(selectedCategory);
    categorySelect.innerHTML = [...categoryNames, "General"].map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join("");
    categorySelect.value = selectedCategory && selectedCategory.toLowerCase() !== "general" ? selectedCategory : "General";
    const categoryInput = $("pCategoryInput");
    const categoryOptions = $("productCategoryOptions");
    categoryInput.value = selectedCategory.toLowerCase() === "general" ? "" : selectedCategory;
    categoryInput.dataset.barcodeAutofilled = "false";
    categoryOptions.innerHTML = categoryNames.map(name => `<option value="${esc(name)}"></option>`).join("");
    const categoryTrigger = $("productCategoryTrigger");
    const categoryMenu = $("productCategoryPopover");
    categoryInput.oninput = () => {
      const typed = categoryInput.value.trim();
      const existing = [...categorySelect.options].find(option => option.value.toLowerCase() === typed.toLowerCase());
      if (existing) categorySelect.value = existing.value;
      renderProductCategoryMenu(typed);
      if (categoryTrigger.getAttribute("aria-expanded") !== "true") {
        categoryMenu.style.setProperty("position", "absolute", "important");
        categoryMenu.style.setProperty("z-index", "10000", "important");
        categoryMenu.style.setProperty("display", "flex", "important");
        positionProductCategoryMenu();
        categoryTrigger.setAttribute("aria-expanded", "true");
      }
    };
    categoryInput.onchange = () => {
      const typed = categoryInput.value.trim();
      const existing = [...categorySelect.options].find(option => option.value.toLowerCase() === typed.toLowerCase());
      if (existing) { categorySelect.value = existing.value; categoryInput.value = existing.value; }
      else if (typed) { categorySelect.add(new Option(typed, typed)); categorySelect.value = typed; }
    };
    const closeProductCategoryMenu = () => {
      categoryTrigger.setAttribute("aria-expanded", "false");
      categoryMenu.style.setProperty("display", "none", "important");
    };
    const positionProductCategoryMenu = () => {
      if (!categoryTrigger.isConnected || !categoryMenu.isConnected) return;
      // Anchor to the full Category field (text input + list button), not the small arrow button.
      const categoryControl = categoryTrigger.closest(".product-category-control");
      if (!categoryControl) return;
      // The menu is absolutely anchored inside the Category control for reliable iOS scrolling.
      categoryMenu.style.setProperty("left", "0", "important");
      categoryMenu.style.setProperty("top", "calc(100% + 5px)", "important");
      categoryMenu.style.setProperty("width", "100%", "important");
      categoryMenu.style.setProperty("max-height", "min(210px, 32vh)", "important");
    };
    const renderProductCategoryMenu = (searchTerm = "") => {
      const allNames = [...categorySelect.options].map(option => option.value).filter(name => name && name.toLowerCase() !== "general");
      const query = String(searchTerm || "").trim().toLocaleLowerCase();
      const names = query ? allNames.filter(name => name.toLocaleLowerCase().includes(query)) : allNames;
      categoryMenu.innerHTML = (names.length ? names.map(name => `
        <div class="category-permission-row" role="option" aria-selected="${name === categorySelect.value ? "true" : "false"}">
          <button type="button" class="category-permission-name" data-category-select="${esc(name)}">${esc(name)}</button>
          <button type="button" class="category-delete-icon" data-category-delete="${esc(name)}" aria-label="Delete ${esc(name)}" title="Delete category" ${name === "General" ? "disabled" : ""}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/></svg>
          </button>
        </div>`).join("") : `<div class="category-empty-state">${lang === "km" ? (query ? "រកមិនឃើញ Category ដែលត្រូវគ្នាទេ" : "មិនទាន់មាន Category") : (query ? "No matching categories" : "No categories yet")}</div>`);
    };
    renderProductCategoryMenu();
    categoryTrigger.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      const opening = categoryTrigger.getAttribute("aria-expanded") !== "true";
      closeProductCategoryMenu();
      if (!opening) return;
      renderProductCategoryMenu("");
      categoryMenu.style.setProperty("position", "absolute", "important");
      categoryMenu.style.setProperty("z-index", "10000", "important");
      categoryMenu.style.setProperty("display", "flex", "important");
      positionProductCategoryMenu();
      categoryTrigger.setAttribute("aria-expanded", "true");
    };
    categoryMenu.onpointerdown = event => {
      if (event.target.closest("[data-category-select]")) event.preventDefault();
    };
    categoryMenu.onclick = async event => {
      event.stopPropagation();
      const selectButton = event.target.closest("[data-category-select]");
      if (selectButton) {
        categorySelect.value = selectButton.dataset.categorySelect;
        categoryInput.value = categorySelect.value;
        renderProductCategoryMenu();
        closeProductCategoryMenu();
        return;
      }
      const deleteButton = event.target.closest("[data-category-delete]");
      if (!deleteButton || deleteButton.disabled) return;
      const oldName = deleteButton.dataset.categoryDelete;
      if (!oldName || oldName.toLowerCase() === "general") return;
      if (!await yukkConfirm((lang === "km" ? "លុបប្រភេទ " : "Delete category ") + oldName + (lang === "km" ? "? ទំនិញទាំងអស់នឹងត្រូវដកចេញពី Category នេះ។" : "? Products will be moved to the default category."))) return;
      try {
        deleteButton.disabled = true;
        const { error } = await cloud.rpc("admin_update_product_category", { p_old_category: oldName, p_new_category: "General" });
        if (error) throw error;
        if (categorySelect.value === oldName) { categorySelect.value = "General"; categoryInput.value = ""; }
        categorySelect.querySelectorAll("option").forEach(option => { if (option.value === oldName) option.remove(); });
        await refresh();
        renderProductCategoryMenu();
        toast(lang === "km" ? "បានលុប Category ហើយ" : "Category deleted");
      } catch (error) { fail(error); }
    };
    if (!document._yukkProductCategoryOutsideBound) {
      document._yukkProductCategoryOutsideBound = true;
      document.addEventListener("click", event => {
        if (event.target?.closest?.("#productCategoryTrigger, #productCategoryPopover")) return;
        closeProductCategoryMenu();
      });
      window.addEventListener("resize", () => {
        const trigger = document.getElementById("productCategoryTrigger");
        const menu = document.getElementById("productCategoryPopover");
        if (trigger?.getAttribute("aria-expanded") === "true" && menu?.isConnected) positionProductCategoryMenu();
      });
      window.addEventListener("scroll", () => {
        const trigger = document.getElementById("productCategoryTrigger");
        const menu = document.getElementById("productCategoryPopover");
        if (trigger?.getAttribute("aria-expanded") === "true" && menu?.isConnected) positionProductCategoryMenu();
      }, true);
    }
    categoryInput.addEventListener("blur", () => {
      const name = categoryInput.value.trim();
      if (!name) { categorySelect.value = "General"; categoryInput.value = ""; return; }
      const existing = [...categorySelect.options].find(option => option.value.toLowerCase() === name.toLowerCase());
      if (existing) { categorySelect.value = existing.value; categoryInput.value = existing.value; }
      else { categorySelect.add(new Option(name, name)); categorySelect.value = name; }
      renderProductCategoryMenu();
    });
    $("pCostUsd").value = p ? Number(hasPermission("finance.view") ? (p.cost_price_usd ?? p.cost_price ?? 0) : 0).toFixed(2) : "";
    $("pCostKhr").value = p ? String(Math.round(hasPermission("finance.view") ? (p.cost_price_khr ?? 0) : 0)) : "";
    $("pCostUsd").disabled = !hasPermission("finance.view");
    $("pCostKhr").disabled = !hasPermission("finance.view");
    $("pCostUsd").closest("label")?.classList.toggle("hidden", !hasPermission("finance.view"));
    $("pCostKhr").closest("label")?.classList.toggle("hidden", !hasPermission("finance.view"));
    $("pPriceUsd").value = p ? Number(p.selling_price_usd ?? p.selling_price ?? 0).toFixed(2) : "";
    $("pPriceKhr").value = p ? String(Math.round(p.selling_price_khr ?? 0)) : "";
    $("pMin").value = p ? (p.min_stock ?? 5) : "";
    $("pStock").value = p ? qty(p.id) : "";
    $("pBranch").innerHTML = branches.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join("");
    $("pBranch").value = currentBranch || "";
    const preview = $("pImagePreview");
    setProductImageLoading("");
    if (preview.dataset.objectUrl) { URL.revokeObjectURL(preview.dataset.objectUrl); delete preview.dataset.objectUrl; }
    preview.src = p?.image_url || ""; preview.style.display = p?.image_url ? "block" : "none";
    $("pImage").dataset.autoSelected = "false";
    $("pImage").dataset.imageSource = "";
    const productCameraInput = $("pImageCamera");
    productCameraInput.value = "";
    productCameraInput.onchange = async () => {
      const capturedPhoto = productCameraInput.files?.[0];
      if (!capturedPhoto) return;

      // Preserve the single camera photo as the product image immediately.
      const transfer = new DataTransfer();
      transfer.items.add(capturedPhoto);
      $("pImage").dataset.deferAiEnhancement = "true";
      $("pImage").files = transfer.files;
      $("pImage").dispatchEvent(new Event("change", { bubbles: true }));

      toast(lang === "km" ? "AI កំពុងស្គាល់ផលិតផលពីរូបថត..." : "AI is identifying the product from your photo...");
      const barcodeRead = (async () => {
        try {
          await loadHtml5Qrcode();
          const photoDecoder = new Html5Qrcode("qrReader");
          try { return String(await photoDecoder.scanFile(capturedPhoto, false) || "").trim(); }
          finally { await photoDecoder.clear().catch(() => {}); }
        } catch (error) {
          console.warn("Barcode decoding from product photo unavailable:", error);
          return "";
        }
      })();

      let visualProduct = null;
      try {
        visualProduct = await identifyProductFromPhoto(capturedPhoto);
      } catch (error) {
        console.warn("AI visual product recognition failed:", error);
      }
      const decodedBarcode = await barcodeRead;
      const aiBarcode = String(visualProduct?.barcode || "").replace(/\D/g, "");
      let barcode = decodedBarcode || ([8, 12, 13, 14].includes(aiBarcode.length) ? aiBarcode : "");
      if (!barcode && visualProduct?.product_name) {
        barcode = await findBarcodeForVisualProduct(visualProduct);
      }

      if (visualProduct?.product_name) {
        const brand = String(visualProduct.brand || "").trim();
        const variant = String(visualProduct.variant || "").trim();
        const size = String(visualProduct.size || "").trim();
        let identifiedName = String(visualProduct.product_name).trim();
        if (brand && !identifiedName.toLowerCase().includes(brand.toLowerCase())) identifiedName = brand + " " + identifiedName;
        if (variant && !identifiedName.toLowerCase().includes(variant.toLowerCase())) identifiedName += " " + variant;
        if (size && !identifiedName.toLowerCase().includes(size.toLowerCase())) identifiedName += " " + size;
        if (!$("pName").value.trim() || $("pName").dataset.barcodeAutofilled === "true") {
          $("pName").value = identifiedName;
          $("pName").dataset.barcodeAutofilled = "true";
        }
        if (visualProduct.category && (!$("pCategoryInput").value.trim() || $("pCategoryInput").dataset.barcodeAutofilled === "true")) {
          $("pCategoryInput").value = String(visualProduct.category).trim();
          $("pCategoryInput").dataset.barcodeAutofilled = "true";
        }
      }

      const packagingDetails = visualProduct ? {
        type: String(visualProduct.packaging_type || "unknown"),
        material: String(visualProduct.packaging_material || "unknown"),
        shape: String(visualProduct.packaging_shape || ""),
        color: String(visualProduct.packaging_color || ""),
        closure: String(visualProduct.cap_or_closure || ""),
        net_quantity: String(visualProduct.net_quantity || "")
      } : null;
      const packagingLabel = packagingDetails && packagingDetails.type !== "unknown"
        ? (lang === "km" ? " · ប្រភេទកញ្ចប់៖ " : " · Packaging: ") + packagingDetails.type + (packagingDetails.material !== "unknown" ? " / " + packagingDetails.material : "")
        : "";
      if (barcode) {
        $("pSku").value = barcode;
        $("pSku").dispatchEvent(new Event("input", { bubbles: true }));
        await lookupProductDetailsByBarcode(barcode, { preserveDetectedFields: true }).catch(error => console.warn("Photo product lookup failed:", error));
        if (visualProduct?.product_name) {
          toast((lang === "km" ? "AI ស្គាល់៖ " : "AI identified: ") + $("pName").value + packagingLabel + (lang === "km" ? " · បានរកឃើញ Barcode " : " · Barcode ") + barcode);
        }
      } else if (visualProduct?.product_name) {
        const confidence = Number(visualProduct.confidence || 0);
        toast((lang === "km" ? "AI ស្គាល់ផលិតផល៖ " : "AI identified product: ") + $("pName").value +
          (confidence > 0 && confidence < 0.55
            ? (lang === "km" ? " · សូមពិនិត្យឈ្មោះឡើងវិញ" : " · Please verify the suggested name")
            : (lang === "km" ? " · រក Barcode មិនឃើញ សូមស្កេន ឬបញ្ចូលដោយដៃ" : " · Barcode not readable; scan or enter it manually")) + packagingLabel);
      } else {
        toast(lang === "km"
          ? "AI មិនអាចស្គាល់ផលិតផលពីរូបនេះបានទេ។ សូមថតឱ្យឃើញម៉ាក និងអក្សរលើកញ្ចប់ច្បាស់ៗ។"
          : "AI could not identify this product. Retake the photo with the brand and package text clearly visible.");
      }

      // Run image enhancement only after recognition finishes; never send two full-size photos at once.
      const imageInput = $("pImage");
      const enhancementRequestId = productBarcodeLookupSequence;
      imageInput.dataset.autoSelected = "true";
      setProductImageLoading("generate");
      try {
        const enhanced = await generateProductImageWithAI($("pName").value.trim(), enhancementRequestId, $("pSku").value.trim(), packagingDetails);
        if (enhanced && enhancementRequestId === productBarcodeLookupSequence) {
          imageInput.dataset.imageSource = "ai";
          toast(lang === "km" ? "បានស្គាល់ និងកែលម្អរូបផលិតផលរួចរាល់" : "Product recognized and photo enhanced");
        }
      } catch (error) {
        if (enhancementRequestId === productBarcodeLookupSequence) {
          imageInput.dataset.autoSelected = "false";
          imageInput.dataset.imageSource = "manual";
          toast((lang === "km" ? "មិនអាចកែលម្អរូបបានទេ៖ " : "Image enhancement failed: ") + (error?.message || "Unknown error"));
        }
      } finally {
        if (enhancementRequestId === productBarcodeLookupSequence) setProductImageLoading("");
      }
    };
    $("pImage").onchange = async () => {
      const imageInput = $("pImage");
      const f = imageInput.files?.[0];
      setProductImageLoading("");
      imageInput.dataset.autoSelected = "false";
      imageInput.dataset.imageSource = "manual";
      if (!f) return;
      if (preview.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl);
      preview.dataset.objectUrl = URL.createObjectURL(f);
      preview.src = preview.dataset.objectUrl;
      preview.alt = "Uploaded product image preview";
      preview.style.display = "block";

      if (imageInput.dataset.deferAiEnhancement === "true") {
        imageInput.dataset.deferAiEnhancement = "false";
        return;
      }

      // Automatically retouch directly uploaded photos while preserving the exact package.
      const requestId = ++productBarcodeLookupSequence;
      const barcode = $("pSku").value.trim();
      imageInput.dataset.autoSelected = "true";
      setProductImageLoading("generate");
      try {
        const generated = await generateProductImageWithAI($("pName").value.trim(), requestId, barcode);
        if (generated && requestId === productBarcodeLookupSequence) {
          imageInput.dataset.imageSource = "ai";
          toast(lang === "km" ? "បានកែលម្អរូប Product រួចរាល់" : "Product image enhanced successfully");
        }
      } catch (error) {
        if (requestId === productBarcodeLookupSequence) {
          imageInput.dataset.autoSelected = "false";
          imageInput.dataset.imageSource = "manual";
          toast((lang === "km" ? "មិនអាច Generate រូបបានទេ៖ " : "Image enhancement failed: ") + (error?.message || "Unknown error"), "error");
        }
      } finally {
        if (requestId === productBarcodeLookupSequence) setProductImageLoading("");
      }
    };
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
      p_category: $("pCategoryInput").value.trim() || "General",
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
      <div class="inventory-toolbar-stack">
        <div class="toolbar inventory-toolbar inventory-search-toolbar"><input id="inventorySearch" placeholder="Search product / SKU">${canAdjust ? `<button type="button" class="btn primary inventory-scan-btn" id="inventoryBarcodeAdjust"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v2M4 17v2a1 1 0 0 0 1 1h3m8 0h3a1 1 0 0 0 1-1v-2"/><path d="M7 12h10M12 7v10"/></svg><span>${lang === "km" ? "ស្កេនបាកូដ" : "Scan Barcode"}</span></button>` : ""}</div>
        <div class="toolbar inventory-toolbar inventory-actions-toolbar"><button class="btn outline" id="exportInventory">Export CSV</button>${canTransfer ? `<button class="btn outline" id="stockTransfer">Stock Transfer</button>` : ""}${canAdjust ? `<button type="button" class="btn outline inventory-check-btn" id="stockTake"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 4h8a2 2 0 0 1 2 2v15H6V6a2 2 0 0 1 2-2Z"/><path d="M9 4V2h6v2m-6 8 2 2 5-5m-5 9h5"/></svg><span>${lang === "km" ? "ត្រួតពិនិត្យស្តុក" : "Inventory Check"}</span></button>` : ""}</div>
      </div>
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
        const target = await yukkPrompt(`Transfer to branch:\n${targets.map((b,i)=>`${i+1}. ${b.name}`).join("\n")}\nEnter number:`);
        const dest = targets[Number(target)-1]; if (!dest) return;
        const sku = await yukkPrompt("Enter product SKU / barcode:"); if (!sku) return;
        const product = products.find(p => p.sku.toLowerCase() === sku.trim().toLowerCase()); if (!product) return toast("Product not found");
        const n = Number(await yukkPrompt(`Quantity to transfer (available ${qty(product.id)}):`, "1"));
        if (!Number.isInteger(n) || n <= 0 || n > qty(product.id)) return toast("Invalid quantity / insufficient stock");
        const note = await yukkPrompt("Reference / note (optional):", "Branch transfer") || "Branch transfer";
        try { const { error } = await cloud.rpc("yukk_stock_transfer", { p_from_branch_id: currentBranch, p_to_branch_id: dest.id, p_product_id: product.id, p_quantity: n, p_reference: note }); if (error) throw error; await logActivity("stock_transfer", "inventory", { product_id: product.id, quantity: n, from_branch_id: currentBranch, to_branch_id: dest.id }); await refresh(); render(); toast("Stock transferred"); } catch (err) { fail(err); }
      };
    }
    if (canAdjust) {
      $("stockTake").onclick = async () => {
        const sku = await yukkPrompt("Enter product SKU / barcode to count:"); if (!sku) return;
        const product = products.find(p => p.sku.toLowerCase() === sku.trim().toLowerCase()); if (!product) return toast("Product not found");
        const counted = Number(await yukkPrompt(`Physical counted quantity for ${product.name}:`, String(qty(product.id))));
        if (!Number.isInteger(counted) || counted < 0) return toast("Enter a valid whole number");
        const note = await yukkPrompt("Stock take note (optional):", "Stock take") || "Stock take";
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
    if (canAdjust) {
      const dialog = $("inventoryBarcodeDialog");
      const barcodeInput = $("inventoryBarcodeInput");
      const productPreview = $("inventoryBarcodeProduct");
      const status = $("inventoryBarcodeStatus");
      const productName = $("inventoryBarcodeProductName");
      const productSku = $("inventoryBarcodeProductSku");
      const currentStock = $("inventoryBarcodeCurrentStock");
      const movementTypeInput = $("inventoryMovementType");
      const quantityInput = $("inventoryMovementQuantity");
      const noteInput = $("inventoryMovementNote");
      const afterStock = $("inventoryBarcodeAfterStock");
      const saveButton = $("inventoryBarcodeSave");
      let selectedInventoryProduct = null;

      const updateInventoryMovementPreview = () => {
        const amount = Number(quantityInput.value);
        const validAmount = Number.isInteger(amount) && amount > 0;
        const current = selectedInventoryProduct ? qty(selectedInventoryProduct.id) : 0;
        const delta = movementTypeInput.value === "stock_in" ? amount : -amount;
        const next = current + delta;
        afterStock.textContent = lang === "km"
          ? `ស្តុកក្រោយកែប្រែ៖ ${validAmount ? next.toLocaleString() : "—"}`
          : `Stock after movement: ${validAmount ? next.toLocaleString() : "—"}`;
        const invalid = !validAmount || next < 0;
        afterStock.classList.toggle("is-invalid", invalid);
        saveButton.disabled = !selectedInventoryProduct || invalid;
      };

      const setInventoryMovementType = (type) => {
        movementTypeInput.value = type;
        dialog.querySelectorAll("[data-inventory-movement]").forEach(button => {
          const active = button.dataset.inventoryMovement === type;
          button.classList.toggle("active", active);
          button.setAttribute("aria-pressed", active ? "true" : "false");
        });
        updateInventoryMovementPreview();
      };

      const resolveInventoryBarcode = (rawBarcode) => {
        const barcode = String(rawBarcode || "").trim();
        if (!barcode) return;
        barcodeInput.value = barcode;
        const product = products.find(item => String(item.sku || "").trim().toLowerCase() === barcode.toLowerCase());
        if (!product) {
          selectedInventoryProduct = null;
          productPreview.hidden = true;
          status.hidden = false;
          status.textContent = lang === "km" ? "រកមិនឃើញមុខទំនិញដែលមានបាកូដនេះទេ។" : "No product found for this barcode.";
          updateInventoryMovementPreview();
          toast(lang === "km" ? "រកមិនឃើញមុខទំនិញ" : "Product not found");
          return;
        }
        selectedInventoryProduct = product;
        const available = qty(product.id);
        productName.textContent = product.name || "—";
        productSku.textContent = product.sku || barcode;
        currentStock.textContent = available.toLocaleString();
        productPreview.hidden = false;
        status.hidden = true;
        updateInventoryMovementPreview();
        quantityInput.focus();
        quantityInput.select();
      };

      inventoryBarcodeCallback = resolveInventoryBarcode;
      $("inventoryBarcodeAdjust").onclick = () => {
        selectedInventoryProduct = null;
        barcodeInput.value = "";
        quantityInput.value = "1";
        noteInput.value = "";
        productPreview.hidden = true;
        status.hidden = true;
        setInventoryMovementType("stock_in");
        dialog.showModal();
        barcodeInput.focus();
      };
      $("inventoryCameraScan").onclick = () => startBarcodeScanner("inventory");
      barcodeInput.onkeydown = event => {
        if (event.key === "Enter") {
          event.preventDefault();
          resolveInventoryBarcode(barcodeInput.value);
        }
      };
      barcodeInput.oninput = () => {
        if (selectedInventoryProduct && barcodeInput.value.trim().toLowerCase() !== String(selectedInventoryProduct.sku || "").trim().toLowerCase()) {
          selectedInventoryProduct = null;
          productPreview.hidden = true;
          updateInventoryMovementPreview();
        }
      };
      dialog.querySelectorAll("[data-inventory-movement]").forEach(button => {
        button.onclick = () => setInventoryMovementType(button.dataset.inventoryMovement);
      });
      quantityInput.oninput = updateInventoryMovementPreview;
      $("inventoryBarcodeCancel").onclick = () => dialog.close();
      $("inventoryBarcodeClose").onclick = () => dialog.close();
      dialog.onclose = () => {
        if (scanTargetMode === "inventory" && $("scannerDialog").open) stopBarcodeScanner();
        inventoryBarcodeCallback = null;
      };
      $("inventoryBarcodeForm").onsubmit = async event => {
        event.preventDefault();
        if (!selectedInventoryProduct) return toast(lang === "km" ? "សូមស្កេនបាកូដមុខទំនិញជាមុន" : "Scan a product barcode first");
        const quantity = Number(quantityInput.value);
        const movementType = movementTypeInput.value;
        if (!Number.isInteger(quantity) || quantity <= 0) return toast(lang === "km" ? "សូមបញ្ចូលចំនួនគត់ធំជាងសូន្យ" : "Enter a positive whole number");
        if (movementType === "stock_out" && quantity > qty(selectedInventoryProduct.id)) {
          return toast(lang === "km" ? "ស្តុកមិនគ្រប់គ្រាន់" : "Insufficient stock");
        }
        saveButton.disabled = true;
        try {
          const { error } = await cloud.rpc("admin_record_stock_movement", {
            p_branch_id: currentBranch,
            p_product_id: selectedInventoryProduct.id,
            p_movement_type: movementType,
            p_quantity: quantity,
            p_note: noteInput.value.trim() || null
          });
          if (error) throw error;
          const savedName = selectedInventoryProduct.name;
          dialog.close();
          await refresh();
          render();
          toast(lang === "km"
            ? (movementType === "stock_in" ? `បានបញ្ចូលស្តុក ${quantity} · ${savedName}` : `បានដកស្តុក ${quantity} · ${savedName}`)
            : (movementType === "stock_in" ? `Stock in saved: +${quantity} · ${savedName}` : `Stock out saved: −${quantity} · ${savedName}`));
        } catch (error) {
          fail(error);
          saveButton.disabled = false;
        }
      };
    }
        const history = stockMovements.filter(m => m.branch_id === currentBranch);
    const inventoryValue = rows.reduce((sum, x) => sum + Number(x.quantity || 0) * Number(x.products?.cost_price || 0), 0);
    root.insertAdjacentHTML("beforeend", `
      ${hasPermission("finance.view") ? `<div class="stat-card" style="margin-top:16px"><div class="stat-top"><span>Inventory Value · ${esc(branchName())}</span><span class="stat-icon">${currencySymbol()}</span></div><div class="stat-value">${money(inventoryValue)}</div><div class="stat-foot">Quantity × Cost Price</div></div>` : ""}
      <div class="panel" style="margin-top:18px"><div class="section-row"><h2>Inventory History</h2><div class="row-actions"><input id="movementSearch" placeholder="Filter movement history"><button class="btn outline" id="exportMovements">Export CSV</button></div></div>
        <div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Product</th><th>Type</th><th>Change</th><th>Reference</th></tr></thead><tbody>
          ${history.map(m => { const product = products.find(p => p.id === m.product_id); return `<tr><td>${new Date(m.created_at).toLocaleString()}</td><td>${esc(product?.name || m.product_id)}</td><td>${esc(({stock_in: lang === "km" ? "ស្តុកចូល" : "Stock In", stock_out: lang === "km" ? "ស្តុកចេញ" : "Stock Out"})[m.movement_type] || m.movement_type || "adjustment")}</td><td>${Number(m.quantity_delta) > 0 ? "+" : ""}${m.quantity_delta}</td><td>${esc(m.reference || "—")}</td></tr>`; }).join("") || `<tr><td colspan="5" class="empty">${t("no_data")}</td></tr>`}
        </tbody></table></div>
      </div>`);
    $("exportMovements").onclick = () => exportCsv("yukk-stock-movements.csv", [["Date","Product","Movement","Quantity Delta","Reference"], ...history.map(m => [m.created_at, products.find(p => p.id === m.product_id)?.name, m.movement_type, m.quantity_delta, m.reference])]);
    $("movementSearch").oninput = () => { const term = $("movementSearch").value.toLowerCase(); root.querySelectorAll(".panel:last-child tbody tr").forEach(tr => tr.hidden = !tr.textContent.toLowerCase().includes(term)); };
  }

  // 6. SALES HISTORY & PRINTABLE RECEIPT
  function salesPage(root) {
    const rows = sales.filter(s => s.branch_id === currentBranch);
    root.innerHTML = `
      <div class="toolbar inventory-toolbar">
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
                  <td><button type="button" class="mini" data-print-sale="${s.id}">${svgIcon("print")}<span>Print</span></button></td>
                  ${profile?.role === "admin" ? `<td>${s.payment_status !== "void" ? `<button class="mini danger" data-void-sale="${s.id}">${lang === "km" ? "បោះបង់" : "Void"}</button>` : `<span class="muted">—</span>`}</td>` : ""}
                </tr>
              `).join("") || `<tr><td colspan="4" class="empty">${t("no_data")}</td></tr>`}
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
          if (!await yukkConfirm(warning)) return;
          const reason = await yukkPrompt(lang === "km" ? "មូលហេតុនៃការបោះបង់ Order:" : "Reason for voiding this order:");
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

      let html = '<div class="report-filter-toolbar inventory-toolbar">' +
        '<label class="report-date-field">' + label("ចាប់ពី","From") + '<input type="date" id="reportFrom" value="' + fromDate + '"></label>' +
        '<label class="report-date-field">' + label("ដល់","To") + '<input type="date" id="reportTo" value="' + toDate + '"></label>' +
        '<button class="btn outline report-export-btn" id="exportReport">Export CSV</button></div>' +
        '<div class="section-row"><h2>' + t("nav_reports") + ' — ' + esc(branchName()) + '</h2>' +
        '<button type="button" class="btn outline" id="printReport">' + svgIcon("print") + '<span>' + label("បោះពុម្ពរបាយការណ៍","Print Report") + '</span></button></div>' +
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
          '<label class="field-label">' + label("ប្រភេទរង","Category") + '<div class="finance-category-control product-category-control"><input id="financeCategoryInput" type="text" list="financeCategoryOptions" placeholder="' + label("បញ្ចូលឈ្មោះ Category","Enter category name") + '" autocomplete="off"><button type="button" class="finance-category-save" id="addFinanceCategory" title="' + label("រក្សាទុក Category","Save category") + '" aria-label="Save category">' + svgIcon("save") + '</button><button type="button" class="category-picker-trigger" id="financeCategoryTrigger" aria-label="Show categories" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button><div id="financeCategoryList" class="category-permission-popover" style="display:none" role="listbox"></div></div><datalist id="financeCategoryOptions"></datalist><select id="financeCategory" required aria-label="Finance category" class="finance-category-hidden"><option value="">' + label("ជ្រើសរើសប្រភេទ","Select category") + '</option>' + [...new Set((financeCategoryTableReady ? financeCategories.filter(c => c.branch_id === currentBranch).map(c => c.name) : expenseRecords.filter(e => e.branch_id === currentBranch).map(e => e.category)).map(c => String(c || "").trim()).filter(Boolean))].sort((a,b) => a.localeCompare(b)).map(c => '<option value="' + esc(c) + '">' + esc(c) + '</option>').join("") + '</select></label>' +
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

      const financeCategory = $("financeCategory");
      const financeCategoryInput = $("financeCategoryInput");
      const financeCategoryList = $("financeCategoryList");
      const financeCategoryTrigger = $("financeCategoryTrigger");
      if (financeCategory && financeCategoryInput && financeCategoryList && financeCategoryTrigger) {
        const closeFinanceCategoryMenu = () => {
          financeCategoryTrigger.setAttribute("aria-expanded", "false");
          financeCategoryList.style.setProperty("display", "none", "important");
        };
        const renderFinanceCategoryMenu = () => {
          const names = [...financeCategory.options].map(option => option.value).filter(Boolean).sort((x,y)=>x.localeCompare(y));
          $("financeCategoryOptions").innerHTML = names.map(name => '<option value="' + esc(name) + '"></option>').join("");
          financeCategoryList.innerHTML = names.length ? names.map(name => '<div class="category-permission-row" role="option" aria-selected="' + (name === financeCategory.value ? "true" : "false") + '"><button type="button" class="category-permission-name" data-finance-category="' + esc(name) + '">' + esc(name) + '</button><button type="button" class="category-delete-icon" data-finance-delete-category="' + esc(name) + '" aria-label="' + label("លុប","Delete") + ' ' + esc(name) + '" title="' + label("លុប Category","Delete category") + '">' + svgIcon("trash") + '</button></div>').join("") : '<div class="category-empty-state">' + label("មិនទាន់មាន Category","No categories yet") + '</div>';
        };
        const syncFinanceCategoryUi = () => renderFinanceCategoryMenu();
        financeCategoryInput.oninput = () => {
          const match = [...financeCategory.options].find(option => option.value.toLowerCase() === financeCategoryInput.value.trim().toLowerCase());
          if (match) { financeCategory.value = match.value; renderFinanceCategoryMenu(); }
        };
        financeCategoryInput.onchange = () => {
          const typed = financeCategoryInput.value.trim();
          const match = [...financeCategory.options].find(option => option.value.toLowerCase() === typed.toLowerCase());
          if (match) { financeCategory.value = match.value; financeCategoryInput.value = match.value; renderFinanceCategoryMenu(); }
        };
        financeCategoryTrigger.onclick = event => {
          event.preventDefault(); event.stopPropagation();
          const opening = financeCategoryTrigger.getAttribute("aria-expanded") !== "true";
          closeFinanceCategoryMenu();
          if (!opening) return;
          financeCategoryList.style.setProperty("position", "absolute", "important");
          financeCategoryList.style.setProperty("z-index", "10000", "important");
          financeCategoryList.style.setProperty("display", "flex", "important");
          financeCategoryList.style.setProperty("left", "0", "important");
          financeCategoryList.style.setProperty("top", "calc(100% + 5px)", "important");
          financeCategoryList.style.setProperty("width", "100%", "important");
          financeCategoryList.style.setProperty("max-height", "min(220px, 32vh)", "important");
          financeCategoryTrigger.setAttribute("aria-expanded", "true");
        };
        $("addFinanceCategory").onclick = async () => {
          const name = financeCategoryInput.value.trim();
          if (!name) return toast(label("សូមបញ្ចូលឈ្មោះ Category","Enter a category name"));
          const existing = [...financeCategory.options].find(option => option.value.toLowerCase() === name.toLowerCase());
          if (existing) { financeCategory.value = existing.value; financeCategoryInput.value = existing.value; renderFinanceCategoryMenu(); closeFinanceCategoryMenu(); return; }
          if (!financeCategoryTableReady) return toast(label("សូមដំណើរការ SQL Migration សម្រាប់ Finance Categories ជាមុន", "Run the Finance Categories SQL migration first"));
          const button = $("addFinanceCategory"); button.disabled = true;
          try {
            const { data, error } = await cloud.from("finance_categories").insert({ branch_id: currentBranch, name, created_by: profile.id }).select("id,branch_id,name").single();
            if (error) throw error;
            financeCategories.push(data);
            financeCategory.add(new Option(data.name, data.name));
            financeCategory.value = data.name; financeCategoryInput.value = data.name;
            syncFinanceCategoryUi(); closeFinanceCategoryMenu();
          } catch (error) { fail(error); }
          finally { button.disabled = false; }
        };
        financeCategoryList.onclick = async event => {
          event.stopPropagation();
          const pick = event.target.closest("[data-finance-category]");
          if (pick) { financeCategory.value = pick.dataset.financeCategory; financeCategoryInput.value = pick.dataset.financeCategory; renderFinanceCategoryMenu(); closeFinanceCategoryMenu(); return; }
          const remove = event.target.closest("[data-finance-delete-category]");
          if (!remove) return;
          const oldName = remove.dataset.financeDeleteCategory;
          if (oldName === "Other") return toast(label("មិនអាចលុប Other បានទេ","The Other category cannot be deleted"));
          if (!await yukkConfirm(label("លុប Category ", "Delete category ") + oldName + label("? កំណត់ត្រាចាស់នឹងផ្លាស់ទៅ Other ដោយរក្សាចំនួនទឹកប្រាក់ដដែល។", "? Existing records will be moved to Other; amounts will be preserved."))) return;
          remove.disabled = true;
          try {
            if (!financeCategoryTableReady) throw new Error(label("សូមដំណើរការ SQL Migration សម្រាប់ Finance Categories ជាមុន", "Run the Finance Categories SQL migration first"));
            const { error } = await cloud.from("finance_categories").delete().eq("branch_id", currentBranch).eq("name", oldName);
            if (error) throw error;
            financeCategories = financeCategories.filter(category => !(category.branch_id === currentBranch && category.name === oldName));
            financeCategory.querySelectorAll("option").forEach(option => { if (option.value === oldName) option.remove(); });
            if (financeCategory.value === oldName) { financeCategory.value = ""; financeCategoryInput.value = ""; }
            syncFinanceCategoryUi();
            toast(label("បានលុប Category ហើយ","Category deleted. Existing ledger records are preserved."));
          } catch (error) { fail(error); remove.disabled = false; }
        };
        if (!document._yukkFinanceCategoryOutsideBound) {
          document._yukkFinanceCategoryOutsideBound = true;
          document.addEventListener("click", event => {
            if (event.target?.closest?.("#financeCategoryTrigger, #financeCategoryList")) return;
            closeFinanceCategoryMenu();
          });
        }
        syncFinanceCategoryUi();
      }
      const currencyInput = $("financeCurrency");
      const amountInput = $("financeAmount");
      if (currencyInput && amountInput) currencyInput.onchange = () => { amountInput.step = currencyInput.value === "KHR" ? "1" : "0.01"; };
      const form = $("financeEntryForm");
      if (form) form.onsubmit = async event => {
        event.preventDefault();
        const categoryText = $("financeCategoryInput")?.value.trim() || "";
        const categoryMatch = [...$("financeCategory").options].find(option => option.value.toLowerCase() === categoryText.toLowerCase());
        if (categoryMatch) $("financeCategory").value = categoryMatch.value;
        const amount = Number($("financeAmount").value);
        if (!Number.isFinite(amount) || amount <= 0) return toast(label("សូមបញ្ចូលចំនួនទឹកប្រាក់ត្រឹមត្រូវ","Enter a valid amount"));
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
          const type = $("financeType").value;
          if (!$("financeCategory").value.trim()) throw new Error(label("សូមជ្រើស Category","Please select a category"));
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
    root.innerHTML=`<div class="toolbar inventory-toolbar"><input id="customerSearch" placeholder="Search customer name / phone">${hasPermission("customers.manage") ? '<button class="btn primary" id="addCustomer">+ Add Customer</button>' : ""}<button class="btn outline" id="exportCustomers">Export CSV</button></div><div id="customerTable"></div>`;
    const draw=()=>{const q=$("customerSearch").value.toLowerCase();const rows=customerRows.filter(x=>(x.name+x.phone+x.email).toLowerCase().includes(q));$("customerTable").innerHTML=`<div class="table-wrap"><table class="data-table"><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Address</th><th>Action</th></tr></thead><tbody>${rows.map(x=>`<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.phone||"—")}</td><td>${esc(x.email||"—")}</td><td>${esc(x.address||"—")}</td><td>${hasPermission("customers.manage") ? `<button class="mini" data-edit-contact="${esc(x.id)}">Edit</button>` : "—"}</td></tr>`).join("")||'<tr><td colspan="5">No customers yet</td></tr>'}</tbody></table></div>`;};
    const edit=async row=>{const name=await yukkPrompt("Customer name:",row?.name||"");if(name===null)return;const phone=await yukkPrompt("Phone:",row?.phone||"")??"";const email=await yukkPrompt("Email:",row?.email||"")??"";const address=await yukkPrompt("Address:",row?.address||"")??"";const note=await yukkPrompt("Note:",row?.note||"")??"";const {error}=await cloud.rpc("yukk_upsert_contact",{p_kind:"customer",p_id:row?.id||null,p_branch_id:currentBranch,p_name:name,p_phone:phone,p_email:email,p_address:address,p_note:note});if(error)return fail(error);toast("Customer saved");customersPage(root);};
    $("addCustomer")?.addEventListener("click",()=>edit(null));$("customerSearch").oninput=draw;$("exportCustomers").onclick=()=>exportCsv("customers.csv",[["Name","Phone","Email","Address"],...customerRows.map(x=>[x.name,x.phone,x.email,x.address])]);$("customerTable").onclick=e=>{const id=e.target.closest("[data-edit-contact]")?.dataset.editContact;if(id)edit(customerRows.find(x=>x.id===id));};draw();
  }

  async function suppliersPage(root) {
    if (!currentBranch) { root.innerHTML = '<div class="notice">Select an active branch first.</div>'; return; }
    root.innerHTML='<div class="panel">Loading suppliers…</div>';
    const {data,error}=await cloud.from("suppliers").select("*").eq("branch_id",currentBranch).order("created_at",{ascending:false});
    if(error){root.innerHTML='<div class="notice">Supplier module migration is required.</div>';return;}
    supplierRows=data||[];
    root.innerHTML=`<div class="toolbar inventory-toolbar"><input id="supplierSearch" placeholder="Search supplier name / phone">${hasPermission("suppliers.manage") ? '<button class="btn primary" id="addSupplier">+ Add Supplier</button>' : ""}<button class="btn outline" id="exportSuppliers">Export CSV</button></div><div id="supplierTable"></div>`;
    const draw=()=>{const q=$("supplierSearch").value.toLowerCase();const rows=supplierRows.filter(x=>(x.name+x.phone+x.email).toLowerCase().includes(q));$("supplierTable").innerHTML=`<div class="table-wrap"><table class="data-table"><thead><tr><th>Supplier</th><th>Phone</th><th>Email</th><th>Address</th><th>Action</th></tr></thead><tbody>${rows.map(x=>`<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.phone||"—")}</td><td>${esc(x.email||"—")}</td><td>${esc(x.address||"—")}</td><td>${hasPermission("suppliers.manage") ? `<button class="mini" data-edit-supplier="${esc(x.id)}">Edit</button>` : "—"}</td></tr>`).join("")||'<tr><td colspan="5">No suppliers yet</td></tr>'}</tbody></table></div>`;};
    const edit=async row=>{const name=await yukkPrompt("Supplier name:",row?.name||"");if(name===null)return;const phone=await yukkPrompt("Phone:",row?.phone||"")??"";const email=await yukkPrompt("Email:",row?.email||"")??"";const address=await yukkPrompt("Address:",row?.address||"")??"";const note=await yukkPrompt("Note:",row?.note||"")??"";const {error}=await cloud.rpc("yukk_upsert_contact",{p_kind:"supplier",p_id:row?.id||null,p_branch_id:currentBranch,p_name:name,p_phone:phone,p_email:email,p_address:address,p_note:note});if(error)return fail(error);toast("Supplier saved");suppliersPage(root);};
    $("addSupplier")?.addEventListener("click",()=>edit(null));$("supplierSearch").oninput=draw;$("exportSuppliers").onclick=()=>exportCsv("suppliers.csv",[["Name","Phone","Email","Address"],...supplierRows.map(x=>[x.name,x.phone,x.email,x.address])]);$("supplierTable").onclick=e=>{const id=e.target.closest("[data-edit-supplier]")?.dataset.editSupplier;if(id)edit(supplierRows.find(x=>x.id===id));};draw();
  }

  async function purchasesPage(root) {
    if(!currentBranch){root.innerHTML='<div class="notice">Select an active branch first.</div>';return;}
    const [{data:rows,error},{data:suppliers}]=await Promise.all([cloud.from("purchase_orders").select("id,reference_no,status,subtotal,note,created_at,suppliers(name)").eq("branch_id",currentBranch).order("created_at",{ascending:false}).limit(300),cloud.from("suppliers").select("id,name").eq("branch_id",currentBranch).order("name")]);
    if(error){root.innerHTML='<div class="notice">Purchase module migration is required.</div>';return;}purchaseRows=rows||[];
    root.innerHTML=`<div class="toolbar inventory-toolbar">${hasPermission("purchases.manage") ? '<button class="btn primary" id="newPurchase">+ Receive Stock / New Purchase</button>' : ""}<button class="btn outline" id="exportPurchases">Export CSV</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Reference</th><th>Supplier</th><th>Date</th><th>Status</th><th>Total</th></tr></thead><tbody>${purchaseRows.map(x=>`<tr><td><b>${esc(x.reference_no)}</b></td><td>${esc(x.suppliers?.name||"—")}</td><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.status)}</td><td>${money(x.subtotal)}</td></tr>`).join("")||'<tr><td colspan="5">No purchase records</td></tr>'}</tbody></table></div>`;
    $("exportPurchases").onclick=()=>exportCsv("purchases.csv",[["Reference","Supplier","Date","Status","Total"],...purchaseRows.map(x=>[x.reference_no,x.suppliers?.name,x.created_at,x.status,x.subtotal])]);
    $("newPurchase")?.addEventListener("click",async()=>{const available=activeProducts();if(!available.length)return toast("Create products first");const productId=await yukkPrompt("Enter product SKU or exact product name:\n"+available.map(p=>p.sku+" — "+p.name).join("\n"));if(!productId)return;const p=available.find(x=>x.sku.toLowerCase()===productId.toLowerCase()||x.name.toLowerCase()===productId.toLowerCase());if(!p)return toast("Product not found");const quantity=Number(await yukkPrompt("Receive quantity:", "1"));if(!Number.isInteger(quantity)||quantity<=0)return toast("Invalid quantity");const cost=Number(await yukkPrompt("Unit cost (USD):",String(p.cost_price||0)));if(!Number.isFinite(cost)||cost<0)return toast("Invalid cost");const supplierName=await yukkPrompt("Supplier name (optional):\n"+(suppliers||[]).map(s=>s.name).join("\n"));const supplierMatch=(suppliers||[]).find(s=>s.name.toLowerCase()===String(supplierName||"").toLowerCase());if(supplierName&&supplierName.trim()&&!supplierMatch)return toast("Supplier not found");const supplierId=supplierMatch?.id||null;const ref=await yukkPrompt("Reference number (optional):","")??"";const note=await yukkPrompt("Note (optional):","")??"";const {error}=await cloud.rpc("yukk_receive_purchase",{p_branch_id:currentBranch,p_supplier_id:supplierId||null,p_reference_no:ref,p_note:note,p_items:[{product_id:p.id,quantity,unit_cost:cost}]});if(error)return fail(error);toast("Stock received successfully");await refresh();setPage("purchases");});
  }

  async function returnsPage(root) {
    if(!currentBranch){root.innerHTML='<div class="notice">Select an active branch first.</div>';return;}
    const {data:rows,error}=await cloud.from("sale_returns").select("id,reference_no,sale_id,reason,refund_method,total,created_at").eq("branch_id",currentBranch).order("created_at",{ascending:false}).limit(300);
    if(error){root.innerHTML='<div class="notice">Return module migration is required.</div>';return;}returnRows=rows||[];
    const eligible=sales.filter(s=>s.branch_id===currentBranch&&["paid","refunded"].includes(s.payment_status));
    root.innerHTML=`<div class="toolbar inventory-toolbar">${hasPermission("returns.manage") ? '<button class="btn primary" id="newReturn">+ Process Return / Refund</button>' : ""}<button class="btn outline" id="exportReturns">Export CSV</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Return Ref</th><th>Sale ID</th><th>Date</th><th>Method</th><th>Refund</th><th>Reason</th></tr></thead><tbody>${returnRows.map(x=>`<tr><td><b>${esc(x.reference_no)}</b></td><td>${esc(x.sale_id.slice(0,8))}</td><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.refund_method)}</td><td>${money(x.total)}</td><td>${esc(x.reason||"—")}</td></tr>`).join("")||'<tr><td colspan="6">No returns yet</td></tr>'}</tbody></table></div>`;
    $("exportReturns").onclick=()=>exportCsv("returns.csv",[["Reference","Sale ID","Date","Method","Refund","Reason"],...returnRows.map(x=>[x.reference_no,x.sale_id,x.created_at,x.refund_method,x.total,x.reason])]);
    $("newReturn")?.addEventListener("click",async()=>{if(!eligible.length)return toast("No eligible paid sales");const saleKey=await yukkPrompt("Enter invoice number:\n"+eligible.map(s=>s.invoice_no).join("\n"));if(!saleKey)return;const sale=eligible.find(s=>s.invoice_no.toLowerCase()===saleKey.toLowerCase());if(!sale)return toast("Invoice not found");const lines=saleItems.filter(x=>x.sale_id===sale.id);const items=[];for(const line of lines){const already=returnRows.filter(r=>r.sale_id===sale.id);const qty=Number(await yukkPrompt("Return quantity for "+line.product_name+" (sold "+line.quantity+") — enter 0 to skip","0"));if(!Number.isInteger(qty)||qty<0||qty>line.quantity)return toast("Invalid return quantity");if(qty)items.push({sale_item_id:line.id,quantity:qty});}if(!items.length)return toast("No return quantity entered");const reason=await yukkPrompt("Return reason:","")??"";const method=await yukkPrompt("Refund method (cash / bank transfer):","cash")||"cash";const {error}=await cloud.rpc("yukk_create_sale_return",{p_branch_id:currentBranch,p_sale_id:sale.id,p_reason:reason,p_refund_method:method,p_items:items});if(error)return fail(error);toast("Return processed and stock restored");await refresh();setPage("returns");});
  }

  async function shiftsPage(root) {
    if(!currentBranch){root.innerHTML='<div class="notice">Select an active branch first.</div>';return;}
    const {data,error}=await cloud.from("cashier_shifts").select("id,cashier_id,opening_cash,closing_cash,expected_cash,variance,status,note,opened_at,closed_at,profiles(full_name)").eq("branch_id",currentBranch).order("opened_at",{ascending:false}).limit(300);
    if(error){root.innerHTML='<div class="notice">Cashier shift module migration is required or shift permission is disabled.</div>';return;}shiftRows=data||[];
    const mine=shiftRows.find(x=>x.cashier_id===profile.id&&x.status==="open");
    root.innerHTML=`<div class="toolbar inventory-toolbar">${hasPermission("shifts.manage") ? (mine?`<button class="btn primary" id="closeShift">Close Current Shift</button>`:`<button class="btn primary" id="openShift">Open Cashier Shift</button>`) : ""}<button class="btn outline" id="exportShifts">Export CSV</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Cashier</th><th>Opened</th><th>Closed</th><th>Opening</th><th>Expected</th><th>Closing</th><th>Variance</th><th>Status</th></tr></thead><tbody>${shiftRows.map(x=>`<tr><td>${esc(x.profiles?.full_name||x.cashier_id.slice(0,8))}</td><td>${new Date(x.opened_at).toLocaleString()}</td><td>${x.closed_at?new Date(x.closed_at).toLocaleString():"—"}</td><td>${money(x.opening_cash)}</td><td>${x.expected_cash==null?"—":money(x.expected_cash)}</td><td>${x.closing_cash==null?"—":money(x.closing_cash)}</td><td>${x.variance==null?"—":money(x.variance)}</td><td><span class="pill ${x.status==="open"?"low":""}">${esc(x.status)}</span></td></tr>`).join("")||'<tr><td colspan="8">No shifts yet</td></tr>'}</tbody></table></div>`;
    $("exportShifts").onclick=()=>exportCsv("cashier-shifts.csv",[["Cashier","Opened","Closed","Opening","Expected","Closing","Variance","Status"],...shiftRows.map(x=>[x.profiles?.full_name,x.opened_at,x.closed_at,x.opening_cash,x.expected_cash,x.closing_cash,x.variance,x.status])]);
    $("openShift")?.addEventListener("click",async()=>{const opening=Number(await yukkPrompt("Opening cash (USD):","0"));if(!Number.isFinite(opening)||opening<0)return toast("Invalid opening cash");const note=await yukkPrompt("Note (optional):","")??"";const {error}=await cloud.rpc("yukk_open_cashier_shift",{p_branch_id:currentBranch,p_opening_cash:opening,p_note:note});if(error)return fail(error);await shiftsPage(root);});
    $("closeShift")?.addEventListener("click",async()=>{const closing=Number(await yukkPrompt("Counted closing cash (USD):","0"));if(!Number.isFinite(closing)||closing<0)return toast("Invalid closing cash");const {data,error}=await cloud.rpc("yukk_close_cashier_shift",{p_shift_id:mine.id,p_closing_cash:closing,p_note:null});if(error)return fail(error);toast("Shift closed. Expected: "+money(data.expected_cash)+" | Variance: "+money(data.variance));await shiftsPage(root);});
  }

  function branchesPage(root) {
    const canManageBranches = profile?.role === "admin";
    const visible = branches;
    if (isOwner()) {
      root.innerHTML = `<div class="notice">${lang === "km" ? "Owner មិនមានសិទ្ធិមើល ឬគ្រប់គ្រង Branch របស់ Admin ទេ។" : "Owner cannot view or manage Admin branches."}</div>`;
      return;
    }
    root.innerHTML = `
      ${canManageBranches ? `<div class="section-row branch-page-toolbar"><button type="button" class="btn primary branch-add-button" id="addBranch" aria-label="${lang === "km" ? "បន្ថែមសាខា" : "Add New Branch"}">${svgIcon("basket")}<span>${lang === "km" ? "បន្ថែមសាខាថ្មី" : "Add New Branch"}</span></button></div>` : ""}
      <div class="branch-cards">
        ${visible.map(b => `
          <div class="branch-card">
            <span class="pill ${b.is_active ? "" : "out"}">${b.is_active ? "Active" : "Inactive"}</span>
            <h3>${esc(b.name)}</h3>
            <p>${esc(b.address || "Cambodia")} ${b.phone ? "· " + esc(b.phone) : ""}</p>
            <div class="row-actions branch-actions">
              ${b.is_active ? `<button class="btn ghost branch-action-switch" data-open="${b.id}">${svgIcon("branch")}<span>${lang === "km" ? "បើកសាខានេះ" : "Switch to Branch"}</span></button>` : ""}
              ${canManageBranches ? `<button class="mini branch-action-edit" data-branch-edit="${b.id}">${svgIcon("edit")}<span>Edit</span></button><button class="mini ${b.is_active ? "branch-action-deactivate" : "branch-action-activate"}" data-branch-toggle="${b.id}" data-active="${b.is_active}">${b.is_active ? svgIcon("ban") + "<span>Deactivate</span>" : svgIcon("check") + "<span>Activate</span>"}</button>` : ""}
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
      $("addBranch").onclick = () => {
        $("branchForm").reset();
        $("branchFormError").hidden = true;
        $("branchFormError").textContent = "";
        $("branchDialog").showModal();
        requestAnimationFrame(() => $("branchName").focus());
      };
      root.querySelectorAll("[data-branch-edit]").forEach(btn => btn.onclick = async () => {
        const branch = allBranches.find(x => x.id === btn.dataset.branchEdit); if (!branch) return;
        const name = await yukkPrompt("Branch name:", branch.name); if (name === null || !name.trim()) return;
        const address = await yukkPrompt("Address:", branch.address || ""); if (address === null) return;
        const phone = await yukkPrompt("Phone:", branch.phone || ""); if (phone === null) return;
        const { error } = await cloud.from("branches").update({ name: name.trim(), address, phone }).eq("id", branch.id);
        if (error) return fail(error);
        await logActivity("branch_updated", "branch", { branch_id: branch.id, name: name.trim() });
        await refresh(); render(); toast("Branch updated");
      });
      root.querySelectorAll("[data-branch-toggle]").forEach(btn => btn.onclick = async () => {
        const active = btn.dataset.active !== "true";
        if (!await yukkConfirm(active ? "Activate this branch?" : "Deactivate this branch?")) return;
        const { error } = await cloud.from("branches").update({ is_active: active }).eq("id", btn.dataset.branchToggle);
        if (error) return fail(error);
        await logActivity(active ? "branch_activated" : "branch_deactivated", "branch", { branch_id: btn.dataset.branchToggle });
        await refresh(); render(); toast(active ? "Branch activated" : "Branch deactivated");
      });
    }
  }

  // 9. STAFF & ROLE MANAGEMENT (Connected to Edge Function)
  function staffPage(root) {
    if (!isAdminOrOwner()) { root.innerHTML = '<div class="notice">Admin or Owner access required.</div>'; return; }
    const normalizeStaffSearchText = value => String(value ?? "").normalize("NFKC").toLocaleLowerCase().replace(/\\s+/g, " ").trim();
    const norm = normalizeStaffSearchText;
    const users = staffList.filter(user => user.role !== "owner");
    let selectedId = users[0]?.id || null, tab = "permissions", mobileDetail = false, query = "", role = "", branch = "", status = "", pageNo = 1, activity = [], activityFor = "";
    const pageSize = 8;
    const selectedUser = () => users.find(user => user.id === selectedId) || null;
    const branchText = user => staffBranchMap.filter(row => row.user_id === user.id).map(row => branchName(row.branch_id)).join(", ") || "—";
    const render = () => {
      const matches = users.filter(user => {
        const ids = staffBranchMap.filter(row => row.user_id === user.id).map(row => row.branch_id);
        const haystack = norm([user.full_name,user.username,user.role,branchText(user),...ids.map(branchName)].join(" "));
        return (!query || haystack.includes(norm(query))) && (!role || user.role === role) && (!branch || ids.includes(branch)) && (!status || (status === "active" ? user.is_active : !user.is_active));
      });
      const pages = Math.max(1,Math.ceil(matches.length/pageSize)); pageNo=Math.min(pageNo,pages);
      const rows = matches.slice((pageNo-1)*pageSize,pageNo*pageSize);
      if (!rows.some(user=>user.id===selectedId) && rows[0]) selectedId=rows[0].id;
      const user=selectedUser(), permissions=user?.role==="admin"?PERMISSIONS:STAFF_PERMISSIONS;
      const enabled=key=>{const saved=userPermissionRows.find(row=>row.user_id===user?.id&&row.permission_key===key);return saved?saved.enabled:(user?.role==="admin"?key!=="finance.manage":["dashboard.view","pos.use","products.view","inventory.view"].includes(key));};
      root.innerHTML = `
        <section class="staff-v2-page">
          <header class="staff-v2-header"><div><small>YUKK POS · ACCOUNT SECURITY</small><h2>${t(isOwner() ? "nav_admin_management" : "nav_staff")}</h2><p class="muted">${isOwner()?"Manage Admin accounts and their access":"Manage Staff accounts, roles and branch access"}</p></div><button class="btn primary" id="svAdd">${svgIcon("plus")}<span>Add Staff</span></button></header>
          <div class="staff-v2-stats"><div><small>Total Accounts</small><b>${users.length}</b></div><div><small>Active</small><b>${users.filter(x=>x.is_active).length}</b></div><div><small>Inactive</small><b>${users.filter(x=>!x.is_active).length}</b></div></div>
          <div class="staff-v2-workspace">
            <section class="staff-v2-directory">
              <div class="staff-v2-directory-head"><div><h3>Staff Directory</h3><small>${matches.length} matching accounts</small></div><small>Secure account access</small></div>
              <div class="staff-v2-search-row"><input class="staff-v2-search" id="svSearch" type="search" value="${esc(query)}" placeholder="Search staff, username or branch..."><button class="btn outline staff-v2-clear" id="svClear" type="button">Clear</button></div>
              <div class="staff-v2-filters staff-v2-filters-one-row"><select id="svRole"><option value="">All Role</option><option value="admin" ${role==="admin"?"selected":""}>Admin</option><option value="cashier" ${role==="cashier"?"selected":""}>Staff / Cashier</option></select><select id="svBranch" ${isOwner()?"disabled aria-label=\"Branch filter unavailable for Admin accounts\"":""}><option value="">All Branches</option>${isOwner()?"":[...new Set(staffBranchMap.map(x=>x.branch_id))].map(id=>'<option value="'+esc(id)+'" '+(branch===id?"selected":"")+'>'+esc(branchName(id))+'</option>').join("")}</select><select id="svStatus"><option value="">All Status</option><option value="active" ${status==="active"?"selected":""}>Active</option><option value="inactive" ${status==="inactive"?"selected":""}>Inactive</option></select></div>
              <div class="staff-v2-list">
                ${rows.map(x=>'<button type="button" class="staff-v2-list-row '+(x.id===selectedId?"selected":"")+'" data-sv-select="'+esc(x.id)+'"><span class="staff-v2-avatar">'+esc((x.full_name||"U").trim().split(/\\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase())+'</span><span class="staff-v2-identity"><b>'+esc(x.full_name||"User")+'</b><small>'+esc(x.username||"—")+' · '+esc(branchText(x))+'</small></span><span class="staff-v2-meta"><b>'+esc(x.role==="cashier"?"Staff":x.role)+'</b><small class="'+(x.is_active?"active":"inactive")+'">'+(x.is_active?"Active":"Inactive")+'</small></span><span class="staff-v2-chevron">'+svgIcon("chevron-right")+'</span></button>').join("")||'<div class="staff-v2-empty">No matching accounts found</div>'}
              </div>
              <footer class="staff-v2-pagination"><span class="staff-v2-pagination-range">Showing ${matches.length?(pageNo-1)*pageSize+1:0}–${Math.min(pageNo*pageSize,matches.length)} of ${matches.length}</span>${matches.length>pageSize?'<div class="staff-v2-pagination-controls"><button type="button" id="svPrev" aria-label="Previous page" '+(pageNo===1?"disabled":"")+'>'+svgIcon("chevron-left")+'</button><span class="staff-v2-pagination-current">'+pageNo+' / '+pages+'</span><button type="button" id="svNext" aria-label="Next page" '+(pageNo===pages?"disabled":"")+'>'+svgIcon("chevron-right")+'</button></div>':""}</footer>
            </section>
            <aside class="staff-v2-details ${mobileDetail?"mobile-open":""}">
              ${user?'<header><div><h3>Staff Details</h3><small>Account profile and access control</small></div><button id="svBack" class="staff-v2-back" type="button" aria-label="Close staff details" title="Close">'+svgIcon("close")+'</button></header><div class="staff-v2-profile-grid"><div><small>NAME</small><b>'+esc(user.full_name||"—")+'</b></div><div><small>USERNAME</small><b>'+esc(user.username||"—")+'</b></div><div><small>STATUS</small><b class="'+(user.is_active?"active":"inactive")+'">'+(user.is_active?"Active":"Inactive")+'</b></div><div><small>BRANCH</small><b>'+esc(branchText(user))+'</b></div></div><nav class="staff-v2-tabs"><button data-sv-tab="permissions" class="'+(tab==="permissions"?"active":"") +'">Permissions</button><button data-sv-tab="info" class="'+(tab==="info"?"active":"") +'">Info</button><button data-sv-tab="activity" class="'+(tab==="activity"?"active":"") +'">Activity</button></nav>'+
              (tab==="permissions"?'<p class="staff-v2-count" id="staffV2PermissionCount">'+permissions.filter(([key])=>enabled(key)).length+' / '+permissions.length+' permissions enabled</p><div class="staff-v2-permissions">'+permissions.map(([key,label])=>'<div class="staff-v2-permission"><span class="staff-v2-permission-name">'+esc(label)+'<small>'+esc(key)+'</small></span><button type="button" class="staff-v2-switch '+(enabled(key)?"is-on":"") + '" role="switch" aria-label="Toggle '+esc(label)+'" aria-checked="'+(enabled(key)?"true":"false")+'" data-sv-permission="'+esc(key)+'"><span></span></button></div>').join("")+'</div>':tab==="info"?'<div class="staff-v2-info-grid"><div><small>NAME</small><b>'+esc(user.full_name||"—")+'</b></div><div><small>USERNAME</small><b>'+esc(user.username||"—")+'</b></div><div><small>ROLE</small><b>'+esc(user.role)+'</b></div><div><small>BRANCH</small><b>'+esc(branchText(user))+'</b></div><div><small>STATUS</small><b>'+(user.is_active?"Active":"Inactive")+'</b></div></div>':'<div class="staff-v2-activity">'+(activity.filter(x=>x.user_id===user.id).map(x=>'<article><b>'+esc(x.action||"Activity")+'</b><small>'+esc(x.entity||"")+' · '+esc(x.created_at||"")+'</small></article>').join("")||'<p>No recent activity found.</p>')+'</div>')+
              '<div class="staff-v2-actions"><button type="button" class="staff-v2-icon-btn" data-sv-edit="'+esc(user.id)+'" aria-label="Edit staff" title="Edit">'+svgIcon("edit")+'</button><button type="button" class="staff-v2-icon-btn" data-sv-reset="'+esc(user.id)+'" aria-label="Reset password" title="Reset Password">'+svgIcon("shield")+'</button><button type="button" class="staff-v2-icon-btn" data-sv-toggle="'+esc(user.id)+'" data-active="'+user.is_active+'" aria-label="'+(user.is_active?"Deactivate account":"Activate account")+'" title="'+(user.is_active?"Deactivate":"Activate")+'">'+svgIcon(user.is_active?"pause":"play")+'</button><button type="button" class="staff-v2-icon-btn danger" data-sv-delete="'+esc(user.id)+'" aria-label="Delete staff" title="Delete">'+svgIcon("trash")+'</button></div>':"<p>Select an account to view details.</p>"}
            </aside>
          </div>
          <dialog id="staffV7Dialog" class="staff-v7-dialog">
            <form id="staffV7Form" class="staff-v7-form">
              <header class="staff-v7-head"><div><h3>Staff Details</h3><small>Account profile and access control</small></div><button type="button" class="staff-v7-close" id="staffV7Close" aria-label="Close staff details"><svg class="ui-icon" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
              <div><div class="staff-v7-section-title">Personal Information</div><div class="staff-v7-fields">
                <label><span>Full Name</span><input id="staffV7FullName" name="full_name" required maxlength="120" value="${esc(user?.full_name||"")}" autocomplete="name"></label>
                <label><span>Username</span><input id="staffV7Username" name="username" required minlength="3" maxlength="32" pattern="[a-zA-Z0-9._-]+" value="${esc(user?.username||"")}" autocomplete="username"></label>
              </div></div>
              <div class="staff-v7-branch-section ${isOwner() ? "hidden" : ""}"><div class="staff-v7-section-title">Assigned Branch</div>
                <details class="staff-v8-branch-dropdown">
                  <summary><span><b id="staffV8BranchSummary">Choose a branch</b><small>Select one active branch</small></span><span class="staff-v7-chevron"><svg class="ui-icon" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg></span></summary>
                  <div class="staff-v8-branch-options staff-v8-branch-options-single">${branches.filter(b=>b.is_active!==false).map(b=>'<label class="staff-v8-branch-option"><input type="radio" name="staffV8Branch" value="'+esc(b.id)+'" '+(staffBranchMap.some(row=>row.user_id===user?.id&&row.branch_id===b.id)?"checked":"")+'><span>'+esc(b.name)+'</span></label>').join("") || '<p class="muted">No active branches available.</p>'}</div>
                </details>
              </div>
              <div><div class="staff-v7-section-title">Permissions</div><details class="staff-v7-dropdown">
                <summary><span><b>Choose Permissions</b><small>${permissions.filter(([key])=>enabled(key)).length} permissions enabled</small></span><span class="staff-v7-chevron"><svg class="ui-icon" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg></span></summary>
                <div class="staff-v7-permissions">${permissions.map(([key,label])=>'<div class="staff-v2-permission"><span class="staff-v2-permission-name">'+esc(label)+'</span><button type="button" class="staff-v2-switch '+(enabled(key)?"is-on":"")+'" role="switch" aria-label="Toggle '+esc(label)+'" aria-checked="'+(enabled(key)?"true":"false")+'" data-sv-permission="'+esc(key)+'"><span></span></button></div>').join("")}</div>
              </details></div>
              <div><div class="staff-v7-section-title">Account Actions</div><div class="staff-v7-account-actions">
                <button type="button" class="staff-v7-action reset" data-sv-reset="${esc(user?.id||"")}"><span><svg class="ui-icon" viewBox="0 0 24 24"><path d="M12 3 20 6v5c0 5-3.4 8.2-8 10-4.6-1.8-8-5-8-10V6l8-3Z"/><path d="m9 12 2 2 4-4"/></svg><b>Reset Password</b></span><small>Change staff account password</small></button>
                <button type="button" class="staff-v7-action delete" data-sv-delete="${esc(user?.id||"")}"><span><svg class="ui-icon" viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/></svg><b>Delete Account</b></span><small>Permanently remove this staff account</small></button>
              </div></div>
              <div class="staff-v7-footer"><button type="button" class="btn ghost" id="staffV7Cancel">Cancel</button><button type="submit" class="btn primary" id="staffV7Save">Save Changes</button></div>
            </form>
          </dialog>
        </section>`;
      $("svAdd").onclick=openStaffModal;
      $("svSearch").oninput=e=>{query=e.target.value;pageNo=1;render();$("svSearch")?.focus();};
      $("svRole").onchange=e=>{role=e.target.value;pageNo=1;render();};
      $("svStatus").onchange=e=>{status=e.target.value;pageNo=1;render();};
      $("svBranch")?.addEventListener("change",e=>{branch=e.target.value;pageNo=1;render();});
      $("svClear").onclick=()=>{query=role=branch=status="";pageNo=1;render();};
      $("svPrev")?.addEventListener("click",()=>{pageNo=Math.max(1,pageNo-1);render();});
      $("svNext")?.addEventListener("click",()=>{pageNo++;render();});
      const openStaffDetails = id => {
        selectedId=id;mobileDetail=false;tab="permissions";render();
        const dialog=$("staffV7Dialog");
        if(!dialog)return;
        const showDialog=()=>{if(!dialog.isConnected||dialog.open)return;try{dialog.showModal();}catch(error){fail(error);}};
        if(typeof window.requestAnimationFrame==="function")window.requestAnimationFrame(showDialog);else window.setTimeout(showDialog,0);
      };
      root.querySelectorAll("[data-sv-select],[data-sv-open]").forEach(el=>el.addEventListener("click",()=>openStaffDetails(el.dataset.svSelect||el.dataset.svOpen)));
      root.querySelectorAll("[data-sv-tab]").forEach(el=>el.onclick=async()=>{tab=el.dataset.svTab;render();if(tab==="activity"&&activityFor!==selectedId){activityFor=selectedId;try{const {data,error}=await cloud.rpc("yukk_get_activity_logs",{p_limit:200});if(error)throw error;activity=Array.isArray(data)?data:[];render();}catch(error){fail(error);}}});
      $("svBack")?.addEventListener("click",()=>{mobileDetail=false;render();});
      root.querySelectorAll("[data-sv-permission]").forEach(el=>el.onclick=async()=>{const previous=el.getAttribute("aria-checked")==="true";const next=!previous;el.disabled=true;el.setAttribute("aria-checked",String(next));el.classList.toggle("is-on",next);try{const {error}=await cloud.rpc(isOwner()?"owner_set_user_permission":"admin_set_staff_permission",{p_user_id:user.id,p_permission_key:el.dataset.svPermission,p_enabled:next});if(error)throw error;const row=userPermissionRows.find(x=>x.user_id===user.id&&x.permission_key===el.dataset.svPermission);if(row)row.enabled=next;else userPermissionRows.push({user_id:user.id,permission_key:el.dataset.svPermission,enabled:next});const count=root.querySelector("#staffV2PermissionCount");if(count)count.textContent=permissions.filter(([key])=>enabled(key)).length+" / "+permissions.length+" permissions enabled";const dropdownCount=root.querySelector(".staff-v7-dropdown summary small");if(dropdownCount)dropdownCount.textContent=permissions.filter(([key])=>enabled(key)).length+" permissions enabled";toast("Permission updated");}catch(error){el.setAttribute("aria-checked",String(previous));el.classList.toggle("is-on",previous);fail(error);}finally{el.disabled=false;}});
      root.querySelectorAll("[data-sv-edit]").forEach(el=>el.onclick=()=>{selectedId=el.dataset.svEdit;render();$("staffV7Dialog")?.showModal();});
      root.querySelectorAll("[data-sv-toggle]").forEach(el=>el.onclick=async()=>{const next=el.dataset.active!=="true";if(!await yukkConfirm(next?"Activate this account?":"Deactivate this account?"))return;el.disabled=true;try{await manageUser({action:"set_active",user_id:el.dataset.svToggle,is_active:next});}catch(error){fail(error);}finally{el.disabled=false;}});
      root.querySelectorAll("[data-sv-delete]").forEach(el=>el.onclick=async()=>{if(!await yukkConfirm("Delete this user permanently? This cannot be undone."))return;try{await manageUser({action:"delete",user_id:el.dataset.svDelete});}catch(error){fail(error);}});
      root.querySelectorAll("[data-sv-reset]").forEach(el=>el.onclick=async()=>{const password=await yukkPrompt("Enter new password (minimum 8 characters):");if(password===null)return;if(password.length<8)return toast("Password must be at least 8 characters");el.disabled=true;try{await manageUser({action:"reset_password",user_id:el.dataset.svReset,password});}catch(error){fail(error);}finally{el.disabled=false;}});
      const branchSummary=$("staffV8BranchSummary");
      const branchDropdown=root.querySelector(".staff-v8-branch-dropdown");
      const updateBranchSummary=()=>{const selected=root.querySelector('input[name="staffV8Branch"]:checked');const label=selected?.closest("label")?.querySelector("span")?.textContent?.trim();if(branchSummary)branchSummary.textContent=label||"Choose a branch";};
      root.querySelectorAll('input[name="staffV8Branch"]').forEach(input=>input.addEventListener("change",()=>{updateBranchSummary();if(branchDropdown)branchDropdown.open=false;}));
      updateBranchSummary();
      $("staffV7Close")?.addEventListener("click",()=> $("staffV7Dialog")?.close());
      $("staffV7Cancel")?.addEventListener("click",()=> $("staffV7Dialog")?.close());
      $("staffV7Form")?.addEventListener("submit",async event=>{
        event.preventDefault();
        const current=selectedUser(), fullName=$("staffV7FullName")?.value.trim(), username=$("staffV7Username")?.value.trim().toLowerCase();
        if(!current||!fullName||!username)return toast("Full name and username are required","error");
        const selectedBranchId=document.querySelector('input[name="staffV8Branch"]:checked')?.value;
        if(!isOwner()&&!selectedBranchId)return toast("Select one assigned branch","error");
        const save=$("staffV7Save");if(save)save.disabled=true;
        const payload={action:"update",user_id:current.id,full_name:fullName,username,...(!isOwner()?{branch_ids:[selectedBranchId]}:{})};
        try{await manageUser(payload);$("staffV7Dialog")?.close();}catch(error){fail(error);}finally{if(save)save.disabled=false;}
      });
    };
    render();
  }
  function openStaffModal() {
    $("staffForm").reset();
    $("staffFormMsg").textContent = "";
    // Owner can create Owner/Admin; Admin can create Staff only.
    $("sRole").innerHTML = isOwner()
      ? `<option value="admin">Admin (Separate Business & Main Branch)</option><option value="owner">Owner (Full System Access)</option>`
      : `<option value="staff">Staff (POS & Sales)</option>`;

    const branchOptions = branches.filter(b => b.is_active !== false).map(b => `
      <label class="staff-create-branch-option">
        <input type="radio" name="staffBranches" value="${esc(b.id)}" ${b.id === currentBranch ? "checked" : ""}>
        <span>${esc(b.name)}</span>
      </label>
    `).join("");
    const branchPicker = $("sBranchCheckboxes");
    const branchAssignment = branchPicker.parentElement;
    const branchDropdown = $("staffCreateBranchDropdown");
    const branchSummary = $("staffCreateBranchSummary");
    const updateBranchSummary = () => {
      const selected = branchPicker.querySelector('input[name="staffBranches"]:checked');
      const label = selected?.closest("label")?.querySelector("span")?.textContent?.trim();
      if (branchSummary) branchSummary.textContent = label || (lang === "km" ? "ជ្រើសរើសសាខា" : "Choose a branch");
    };
    const updateBranchAssignment = () => {
      const selectedRole = $("sRole").value;
      const adminAutoBranch = isOwner() && selectedRole === "admin";
      const ownerNoBranch = isOwner() && selectedRole === "owner";
      branchAssignment.classList.toggle("hidden", adminAutoBranch || ownerNoBranch);
      branchPicker.innerHTML = adminAutoBranch
        ? '<p class="muted">A separate Main Branch will be created automatically for this Admin.</p>'
        : ownerNoBranch
          ? '<p class="muted">Owner accounts have full system access and do not need branch assignment.</p>'
        : (branchOptions || '<p class="muted">No active branches available.</p>');
      if (branchDropdown) branchDropdown.open = false;
      branchPicker.querySelectorAll('input[name="staffBranches"]').forEach(input => {
        input.addEventListener("change", () => {
          updateBranchSummary();
          if (branchDropdown) branchDropdown.open = false;
        });
      });
      updateBranchSummary();
    };
    $("sRole").onchange = () => {
      updateBranchAssignment();
      const ownerKeyField = $("ownerKeyCreateField");
      const ownerKeyInput = $("sOwnerKey");
      const needsOwnerKey = isOwner() && $("sRole").value === "owner";
      ownerKeyField?.classList.toggle("hidden", !needsOwnerKey);
      if (ownerKeyInput) ownerKeyInput.required = needsOwnerKey;
    };
    $("sRole").onchange();
    $("staffDialog").showModal();
  }

  async function getFunctionErrorMessage(error) {
    if (!error) return "Request failed";
    const response = error.context;
    if (response && typeof response.clone === "function") {
      try {
        const body = await response.clone().json();
        if (body?.error) return String(body.error);
        if (body?.message) return String(body.message);
      } catch (_) {}
    }
    return error.message || "Supabase function request failed";
  }

  async function createStaffAccount(e) {
    e.preventDefault();
    const btn = $("saveStaffBtn");
    const msg = $("staffFormMsg");
    msg.textContent = "";
    const selectedBranchId = document.querySelector('input[name="staffBranches"]:checked')?.value;
    const selectedBranches = selectedBranchId ? [selectedBranchId] : [];
    const creatingAdmin = isOwner() && $("sRole").value === "admin";
    const creatingOwner = isOwner() && $("sRole").value === "owner";
    if (!creatingAdmin && !creatingOwner && !selectedBranchId) {
      msg.textContent = lang === "km" ? "សូមជ្រើសរើសសាខាមួយ!" : "Please select one branch.";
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
        branch_ids: (creatingAdmin || creatingOwner) ? [] : selectedBranches,
        ...(creatingOwner ? { owner_key: $("sOwnerKey").value } : {})
      };

      // Invoke deployed Supabase Edge Function (create-user)
      const fnName = cfg.createUserEdgeFunction || "create-user";
      const { data, error } = await cloud.functions.invoke(fnName, { body: payload });

      if (error) throw new Error(await getFunctionErrorMessage(error));
      if (data?.error) throw new Error(data.error);

      $("staffDialog").close();
      await logActivity("user_created", "user", { username: payload.username, role: payload.role, branch_ids: data?.user?.branch_ids || selectedBranches });
      await loadStaffData();
      render();
      toast(lang === "km" ? "បង្កើតគណនីជោគជ័យ!" : "User account created!");
    } catch (err) {
      console.error(err);
      msg.textContent = err.message || "Failed to create account";
    } finally {
      btn.disabled = false;
      btn.textContent = t("create_account_btn");
    }
  }

  async function manageUser(payload) {
    const { data, error } = await cloud.functions.invoke("manage-user", { body: payload });
    if (error || data?.error) throw new Error(data?.error || await getFunctionErrorMessage(error));
    await logActivity(`user_${payload.action}`, "user", { target_user_id: payload.user_id });
    await loadStaffData(); render();
    toast(data?.message || "User updated");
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

  function normalizeDiscountPresets(values) {
    if (!Array.isArray(values)) return [];
    return [...new Set(values.map(Number)
      .filter(value => Number.isFinite(value) && value > 0 && value <= 100)
      .map(value => Math.round(value * 10) / 10))]
      .sort((a, b) => a - b).slice(0, 20);
  }

  async function loadPosSettings() {
    posSettings = { discount_enabled: true, customer_enabled: true, discount_presets: [] };
    if (!profile || profile.role === "owner" || !["admin", "cashier"].includes(profile.role)) return;
    const adminId = await getExchangeRateAdminId();
    if (!adminId) return;
    const { data, error } = await cloud.from("admin_pos_settings")
      .select("discount_enabled,customer_enabled,discount_presets").eq("admin_id", adminId).maybeSingle();
    if (error) throw error;
    if (data) posSettings = { ...posSettings, ...data, discount_presets: normalizeDiscountPresets(data.discount_presets) };
  }

  async function savePosSetting(key, enabled) {
    if (profile?.role !== "admin" || !["discount_enabled", "customer_enabled"].includes(key)) return;
    const previous = { ...posSettings };
    posSettings = { ...posSettings, [key]: Boolean(enabled) };
    const controls = document.querySelectorAll(`[data-pos-setting="${key}"]`);
    controls.forEach(control => { control.disabled = true; });
    try {
      const { error } = await cloud.from("admin_pos_settings").upsert({
        admin_id: profile.id, discount_enabled: posSettings.discount_enabled,
        customer_enabled: posSettings.customer_enabled, discount_presets: posSettings.discount_presets, updated_by: profile.id,
        updated_at: new Date().toISOString()
      }, { onConflict: "admin_id" });
      if (error) throw error;
      controls.forEach(control => { control.disabled = false; });
      if (page === "pos") render();
      toast(lang === "km" ? "បានរក្សាទុក Current Order Settings" : "Current Order settings saved");
    } catch (error) {
      posSettings = previous;
      controls.forEach(control => { control.checked = Boolean(posSettings[key]); control.disabled = false; });
      console.error(error);
      toast(error.message || (lang === "km" ? "រក្សាទុកការកំណត់មិនបាន" : "Could not save settings"));
    }
  }

  async function saveDiscountPresets(nextValues, options = {}) {
    if (profile?.role !== "admin") return;
    const next = normalizeDiscountPresets(nextValues);
    if (next.length > 20) return toast("You can save up to 20 discount presets.");
    const previous = [...(posSettings.discount_presets || [])];
    const controls = document.querySelectorAll("#discountPresetInput, #addDiscountPreset, #discountPresetTrigger, [data-remove-discount]");
    controls.forEach(control => { control.disabled = true; });
    try {
      const { error } = await cloud.from("admin_pos_settings").upsert({
        admin_id: profile.id,
        discount_enabled: posSettings.discount_enabled,
        customer_enabled: posSettings.customer_enabled,
        discount_presets: next,
        updated_by: profile.id,
        updated_at: new Date().toISOString()
      }, { onConflict: "admin_id" });
      if (error) throw error;
      posSettings.discount_presets = next;
      toast("Discount presets saved");
      if (options.keepMenuOpen && page === "settings") {
        const list = $("discountPresetList");
        const triggerLabel = $("discountPresetTrigger")?.querySelector("span");
        const canManage = profile?.role === "admin";
        if (list) {
          list.innerHTML = next.map(value => canManage
            ? `<div class="category-permission-row"><span class="category-permission-name discount-preset-value">${Number(value).toFixed(1)}%</span><button type="button" class="category-delete-icon" data-remove-discount="${Number(value)}" aria-label="Remove ${Number(value)} percent discount" title="Remove discount">${svgIcon("trash")}</button></div>`
            : `<div class="category-permission-row"><span class="category-permission-name discount-preset-value">${Number(value).toFixed(1)}%</span></div>`).join("") || `<div class="category-empty-state discount-preset-empty">No discount presets saved yet.</div>`;
          list.querySelectorAll("[data-remove-discount]").forEach(button => button.addEventListener("click", () => {
            const value = Number(button.dataset.removeDiscount);
            saveDiscountPresets((posSettings.discount_presets || []).filter(item => Math.abs(Number(item) - value) >= 0.001), { keepMenuOpen: true }).catch(fail);
          }));
        }
        if (triggerLabel) triggerLabel.textContent = `Saved discount presets (${next.length})`;
        $("discountPresetTrigger")?.setAttribute("aria-expanded", "true");
        // Re-enable the persistent Add New controls after a successful delete.
        controls.forEach(control => { control.disabled = false; });
      } else if (page === "settings" || page === "pos") {
        render();
      }
    } catch (error) {
      posSettings.discount_presets = previous;
      controls.forEach(control => { control.disabled = false; });
      console.error(error);
      toast(error.message || "Could not save discount presets");
    }
  }

  async function addDiscountPreset() {
    const input = $("discountPresetInput");
    const value = Number(input?.value);
    if (!input || !Number.isFinite(value) || value <= 0 || value > 100) {
      toast("Enter a discount from 0.1% to 100%.");
      return;
    }
    const rounded = Math.round(value * 10) / 10;
    const current = posSettings.discount_presets || [];
    if (current.some(item => Math.abs(Number(item) - rounded) < 0.001)) {
      toast("This discount preset already exists.");
      input.focus();
      return;
    }
    if (current.length >= 20) return toast("You can save up to 20 discount presets.");
    await saveDiscountPresets([...current, rounded]);
  }

  // 10. SETTINGS PAGE
  function settingsPage(root) {
    const canEditExchangeRate = profile?.role === "admin";
    const canViewExchangeRate = profile?.role === "admin" || profile?.role === "cashier";
    const canManagePosSettings = profile?.role === "admin";
    const canViewPosSettings = profile?.role === "admin" || profile?.role === "cashier";
    root.innerHTML = `
      ${canViewPosSettings ? `<div class="panel current-order-settings-panel">
        <div class="section-row"><div><h2>Current Order Settings</h2><p class="muted">Choose which features appear in Current Order</p></div></div>
        <div class="pos-setting-list">
          <label class="pos-setting-row"><span><b>Discount</b><small>Show the discount control in checkout</small></span><input type="checkbox" class="pos-setting-toggle" data-pos-setting="discount_enabled" ${posSettings.discount_enabled ? "checked" : ""} ${canManagePosSettings ? "" : "disabled"}></label>
          <label class="pos-setting-row"><span><b>Customer</b><small>Show the customer selector in checkout</small></span><input type="checkbox" class="pos-setting-toggle" data-pos-setting="customer_enabled" ${posSettings.customer_enabled ? "checked" : ""} ${canManagePosSettings ? "" : "disabled"}></label>
        </div>
        <p class="muted pos-settings-note">${canManagePosSettings ? "These settings apply to this Admin business and its staff." : "Only the Admin can change these settings."}</p>
        <div class="discount-presets-manager">
          <div class="discount-presets-heading"><b>Discount Presets</b><small>Cashiers can select only these saved percentages in POS.</small></div>
          ${canManagePosSettings ? `<div class="discount-preset-add-row discount-preset-add-outside"><input id="discountPresetInput" type="number" min="0.1" max="100" step="0.1" inputmode="decimal" placeholder="%" aria-label="New discount percentage"><button type="button" class="btn primary" id="addDiscountPreset">${svgIcon("plus")}<span>Add New</span></button></div>` : ""}
          <div class="discount-preset-control">
            <button type="button" class="category-picker-trigger discount-preset-trigger" id="discountPresetTrigger" aria-expanded="false">
              <span>Saved discount presets (${(posSettings.discount_presets || []).length})</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="category-permission-popover discount-preset-popover" id="discountPresetPopover" style="display:none" role="listbox">
              <div class="discount-preset-list" id="discountPresetList">
                ${(posSettings.discount_presets || []).map(value => canManagePosSettings
                  ? `<div class="category-permission-row"><span class="category-permission-name discount-preset-value">${Number(value).toFixed(1)}%</span><button type="button" class="category-delete-icon" data-remove-discount="${Number(value)}" aria-label="Remove ${Number(value)} percent discount" title="Remove discount">${svgIcon("trash")}</button></div>`
                  : `<div class="category-permission-row"><span class="category-permission-name discount-preset-value">${Number(value).toFixed(1)}%</span></div>`).join("") || `<div class="category-empty-state discount-preset-empty">No discount presets saved yet.</div>`}
              </div>
            </div>
          </div>
        </div>
      </div>` : ""}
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
        <div class="font-style-section">
          <div class="font-style-heading"><b>${t("font_style_title")}</b><small>${t("font_style_desc")}</small></div>
          <div class="font-style-options" role="group" aria-label="Khmer font style">
            <button type="button" class="font-style-option" data-khmer-font-value="mondulkiri" aria-pressed="false">
              <span class="font-style-option-copy"><b>${t("font_style_mondulkiri")}</b><small>${t("font_style_mondulkiri_desc")}</small><span class="font-style-preview mondulkiri-preview">សួស្តី កម្ពុជា ២០២៦</span></span><span class="font-style-selected" aria-hidden="true">${svgIcon("check")}</span>
            </button>
            <button type="button" class="font-style-option" data-khmer-font-value="system" aria-pressed="false">
              <span class="font-style-option-copy"><b>${t("font_style_system")}</b><small>${t("font_style_system_desc")}</small><span class="font-style-preview system-preview">សួស្តី កម្ពុជា ២០២៦</span></span><span class="font-style-selected" aria-hidden="true">${svgIcon("check")}</span>
            </button>
          </div>
        </div>
      </div>
      <div class="panel">
        <h2>YUKK POS V4.1 — Cloud Status</h2>
        <p><span class="live-dot"><span class="live-dot-indicator" aria-hidden="true"></span>Connected to Supabase Cloud</span></p>
        <p class="muted">Account: <b>${esc(profile?.full_name || "User")}</b> (${esc(profile?.role?.toUpperCase() || "")})</p>
        <p class="muted">Supabase Endpoint: <code>${esc(cfg.supabaseUrl)}</code></p>
        <div class="notice">
          Security Active: Role-Based Access Control (Owner / Admin / Staff), Branch Isolation (RLS), Protected RPCs, and Edge Function User Provisioning.
        </div>
      </div>
      <section class="activity-dashboard" aria-labelledby="activityHeading">
        <div class="activity-heading"><div><p class="activity-eyebrow">SYSTEM MONITOR</p><h2 id="activityHeading">Activity Logs</h2><p class="muted">Track important actions across your business.</p></div><button type="button" class="btn outline" id="refreshActivity">${svgIcon("refresh")}<span>Refresh</span></button></div>
        <div class="activity-stats" id="activityStats"><article class="activity-stat"><span>Total activities</span><strong>—</strong></article><article class="activity-stat"><span>POS checkouts</span><strong>—</strong></article><article class="activity-stat"><span>Today</span><strong>—</strong></article></div>
        <div class="activity-toolbar"><label class="activity-search">${svgIcon("search")}<input id="activitySearch" type="search" placeholder="Search user, invoice, action..." autocomplete="off"></label><select id="activityActionFilter" aria-label="Filter by action"><option value="">All actions</option></select><select id="activityBranchFilter" aria-label="Filter by branch"><option value="">All branches</option></select><input id="activityDateFilter" type="date" aria-label="Filter by date"></div>
        <div class="activity-results-line"><span id="activityResultCount">Loading activities…</span><span>Latest 100 records</span></div>
        <div id="activityLogs" class="activity-content" aria-live="polite"><div class="activity-loading">Loading activity history…</div></div><div id="activityPagination" class="activity-pagination"></div>
      </section>    `;
    if (document.documentElement.classList.contains("yukk-pwa-app")) {
      root.insertAdjacentHTML("beforeend", `<section class="pwa-settings-logout"><div><span class="pwa-overline">ACCOUNT</span><b>${lang === "km" ? "ចេញពីគណនី" : lang === "zh" ? "退出登录" : "Sign out"}</b><small>${lang === "km" ? "ចាកចេញពីគណនី YUKK POS នេះ" : lang === "zh" ? "退出当前 YUKK POS 账户" : "Sign out of this YUKK POS account"}</small></div><button type="button" data-pwa-logout aria-label="Logout">${svgIcon("logout")}<span>${lang === "km" ? "ចេញ" : lang === "zh" ? "退出" : "Logout"}</span></button></section>`);
      root.querySelector("[data-pwa-logout]")?.addEventListener("click", event => logout(event).catch(fail));
    }
    let activityRows = [];
    let activityPage = 1;
    const pageSize = 10;
    const dateKey = value => { const d=new Date(value); return Number.isNaN(d.getTime())?"":[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"); };
    const titleOf = value => String(value||"unknown").replace(/[_-]+/g," ").replace(/\b\w/g,c=>c.toUpperCase());
    const metaOf = row => { if(row.metadata&&typeof row.metadata==="object")return row.metadata; if(typeof row.metadata==="string"){try{return JSON.parse(row.metadata);}catch(_){}} return {}; };
    const branchOf = row => metaOf(row).branch_id||metaOf(row).branch||"";
    const filteredRows = () => { const q=($("activitySearch").value||"").toLowerCase().trim(),a=$("activityActionFilter").value,b=$("activityBranchFilter").value,d=$("activityDateFilter").value; return activityRows.filter(r=>{const h=[r.full_name,r.username,r.user_id,r.action,r.entity,r.entity_id,JSON.stringify(metaOf(r))].join(" ").toLowerCase();return(!q||h.includes(q))&&(!a||r.action===a)&&(!b||branchOf(r)===b)&&(!d||dateKey(r.created_at)===d);}); };
    const renderActivity = () => {
      const rows=filteredRows(),pages=Math.max(1,Math.ceil(rows.length/pageSize));activityPage=Math.min(activityPage,pages);
      const from=(activityPage-1)*pageSize,part=rows.slice(from,from+pageSize);
      $("activityResultCount").textContent=rows.length?"Showing "+(from+1)+"–"+Math.min(from+pageSize,rows.length)+" of "+rows.length+" activities":"No matching activities";
      const detail=r=>{const m=metaOf(r),entries=Object.entries(m);return '<details class="activity-details"><summary>View details'+svgIcon("chevron-down")+'</summary><div class="activity-detail-panel">'+(entries.length?'<dl class="activity-detail-grid">'+entries.map(([k,v])=>'<div><dt>'+esc(titleOf(k))+'</dt><dd>'+esc(typeof v==="object"&&v!==null?JSON.stringify(v):String(v??"—"))+'</dd></div>').join("")+'</dl>':'<p>No additional details recorded.</p>')+(r.entity_id?'<p class="activity-id"><b>Record ID</b><code>'+esc(r.entity_id)+'</code></p>':"")+'<details class="activity-json"><summary>Raw metadata</summary><pre>'+esc(JSON.stringify(m,null,2))+'</pre></details></div></details>';};
      if(!part.length)$("activityLogs").innerHTML='<div class="activity-empty"><b>No activities found</b><p>Try changing your search or filters.</p></div>';
      else {
        const cards=part.map(r=>{const m=metaOf(r),u=r.full_name||r.username||(r.user_id||"System activity"),d=new Date(r.created_at),dt=Number.isNaN(d.getTime())?"Unknown date":d.toLocaleString(),a=String(r.action||""),tone=a.includes("checkout")?"sale":a.includes("deactivat")||a.includes("delete")?"danger":a.includes("stock")||a.includes("adjust")?"stock":a.includes("upsert")?"create":"update",iconName=tone==="sale"?"arrow-up-right":tone==="danger"?"close":tone==="stock"?"arrows-up-down":tone==="create"?"layers":"circle-dot",icon=svgIcon(iconName,"activity-svg-icon"),invoice=m.invoice?'<small class="activity-invoice">'+esc(m.invoice)+'</small>':"";return {u,dt,tone,icon,invoice,action:titleOf(a),entity:esc(r.entity||"—"),details:detail(r)};});
        $("activityLogs").innerHTML='<div class="activity-table-wrap"><table class="activity-table"><thead><tr><th>Activity</th><th>User</th><th>Date & time</th><th>Entity</th><th>Details</th></tr></thead><tbody>'+cards.map(v=>'<tr><td><span class="activity-action-icon '+v.tone+'">'+v.icon+'</span><span class="activity-action-cell"><b>'+esc(v.action)+'</b>'+v.invoice+'</span></td><td>'+esc(v.u)+'</td><td class="activity-date">'+esc(v.dt)+'</td><td><span class="activity-entity">'+v.entity+'</span></td><td>'+v.details+'</td></tr>').join("")+'</tbody></table></div><div class="activity-mobile-list">'+cards.map(v=>'<article class="activity-mobile-card"><div class="activity-mobile-top"><span class="activity-action-icon '+v.tone+'">'+v.icon+'</span><div class="activity-mobile-title"><b>'+esc(v.action)+'</b>'+v.invoice+'</div><span class="activity-entity">'+v.entity+'</span></div><div class="activity-mobile-meta">'+esc(v.u)+' · '+esc(v.dt)+'</div>'+v.details+'</article>').join("")+'</div>';
      }
      $("activityPagination").innerHTML=rows.length>pageSize?'<button class="mini" id="activityPrev" '+(activityPage===1?"disabled":"")+'>Previous</button><span>Page '+activityPage+' of '+pages+'</span><button class="mini" id="activityNext" '+(activityPage===pages?"disabled":"")+'>Next</button>':"";
      $("activityPrev")?.addEventListener("click",()=>{activityPage--;renderActivity();});$("activityNext")?.addEventListener("click",()=>{activityPage++;renderActivity();});
    };
    const loadLogs = async () => {
      const button=$("refreshActivity");button.disabled=true;button.textContent="Loading…";
      try {
        const {data,error}=await cloud.rpc("yukk_get_activity_logs",{p_limit:100});if(error)throw error;
        activityRows=Array.isArray(data)?data:[];activityPage=1;
        const actions=[...new Set(activityRows.map(r=>r.action).filter(Boolean))].sort(),branches=[...new Set(activityRows.map(branchOf).filter(Boolean))].sort();
        $("activityActionFilter").innerHTML='<option value="">All actions</option>'+actions.map(v=>'<option value="'+esc(v)+'">'+esc(titleOf(v))+'</option>').join("");
        $("activityBranchFilter").innerHTML='<option value="">All branches</option>'+branches.map(v=>'<option value="'+esc(v)+'">'+esc(v.length>18?v.slice(0,8)+"…"+v.slice(-6):v)+'</option>').join("");
        const today=dateKey(new Date()),checkout=activityRows.filter(r=>String(r.action||"").includes("checkout")).length,todayCount=activityRows.filter(r=>dateKey(r.created_at)===today).length;
        $("activityStats").innerHTML='<article class="activity-stat"><span>Total activities</span><strong>'+activityRows.length+'</strong><small>Latest records</small></article><article class="activity-stat"><span>POS checkouts</span><strong>'+checkout+'</strong><small>Sales recorded</small></article><article class="activity-stat"><span>Today</span><strong>'+todayCount+'</strong><small>Activities today</small></article>';
        renderActivity();
      } catch(error) { console.error(error);$("activityLogs").innerHTML='<div class="activity-error"><b>Could not load activity logs</b><p>'+esc(error.message||"Please try again.")+'</p></div>'; }
      finally {button.disabled=false;button.innerHTML=svgIcon("refresh")+'<span>Refresh</span>';}
    };
    $("refreshActivity").addEventListener("click",loadLogs);
    ["activitySearch","activityActionFilter","activityBranchFilter","activityDateFilter"].forEach(id=>$(id).addEventListener(id==="activitySearch"?"input":"change",()=>{activityPage=1;renderActivity();}));
    
    root.querySelectorAll("[data-theme-value]").forEach(button => { button.addEventListener("click", () => setThemePreference(button.dataset.themeValue)); });
    applyTheme();
    applyKhmerFontPreference();
    root.querySelectorAll("[data-khmer-font-value]").forEach(button => {
      button.addEventListener("click", () => setKhmerFontPreference(button.dataset.khmerFontValue));
    });
    $("saveExchangeRate")?.addEventListener("click", saveExchangeRate);
    root.querySelectorAll("[data-pos-setting]").forEach(control => control.addEventListener("change", () => savePosSetting(control.dataset.posSetting, control.checked)));
    const discountPresetTrigger = $("discountPresetTrigger");
    const discountPresetPopover = $("discountPresetPopover");
    if (discountPresetTrigger && discountPresetPopover) {
      const discountPresetHome = discountPresetPopover.parentElement;
      const closeDiscountPresetMenu = () => {
        discountPresetTrigger.setAttribute("aria-expanded", "false");
        discountPresetPopover.style.setProperty("display", "none", "important");
        discountPresetPopover.removeAttribute("data-floating");
        if (discountPresetHome && discountPresetPopover.parentElement !== discountPresetHome) discountPresetHome.appendChild(discountPresetPopover);
      };
      discountPresetTrigger.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        const opening = discountPresetTrigger.getAttribute("aria-expanded") !== "true";
        closeDiscountPresetMenu();
        if (!opening) return;
        // Portal to body so ancestor panels, stacking contexts and overflow cannot clip the menu.
        document.body.appendChild(discountPresetPopover);
        discountPresetPopover.setAttribute("data-floating", "true");
        const triggerRect = discountPresetTrigger.getBoundingClientRect();
        discountPresetPopover.style.setProperty("position", "fixed", "important");
        discountPresetPopover.style.setProperty("z-index", "2147483000", "important");
        discountPresetPopover.style.setProperty("display", "flex", "important");
        discountPresetPopover.style.setProperty("left", `${Math.max(8, Math.min(triggerRect.left, window.innerWidth - triggerRect.width - 8))}px`, "important");
        discountPresetPopover.style.setProperty("width", `${Math.min(triggerRect.width, window.innerWidth - 16)}px`, "important");
        discountPresetPopover.style.setProperty("top", `${triggerRect.bottom + 6}px`, "important");
        discountPresetPopover.style.setProperty("bottom", "auto", "important");
        const availableBelow = window.innerHeight - triggerRect.bottom - 16;
        const availableAbove = triggerRect.top - 16;
        const openBelow = availableBelow >= 100 || availableBelow >= availableAbove;
        const availableHeight = Math.max(72, Math.min(260, window.innerHeight * 0.38, openBelow ? availableBelow : availableAbove));
        discountPresetPopover.style.setProperty("max-height", `${availableHeight}px`, "important");
        if (!openBelow) {
          const menuHeight = discountPresetPopover.getBoundingClientRect().height;
          discountPresetPopover.style.setProperty("top", `${Math.max(8, triggerRect.top - menuHeight - 6)}px`, "important");
        }
        discountPresetTrigger.setAttribute("aria-expanded", "true");
      });
      document.addEventListener("click", event => {
        if (!discountPresetPopover.contains(event.target) && !discountPresetTrigger.contains(event.target)) closeDiscountPresetMenu();
      });
      discountPresetPopover.addEventListener("click", event => event.stopPropagation());
      window.addEventListener("resize", closeDiscountPresetMenu);
      // Scrolling inside the floating menu must not close it; only page/ancestor scroll dismisses it.
      window.addEventListener("scroll", event => {
        if (!discountPresetPopover.contains(event.target)) closeDiscountPresetMenu();
      }, true);
    }
    $("addDiscountPreset")?.addEventListener("click", () => addDiscountPreset().catch(fail));
    root.querySelectorAll("[data-remove-discount]").forEach(button => button.addEventListener("click", () => {
      const value = Number(button.dataset.removeDiscount);
      saveDiscountPresets((posSettings.discount_presets || []).filter(item => Math.abs(Number(item) - value) >= 0.001), { keepMenuOpen: true }).catch(fail);
    }));
    loadLogs();
  }

  // App Lifecycle & Auth
  async function refresh() {
    await loadExchangeRate();
    await loadPosSettings();
    // Load the signed-in user's overrides BEFORE loading data or deciding access.
    if (profile) {
      const { data, error } = await cloud.from("user_permissions")
        .select("permission_key,enabled").eq("user_id", profile.id);
      if (error) throw error;
      myPermissionRows = data || [];
      myPermissionsLoaded = true;
    }
    syncNavigation();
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
    authDiagnostic("profile-load-start");
    const { data: prof, error } = await cloud.from("profiles").select("id,full_name,role,is_active").eq("id", user.id).single();
    if (error) {
      authDiagnostic("profile-load-failed", { errorCode: error.code || null });
      throw error;
    }
    authDiagnostic("profile-load-success", { active: Boolean(prof?.is_active) });
    if (!prof.is_active) throw new Error("Account is inactive. Contact Owner.");
    profile = prof;
    $("appShell").classList.toggle("staff-account", prof.role === "cashier" || prof.role === "staff");

    $("userName").textContent = prof.full_name || user.email;
    $("userRoleBadge").textContent = prof.role;
    $("userAvatar").textContent = (prof.full_name || "Y").charAt(0).toUpperCase();

    page = "dashboard";
    syncNavigation();

    // Reveal the authenticated app shell before loading business data.
    // A failed table/RLS request must not send a valid user back to Login.
    $("loginScreen").classList.add("hidden");
    $("appShell").classList.remove("hidden");
    applyLanguage(lang);
    try {
      render();
    } catch (renderError) {
      console.error("YUKK POS initial render failed:", renderError);
    }

    try {
      await refresh();
    } catch (dataError) {
      console.error("YUKK POS data refresh failed:", dataError);
      try { render(); } catch (renderError) {
        console.error("YUKK POS fallback render failed:", renderError);
      }
      toast((({ km: "បាន Login ហើយ ប៉ុន្តែមានបញ្ហាផ្ទុកទិន្នន័យ៖ ", en: "Signed in, but some data could not load: ", zh: "已登录，但部分数据加载失败：" })[lang]) + (dataError?.message || "Unknown error"));
    }
  }

  let loginInProgress = false;

  async function signIn(e) {
    e.preventDefault();
    // Prevent overlapping requests: a late failed attempt must never clear a
    // session created by an earlier successful tap (especially on iOS/PWA).
    authDiagnostic("login-submit");
    if (loginInProgress) {
      authDiagnostic("login-ignored-duplicate");
      return;
    }
    let loginStage = "prepare";
    loginInProgress = true;
    const form = $("loginForm");
    const submitButton = form.querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;

    const identity = $("email").value.trim();
    const password = $("password").value;
    const message = $("loginMessage");
    message.textContent = ({ km: "កំពុងចូលប្រើ...", en: "Signing in...", zh: "正在登录…" })[lang];
    try {
      let user = null;
      // All account types (Owner, Admin and Staff) sign in with username only.
      loginStage = "username-auth";
      authDiagnostic("login-auth-start", { method: "username" });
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
      authDiagnostic("login-auth-success", { method: "username", hasUser: Boolean(user) });
      if (!user) throw new Error("Could not load authenticated user");
      loginStage = "profile-load";
      message.textContent = ({ km: "បានផ្ទៀងផ្ទាត់គណនី កំពុងផ្ទុកព័ត៌មាន...", en: "Account verified. Loading your profile...", zh: "账号已验证，正在加载个人资料…" })[lang];
      authDiagnostic("login-profile-start");
      try {
        await showApp(user);
      } catch (appError) {
        console.error("YUKK POS dashboard initialization failed:", appError);
        message.textContent = (lang === "km"
          ? "បានចូលគណនីហើយ ប៉ុន្តែ Dashboard មិនអាចផ្ទុកបាន៖ "
          : "Signed in, but the dashboard could not load: ") + (appError?.message || "Unknown error");
        return;
      }
      loginStage = "complete";
      authDiagnostic("login-ui-ready");
      // Activity logging is non-blocking for authentication. A log failure
      // must not make a successful sign-in appear to have failed.
      try {
        await logActivity("login", "auth", { role: profile?.role || null });
      } catch (activityError) {
        console.warn("YUKK POS login activity log failed:", activityError);
      }
    } catch (err) {
      // Do not sign out here: a failed/overlapping login request must not
      // destroy an already-established Supabase session.
      authDiagnostic("login-failed", { stage: loginStage, errorCode: err?.code || null });
      message.textContent = err.message || (lang === "km" ? "ចូលប្រើមិនបានជោគជ័យ" : "Sign in failed");
    } finally {
      loginInProgress = false;
      if (submitButton) submitButton.disabled = false;
    }
  }

  let logoutInProgress = false;

  async function logout(event) {
    // Only a real user click may request logout; accidental/scripted clicks
    // must never clear a persisted Home Screen PWA session.
    if (!event?.isTrusted || logoutInProgress) return;
    const confirmed = await yukkConfirm(lang === "km"
      ? "តើអ្នកចង់ចេញពីគណនីនេះមែនទេ?"
      : lang === "zh" ? "确定要退出登录吗？" : "Are you sure you want to log out?");
    if (!confirmed) return;

    logoutInProgress = true;
    const button = $("logoutBtn");
    if (button) button.disabled = true;
    try {
      await logActivity("logout", "auth", { role: profile?.role || null });
      const { error } = await cloud.auth.signOut({ scope: "local" });
      if (error) throw error;
      profile = null;
      myPermissionRows = [];
      myPermissionsLoaded = false;
      cart = [];
      $("appShell").classList.add("hidden");
      $("loginScreen").classList.remove("hidden");
    } finally {
      logoutInProgress = false;
      if (button) button.disabled = false;
    }
  }

  async function boot() {
    if (!cloud) {
      $("loginMessage").textContent = "Supabase configuration is missing.";
      return;
    }
    $("todayLabel").textContent = new Date().toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    applyLanguage(lang);
    applyTheme();
    checkCloudConnection();
    window.addEventListener("offline", () => { checkCloudConnection(); toast(({ km: "គ្មានការតភ្ជាប់ Internet", en: "You are offline", zh: "当前处于离线状态" })[lang]); });
    window.addEventListener("online", () => { checkCloudConnection(); toast(({ km: "បានភ្ជាប់ Internet វិញ", en: "Connection restored", zh: "网络连接已恢复" })[lang]); });
    window.setInterval(checkCloudConnection, 45000);

    // Language switchers
    document.querySelectorAll(".language-picker [data-lang]").forEach(btn => {
      btn.addEventListener("click", () => applyLanguage(btn.dataset.lang));
    });
    // Native dialog top-layer stacking now keeps the modal above the topbar language picker.

    // Keep the compact language menu predictable on touch and keyboard.
    document.addEventListener("click", event => {
      const target = event.target instanceof Element ? event.target : null;
      const activePicker = target?.closest(".language-picker");
      document.querySelectorAll(".language-picker[open]").forEach(picker => {
        if (picker !== activePicker) picker.open = false;
      });
    });
    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      const openPicker = document.querySelector(".language-picker[open]");
      if (!openPicker) return;
      event.preventDefault();
      openPicker.open = false;
      openPicker.querySelector("summary")?.focus();
    });
    document.addEventListener("click", event => {
      const button = event.target.closest("#currencyToggle [data-currency]");
      if (button) setDisplayCurrency(button.dataset.currency);
    });
    applyCurrency();

    $("loginForm").addEventListener("submit", e => signIn(e).catch(fail));
    const ownerResetDialog = $("ownerResetDialog");
    $("openOwnerReset").addEventListener("click", () => {
      $("ownerResetMessage").textContent = "";
      ownerResetDialog.showModal();
    });
    $("closeOwnerReset").addEventListener("click", () => ownerResetDialog.close());
    $("cancelOwnerReset").addEventListener("click", () => ownerResetDialog.close());
    $("ownerResetForm").addEventListener("submit", async event => {
      event.preventDefault();
      const message = $("ownerResetMessage");
      const button = $("submitOwnerReset");
      const newPassword = $("resetOwnerPassword").value;
      if (newPassword !== $("resetOwnerPasswordConfirm").value) {
        message.textContent = lang === "km" ? "ពាក្យសម្ងាត់មិនត្រូវគ្នាទេ។" : "Passwords do not match.";
        return;
      }
      button.disabled = true;
      message.textContent = lang === "km" ? "កំពុងផ្ទៀងផ្ទាត់..." : "Verifying Owner Key...";
      try {
        const { data, error } = await cloud.functions.invoke("reset-owner-password", {
          body: {
            username: $("resetOwnerUsername").value.trim().toLowerCase(),
            owner_key: $("resetOwnerKey").value,
            new_password: newPassword
          }
        });
        if (error) throw new Error(await getFunctionErrorMessage(error));
        if (data?.error) throw new Error(data.error);
        message.textContent = lang === "km" ? "បានកំណត់ពាក្យសម្ងាត់ថ្មីជោគជ័យ។ សូមចូលដោយ Username និង Password ថ្មី។" : "Password reset. Sign in with your username and new password.";
        $("password").value = "";
        $("email").value = $("resetOwnerUsername").value.trim().toLowerCase();
        $("resetOwnerKey").value = "";
        $("resetOwnerPassword").value = "";
        $("resetOwnerPasswordConfirm").value = "";
      } catch (error) {
        message.textContent = error.message || "Password reset failed.";
      } finally {
        button.disabled = false;
      }
    });
    $("logoutBtn").onclick = event => logout(event).catch(fail);
    $("mainNav").onclick = e => {
      const b = e.target.closest("[data-page]");
      if (b) setPage(b.dataset.page);
    };
    $("pwaTabbar").onclick = event => {
      const tab = event.target.closest("[data-app-page]");
      if (tab) setPage(tab.dataset.appPage);
      else if (event.target.closest("[data-app-menu]")) $("sidebar").classList.toggle("open");
    };
    const closeCurrentBranchMenu = () => {
      $("currentBranchMenu").hidden = true;
      $("currentBranchTrigger").setAttribute("aria-expanded", "false");
    };
    $("currentBranchTrigger").onclick = () => {
      const open = $("currentBranchMenu").hidden;
      $("currentBranchMenu").hidden = !open;
      $("currentBranchTrigger").setAttribute("aria-expanded", String(open));
    };
    $("currentBranchMenu").onclick = event => {
      const option = event.target.closest("[data-current-branch]");
      if (!option) return;
      const nextBranch = option.dataset.currentBranch;
      closeCurrentBranchMenu();
      if (nextBranch === currentBranch) return;
      $("branchSelect").value = nextBranch;
      currentBranch = nextBranch;
      cart = [];
      discountAmount = 0;
      discountPercent = 0;
      refresh().then(() => render()).catch(fail);
    };
    document.addEventListener("pointerdown", event => {
      if (!event.target.closest(".current-branch-picker")) closeCurrentBranchMenu();
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape") closeCurrentBranchMenu();
    });
    $("branchSelect").onchange = () => {
      currentBranch = $("branchSelect").value;
      cart = [];
      discountAmount = 0;
      discountPercent = 0;
      render();
    };
    const mobileSidebar = $("sidebar");
    const closeMobileSidebar = () => mobileSidebar?.classList.remove("open");
    $("menuBtn").onclick = event => {
      event.stopPropagation();
      mobileSidebar?.classList.toggle("open");
    };
    // Close the mobile Main Menu whenever the user taps the page layout outside the sidebar.
    document.addEventListener("pointerdown", event => {
      if (!mobileSidebar?.classList.contains("open")) return;
      if (event.target.closest("#sidebar") || event.target.closest("#menuBtn")) return;
      closeMobileSidebar();
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape") closeMobileSidebar();
    });

    // Branch creation modal
    $("branchForm").addEventListener("submit", async event => {
      event.preventDefault();
      const errorBox = $("branchFormError");
      const saveButton = $("saveBranch");
      errorBox.hidden = true;
      errorBox.textContent = "";
      const name = $("branchName").value.trim();
      if (!name) { $("branchName").focus(); return; }
      saveButton.disabled = true;
      try {
        const branchPayload = { name, address: $("branchAddress").value.trim(), phone: $("branchPhone").value.trim(), is_active: true, owner_admin_id: profile.id };
        const { error } = await cloud.from("branches").insert(branchPayload);
        if (error) throw error;
        await logActivity("branch_created", "branch", { name });
        $("branchDialog").close();
        await refresh();
        toast(lang === "km" ? "បានបង្កើតសាខាជោគជ័យ" : "Branch created");
      } catch (error) {
        errorBox.textContent = error?.message || (lang === "km" ? "បង្កើតសាខាមិនបានទេ" : "Could not create branch. Please try again.");
        errorBox.hidden = false;
      } finally { saveButton.disabled = false; }
    });
    $("closeBranch").onclick = $("cancelBranch").onclick = () => $("branchDialog").close();

    // Product Modal
    $("productForm").addEventListener("submit", e => {
      const errorBox = $("productFormError");
      if (errorBox) { errorBox.hidden = true; errorBox.textContent = ""; }
      saveProduct(e).catch(error => {
        console.error("Add Product failed:", error);
        const box = $("productFormError");
        const duplicateSku = error?.code === "23505" ||
          /products_sku_unique_idx|products_tenant_sku_uidx|duplicate key value violates unique constraint/i.test(error?.message || "");
        const message = duplicateSku
          ? (lang === "km" ? "SKU / បាកូដនេះមានរួចហើយក្នុងអាជីវកម្មនេះ។ សូមបញ្ចូល SKU ផ្សេង។" : "This SKU / barcode is already used in this business. Please enter a different one.")
          : (error?.message || (lang === "km" ? "រក្សាទុកមិនបានទេ សូមពិនិត្យព័ត៌មាន និងសាកល្បងម្ដងទៀត" : "Could not save product. Check the details and try again."));
        if (box) {
          box.textContent = message;
          box.hidden = false;
          box.scrollIntoView({ block: "nearest", behavior: "smooth" });
        } else toast(message);
      });
    });
    $("closeProduct").onclick = $("cancelProduct").onclick = () => $("productDialog").close();
    $("scanForProductBtn").onclick = () => startBarcodeScanner("product");
    $("pName").addEventListener("input", () => { $("pName").dataset.barcodeAutofilled = "false"; });
    $("pSku").addEventListener("keydown", event => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      lookupProductDetailsByBarcode($("pSku").value).catch(error => console.warn("Product barcode lookup failed:", error));
    });

    // Scanner Modal
    $("closeScanner").onclick = stopBarcodeScanner;

    // Staff Modal
    $("staffForm").addEventListener("submit", e => createStaffAccount(e).catch(fail));
    $("closeStaff").onclick = $("cancelStaff").onclick = () => $("staffDialog").close();

    // ABA PayWay QR Modal
    $("closeAbaPayment").onclick = () => $("abaPaymentDialog").close();
    $("cancelAbaPayment").onclick = () => cancelAbaPayment().catch(fail);
    $("abaPaymentDialog").addEventListener("cancel", () => {
      // Closing the dialog does not cancel the provider transaction; status polling continues.
    });

    // Receipt Modal
    $("closeReceipt").onclick = $("closeReceiptBtn").onclick = () => $("receiptDialog").close();
    $("printReceiptBtn").onclick = () => window.print();

    // Restore the persisted Supabase session after the client has emitted
    // INITIAL_SESSION. This avoids racing the auth storage initialization on reload.
    authDiagnostic("startup-session-restore-start");
    let session = null;
    let authSubscription = null;
    try {
      const initialSessionPromise = new Promise(resolve => {
        const listener = cloud.auth.onAuthStateChange((event, authSession) => {
          if (event === "INITIAL_SESSION") {
            authDiagnostic("startup-initial-session", { hasSession: Boolean(authSession) });
            resolve(authSession || null);
          }
        });
        authSubscription = listener?.data?.subscription || null;
      });
      const initialSession = await Promise.race([
        initialSessionPromise,
        new Promise(resolve => setTimeout(() => resolve(undefined), 5000))
      ]);
      authSubscription?.unsubscribe();

      if (initialSession !== undefined) {
        session = initialSession;
      } else {
        const { data, error } = await cloud.auth.getSession();
        if (error) throw error;
        session = data?.session || null;
      }

      if (!session) {
        const { data, error } = await cloud.auth.getSession();
        if (error) throw error;
        session = data?.session || null;
      }
      if (!session) {
        const refreshed = await cloud.auth.refreshSession();
        if (!refreshed.error) session = refreshed.data?.session || null;
      }

      if (session?.user) {
        authDiagnostic("startup-session-found");
        await showApp(session.user);
        authDiagnostic("startup-session-restored");
      } else {
        authDiagnostic("startup-no-session");
        $("loginMessage").textContent = lang === "km"
          ? "រកមិនឃើញ Session ដែលបានរក្សាទុកទេ។ សូម Login ម្តងទៀត ហើយសាក Refresh។"
          : "No saved login session was found. Please sign in again and retry refresh.";
      }
    } catch (e) {
      authSubscription?.unsubscribe();
      console.error("YUKK POS session restore failed:", e);
      authDiagnostic("startup-session-restore-failed", { errorCode: e?.code || null });
      $("loginMessage").textContent = (lang === "km"
        ? "ស្ដារ Login មិនបានទេ៖ "
        : "Could not restore login: ") + (e?.message || "Unknown error");
    }
  }

  // iOS input zoom is prevented by the 16px mobile form-control rule in styles.css.


  // Native mobile number pads + a small KHR quick-entry accessory.
  const isKhrAmountField = field => {
    if (!field || field.tagName !== "INPUT") return false;
    if (["pCostKhr", "pPriceKhr"].includes(field.id)) return true;
    return field.id === "financeAmount" && document.getElementById("financeCurrency")?.value === "KHR";
  };
  const configureNumericInput = field => {
    if (!(field instanceof HTMLInputElement) || field.type !== "number") return;
    const integerOnly = Number(field.step || 1) >= 1 && !String(field.step).includes(".");
    field.inputMode = integerOnly ? "numeric" : "decimal";
    field.setAttribute("enterkeyhint", "done");
    field.setAttribute("pattern", integerOnly ? "[0-9]*" : "[0-9]*[.,]?[0-9]*");
  };
  document.querySelectorAll('input[type="number"]').forEach(configureNumericInput);
  const numericAccessory = document.createElement("div");
  numericAccessory.className = "yukk-number-accessory";
  numericAccessory.hidden = true;
  numericAccessory.setAttribute("role", "toolbar");
  numericAccessory.setAttribute("aria-label", "Quick number keys");
  numericAccessory.innerHTML = '<span class="yukk-number-accessory-label">KHR QUICK KEYS</span><button type="button" data-number-insert="00">00</button><button type="button" data-number-insert="0">0</button><button type="button" class="yukk-number-done" data-number-done>Done</button>';
  document.body.appendChild(numericAccessory);
  let activeNumericField = null;
  const updateNumericAccessoryPosition = () => {
    if (!window.visualViewport) return;
    const inset = Math.max(0, window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop);
    document.documentElement.style.setProperty("--yukk-keyboard-inset", inset + "px");
  };
  document.addEventListener("focusin", event => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement)) return;
    configureNumericInput(field);
    activeNumericField = field;
    const showQuickKeys = isKhrAmountField(field) && window.matchMedia("(max-width: 1024px)").matches;
    numericAccessory.hidden = !showQuickKeys;
    if (showQuickKeys) updateNumericAccessoryPosition();
  }, true);
  document.addEventListener("focusout", event => {
    if (event.target !== activeNumericField) return;
    window.setTimeout(() => {
      if (!numericAccessory.contains(document.activeElement)) {
        numericAccessory.hidden = true;
        activeNumericField = null;
      }
    }, 80);
  }, true);
  numericAccessory.addEventListener("pointerdown", event => {
    if (event.target.closest("button")) event.preventDefault();
  });
  numericAccessory.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || !activeNumericField) return;
    if (button.hasAttribute("data-number-done")) {
      numericAccessory.hidden = true;
      activeNumericField.blur();
      return;
    }
    const value = button.dataset.numberInsert;
    if (!/^0{1,2}$/.test(value)) return;
    const field = activeNumericField;
    field.value = String(field.value || "") + value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
  window.visualViewport?.addEventListener("resize", updateNumericAccessoryPosition);
  window.visualViewport?.addEventListener("scroll", updateNumericAccessoryPosition);

    boot().catch(fail);
})();
