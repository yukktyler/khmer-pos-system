(() => {
  "use strict";

  const cloud = window.YUKK_POS_CLOUD?.client;
  const cfg = window.YUKK_POS_CLOUD_CONFIG || {};
  const $ = id => document.getElementById(id);
  const money = n => (cfg.currencySymbol || "$") + Number(n || 0).toFixed(2);
  const todayStr = () => new Date().toLocaleDateString("en-CA");

  // State
  let lang = localStorage.getItem("yukk_pos_lang") || cfg.defaultLanguage || "kh";
  let profile = null;
  let allBranches = [];
  let branches = [];
  let userBranchIds = [];
  let products = [];
  let inventory = [];
  let sales = [];
  let saleItems = [];
  let stockMovements = [];
  let staffList = [];
  let staffBranchMap = [];
  let currentBranch = null;
  let cart = [];
  let discountAmount = 0;
  let page = "dashboard";
  let chartPeriod = "daily";
  let html5QrScanner = null;
  let scanTargetMode = "pos"; // "pos" or "product"

  const I18N = {
    kh: {
      login_title: "ចូលប្រើប្រព័ន្ធ",
      login_sub: "ចូលប្រើដោយប្រើគណនី YUKK POS Cloud របស់អ្នក",
      email_label: "អ៊ីមែល / Email",
      password_label: "ពាក្យសម្ងាត់ / Password",
      sign_in_btn: "ចូលប្រើប្រព័ន្ធ / Sign In",
      login_note: "ប្រើគណនី Owner, Admin ឬ Staff ដែលបានបង្កើតក្នុងប្រព័ន្ធ។",
      logout_btn: "ចាកចេញ",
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
      prod_name: "ឈ្មោះទំនិញ",
      prod_sku: "បាកូដ / SKU",
      prod_cat: "ប្រភេទទំនិញ",
      prod_cost: "តម្លៃដើម ($)",
      prod_price: "តម្លៃលក់ ($)",
      prod_stock: "ចំនួនស្តុក",
      prod_min: "ស្តុកអប្បបរមា",
      prod_branch: "សាខា",
      prod_image: "រូបភាពផលិតផល (1:1 · Optional)",
      image_upload_hint: "ប្រសិនបើ Storage Bucket មិនទាន់បានកំណត់ ប្រព័ន្ធនឹងរក្សាទុកទំនិញដោយគ្មានរូបភាព។",
      cancel: "បោះបង់",
      save: "រក្សាទុក",
      close: "បិទ",
      scan_barcode_title: "ស្កេនបាកូដទំនិញ",
      scan_hint: "ដាក់បាកូដឱ្យចំកាមេរ៉ា ឬប្រើម៉ាស៊ីនស្កេន USB/Bluetooth ដោយផ្ទាល់។",
      add_staff_title: "បង្កើតគណនីបុគ្គលិកថ្មី",
      staff_fullname: "ឈ្មោះពេញ",
      staff_role: "តួនាទី (Role)",
      assign_branches: "ជ្រើសរើសសាខាដែលអាចប្រើបាន",
      add_branch_title: "បង្កើតសាខាថ្មី",
      branch_name_label: "ឈ្មោះសាខា",
      branch_address_label: "អាសយដ្ឋាន",
      branch_phone_label: "លេខទូរស័ព្ទ",
      edit_branch_title: "កែសម្រួលសាខា",
      export_csv: "ទាញយក CSV",
      void_sale: "បោះបង់វិក្កយបត្រ",
      voided_badge: "Void",
      search_placeholder_general: "ស្វែងរក...",
      create_account_btn: "បង្កើតគណនី",
      receipt_title: "វិក្កយបត្រលក់ទំនិញ",
      print_receipt: "បោះពុម្ពវិក្កយបត្រ",
      today_sales: "លក់ប្រចាំថ្ងៃ",
      gross_profit: "ប្រាក់ចំណេញដុល",
      orders_today: "ចំនួនវិក្កយបត្រ",
      active_products: "ចំនួនផលិតផល",
      low_stock: "ផលិតផលជិតអស់ស្តុក",
      out_of_stock: "ទំនិញអស់ស្តុក",
      inv_alerts: "ផលិតផលជិតអស់ស្តុក",
      recent_tx: "ប្រតិបត្តិការថ្មីៗ",
      view_all: "មើលទាំងអស់",
      add_product_btn: "＋ បង្កើតផលិតផលថ្មី",
      scan_btn: "📷 Scan Barcode",
      current_order: "បញ្ជីកុម្ម៉ង់បច្ចុប្បន្ន",
      clear_cart: "សម្អាត",
      discount_label: "បញ្ចុះតម្លៃ ($)",
      subtotal_label: "សរុបរង",
      total_label: "តម្លៃសរុប",
      cash_received: "ប្រាក់ទទួល ($)",
      change_due: "ប្រាក់អាប់ ($)",
      payment_method: "វិធីបង់ប្រាក់",
      complete_sale: "បង្កើត Invoice & បោះពុម្ព",
      cart_empty: "មិនទាន់មានទំនិញក្នុងកន្ត្រកទេ",
      no_data: "មិនមានទិន្នន័យទេ",
      owner_only_notice: "មុខងារគ្រប់គ្រងផលិតផល ស្តុក និងបុគ្គលិក កំណត់សម្រាប់តែ Owner ប៉ុណ្ណោះ។"
    },
    en: {
      login_title: "System Sign In",
      login_sub: "Sign in with your YUKK POS Cloud account",
      email_label: "Email Address",
      password_label: "Password",
      sign_in_btn: "Sign In",
      login_note: "Use your Owner, Admin, or Staff account credentials.",
      logout_btn: "Log Out",
      current_branch: "Current Branch",
      nav_dashboard: "Dashboard",
      nav_pos: "POS — Sales",
      nav_products: "Products",
      nav_inventory: "Inventory",
      nav_sales: "Sales History",
      nav_reports: "Reports",
      nav_branches: "Branches",
      nav_staff: "Staff & Permissions",
      nav_settings: "Settings",
      cloud_online: "CLOUD",
      prod_name: "Product Name",
      prod_sku: "Barcode / SKU",
      prod_cat: "Category",
      prod_cost: "Cost Price ($)",
      prod_price: "Selling Price ($)",
      prod_stock: "Stock Quantity",
      prod_min: "Minimum Stock",
      prod_branch: "Target Branch",
      prod_image: "Product Image (1:1 · Optional)",
      image_upload_hint: "If Storage is not configured yet, products save cleanly without an image.",
      cancel: "Cancel",
      save: "Save",
      close: "Close",
      scan_barcode_title: "Scan Product Barcode",
      scan_hint: "Point camera at barcode or use a USB/Bluetooth barcode scanner.",
      add_staff_title: "Create New Account",
      staff_fullname: "Full Name",
      staff_role: "Account Role",
      assign_branches: "Assigned Branches",
      add_branch_title: "Create New Branch",
      branch_name_label: "Branch Name",
      branch_address_label: "Address",
      branch_phone_label: "Phone",
      edit_branch_title: "Edit Branch",
      export_csv: "Export CSV",
      void_sale: "Void Invoice",
      voided_badge: "Void",
      search_placeholder_general: "Search...",
      create_account_btn: "Create Account",
      receipt_title: "Sales Receipt",
      print_receipt: "Print Receipt",
      today_sales: "Today's Sales",
      gross_profit: "Gross Profit",
      orders_today: "Invoices Today",
      active_products: "Active Products",
      low_stock: "Low Stock",
      out_of_stock: "Out of Stock",
      inv_alerts: "Low Stock Alerts",
      recent_tx: "Recent Transactions",
      view_all: "View All",
      add_product_btn: "＋ New Product",
      scan_btn: "📷 Scan Barcode",
      current_order: "Current Order",
      clear_cart: "Clear",
      discount_label: "Discount ($)",
      subtotal_label: "Subtotal",
      total_label: "Grand Total",
      cash_received: "Cash Received ($)",
      change_due: "Change Due ($)",
      payment_method: "Payment Method",
      complete_sale: "Complete Sale & Receipt",
      cart_empty: "Cart is empty",
      no_data: "No records found",
      owner_only_notice: "Product, inventory, and account management are restricted to Owner."
    }
  };

  function t(key) {
    return I18N[lang]?.[key] || I18N.en[key] || key;
  }

  // Permission Helpers (Aligned to V3.2 Permission Matrix)
  function isOwner() { return profile?.role === "owner"; }
  function isAdmin() { return profile?.role === "admin"; }
  function canManageCatalogAndStock() { return isOwner(); }
  function canManageUsers() { return isOwner(); }

  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 3000);
  }


  function downloadCsv(filename, headers, rows) {
    const escapeCsv = val => {
      const s = String(val ?? "");
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [headers.map(escapeCsv).join(",")];
    rows.forEach(r => lines.push(r.map(escapeCsv).join(",")));
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function fail(err) {
    console.error(err);
    toast(err?.message || (lang === "kh" ? "មានបញ្ហា សូមព្យាយាមម្ដងទៀត" : "An error occurred"));
  }

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function branchName(id = currentBranch) {
    return allBranches.find(b => b.id === id)?.name || branches.find(b => b.id === id)?.name || "Branch";
  }

  function branchInventory() {
    return inventory.filter(x => x.branch_id === currentBranch);
  }

  function qty(productId) {
    return Number(branchInventory().find(x => x.product_id === productId)?.quantity || 0);
  }

  function activeProducts() {
    return products.filter(p => p.is_active !== false);
  }

  function applyLanguage(newLang) {
    lang = newLang;
    localStorage.setItem("yukk_pos_lang", lang);
    document.documentElement.setAttribute("lang", lang);
    document.body.setAttribute("data-lang", lang);
    document.querySelectorAll("[data-i18n]").forEach(el => {
      const k = el.getAttribute("data-i18n");
      if (I18N[lang]?.[k]) el.textContent = I18N[lang][k];
    });
    document.querySelectorAll(".lang-btn, .lang-chip").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.lang === lang);
    });
    if (profile) {
      updatePageHeader();
      render();
    }
  }

  // Data Loading with Branch Security Enforcement
  async function loadCore() {
    const [bRes, ubRes, pRes, iRes, sRes] = await Promise.all([
      cloud.from("branches").select("id,name,address,phone,is_active").order("name"),
      cloud.from("user_branches").select("branch_id").eq("user_id", profile.id),
      cloud.from("products").select("id,name,sku,category,cost_price,selling_price,min_stock,is_active,image_url").order("name"),
      cloud.from("branch_inventory").select("branch_id,product_id,quantity,updated_at,products(name,sku,selling_price,cost_price,min_stock,image_url)"),
      cloud.from("sales").select("id,invoice_no,branch_id,subtotal,discount,total,payment_method,payment_status,created_by,created_at").order("created_at", { ascending: false }).limit(500)
    ]);

    for (const r of [bRes, pRes, iRes, sRes]) {
      if (r.error) throw r.error;
    }

    allBranches = bRes.data || [];
    userBranchIds = (ubRes.data || []).map(x => x.branch_id);

    // Owner sees all active branches; Admin/Staff restricted to assigned branches
    const activeB = allBranches.filter(b => b.is_active !== false);
    if (isOwner()) {
      branches = activeB;
    } else {
      branches = activeB.filter(b => userBranchIds.includes(b.id));
    }

    products = pRes.data || [];
    inventory = iRes.data || [];
    sales = sRes.data || [];

    if (!currentBranch || !branches.some(x => x.id === currentBranch)) {
      currentBranch = branches[0]?.id || null;
    }

    $("branchSelect").innerHTML = branches.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
    $("branchSelect").value = currentBranch || "";
  }

  async function loadSaleItems() {
    if (!sales.length) { saleItems = []; return; }
    const ids = sales.map(s => s.id);
    const { data, error } = await cloud
      .from("sale_items")
      .select("sale_id,product_name,quantity,unit_price,unit_cost")
      .in("sale_id", ids);
    if (error) throw error;
    saleItems = data || [];
  }

  async function loadStockMovements() {
    const { data, error } = await cloud
      .from("stock_movements")
      .select("id,branch_id,product_id,delta,note,created_by,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (!error) stockMovements = data || [];
  }

  async function loadStaffData() {
    if (!canManageUsers()) return;
    const [profRes, ubAllRes] = await Promise.all([
      cloud.from("profiles").select("id,full_name,email,role,is_active,created_at").order("created_at", { ascending: false }),
      cloud.from("user_branches").select("user_id,branch_id")
    ]);
    if (!profRes.error && Array.isArray(profRes.data) && profRes.data.length) {
      staffList = profRes.data;
    } else if (profile) {
      staffList = [profile];
    }
    if (profile && !staffList.some(u => u.id === profile.id)) {
      staffList = [profile, ...staffList];
    }
    if (!ubAllRes.error) staffBranchMap = ubAllRes.data || [];
  }

  function stat(label, value, icon, foot) {
    return `<div class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></div>`;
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
      settings: t("nav_settings")
    };
    $("pageTitle").textContent = titles[page] || "Dashboard";
  }

  function setPage(next) {
    const ownerOnlyPages = ["products", "inventory", "staff"];
    if (ownerOnlyPages.includes(next) && !isOwner()) {
      return toast(lang === "kh" ? "មុខងារនេះសម្រាប់តែ Owner ប៉ុណ្ណោះ" : "Owner access required");
    }
    page = next;
    document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.page === page));
    updatePageHeader();
    $("sidebar").classList.remove("open");
    render();
  }

  function render() {
    const root = $("pageContent");
    const map = {
      dashboard: dashboardPage,
      pos: posPage,
      products: productsPage,
      inventory: inventoryPage,
      sales: salesPage,
      reports: reportsPage,
      branches: branchesPage,
      staff: staffPage,
      settings: settingsPage
    };
    (map[page] || dashboardPage)(root);
  }

  function calcProfitForSales(validSales) {
    const saleIds = new Set(validSales.map(s => s.id));
    const revenue = validSales.reduce((a, s) => a + Number(s.total || 0), 0);
    const cogs = saleItems
      .filter(i => saleIds.has(i.sale_id))
      .reduce((a, i) => a + Number(i.unit_cost || 0) * Number(i.quantity || 0), 0);
    return { revenue, cogs, profit: revenue - cogs };
  }

  // 1. DASHBOARD
  function dashboardPage(root) {
    const inv = branchInventory();
    const branchSales = sales.filter(s => s.branch_id === currentBranch && s.payment_status !== "void");
    const daySales = branchSales.filter(s => s.created_at.slice(0, 10) === todayStr());
    const dayStats = calcProfitForSales(daySales);
    const totalStats = calcProfitForSales(branchSales);
    const lowRows = inv.filter(x => Number(x.quantity) <= Number(x.products?.min_stock || 0));
    const lowCount = lowRows.filter(x => Number(x.quantity) > 0).length;
    const outCount = lowRows.filter(x => Number(x.quantity) === 0).length;

    root.innerHTML = `
      <div class="stats-grid">
        ${stat(t("today_sales"), money(dayStats.revenue), "↗", `${daySales.length} · ${esc(branchName())}`)}
        ${stat(t("gross_profit"), money(totalStats.profit), "$", `${lang === "kh" ? "ចំណូលសរុប" : "Rev"}: ${money(totalStats.revenue)}`)}
        ${stat(t("orders_today"), daySales.length, "🧾", todayStr())}
        ${stat(t("active_products"), activeProducts().length, "📦", "Catalog")}
        ${stat(t("low_stock"), lowCount, "⚠️", `${lang === "kh" ? "អស់ស្តុក" : "Out"}: ${outCount}`)}
      </div>

      <div class="panel">
        <div class="section-row">
          <h2>${lang === "kh" ? "ក្រាហ្វលក់" : "Sales Chart"} (${esc(branchName())})</h2>
          <div class="lang-inline">
            <button type="button" class="mini ${chartPeriod === "daily" ? "active" : ""}" data-period="daily">${lang === "kh" ? "ប្រចាំថ្ងៃ" : "Daily"}</button>
            <button type="button" class="mini ${chartPeriod === "monthly" ? "active" : ""}" data-period="monthly">${lang === "kh" ? "ប្រចាំខែ" : "Monthly"}</button>
            <button type="button" class="mini ${chartPeriod === "yearly" ? "active" : ""}" data-period="yearly">${lang === "kh" ? "ប្រចាំឆ្នាំ" : "Yearly"}</button>
          </div>
        </div>
        <div id="salesChartArea">${renderSalesChart(branchSales, chartPeriod)}</div>
      </div>

      <div class="panel">
        <div class="section-row"><h2>${t("inv_alerts")}</h2><span class="muted">${esc(branchName())}</span></div>
        ${stockTable(lowRows)}
      </div>

      <div class="panel">
        <div class="section-row"><h2>${t("recent_tx")}</h2><button class="btn ghost" data-go="sales">${t("view_all")}</button></div>
        ${recentSales(branchSales.slice(0, 6))}
      </div>
    `;

    root.querySelector("[data-go]")?.addEventListener("click", () => setPage("sales"));
    root.querySelectorAll("[data-period]").forEach(btn => {
      btn.onclick = () => {
        chartPeriod = btn.dataset.period;
        root.querySelectorAll("[data-period]").forEach(b => b.classList.toggle("active", b.dataset.period === chartPeriod));
        $("salesChartArea").innerHTML = renderSalesChart(branchSales, chartPeriod);
      };
    });
  }

  function renderSalesChart(rows, period) {
    const buckets = {};
    rows.forEach(s => {
      const dt = s.created_at || "";
      const key = period === "yearly" ? dt.slice(0, 4) : period === "monthly" ? dt.slice(0, 7) : dt.slice(5, 10);
      if (key) buckets[key] = (buckets[key] || 0) + Number(s.total || 0);
    });
    const entries = Object.entries(buckets).sort((a, b) => a[0].localeCompare(b[0])).slice(-10);
    if (!entries.length) return `<div class="empty">${t("no_data")}</div>`;
    const maxVal = Math.max(...entries.map(e => e[1]), 1);
    return `<div class="chart-bars">${entries.map(([label, val]) => {
      const pct = Math.max(4, Math.round((val / maxVal) * 100));
      return `<div class="bar-col"><span class="bar-val">${money(val)}</span><div class="bar-fill" style="height:${pct}%"></div><span class="bar-label">${esc(label)}</span></div>`;
    }).join("")}</div>`;
  }

  function stockTable(rows) {
    return `<div class="table-wrap"><table class="data-table"><thead><tr><th>PRODUCT</th><th>BARCODE / SKU</th><th>STOCK</th><th>MIN</th><th>STATUS</th></tr></thead><tbody>${
      rows.map(x => `<tr><td><b>${esc(x.products?.name || "")}</b></td><td><code>${esc(x.products?.sku || "")}</code></td><td><b>${x.quantity}</b></td><td>${x.products?.min_stock ?? 0}</td><td>${Number(x.quantity) === 0 ? '<span class="pill out">Out</span>' : '<span class="pill low">Low</span>'}</td></tr>`).join("") ||
      `<tr><td colspan="5" class="empty">${t("no_data")}</td></tr>`
    }</tbody></table></div>`;
  }

  function recentSales(rows) {
    return rows.map(s => `<div class="activity"><div><b>${esc(s.invoice_no)}</b><span class="muted">${new Date(s.created_at).toLocaleString()} · ${esc(s.payment_method)}</span></div><strong>${money(s.total)}</strong></div>`).join("") || `<div class="empty">${t("no_data")}</div>`;
  }

  // 2. POS SYSTEM
  function posPage(root) {
    if (!currentBranch) {
      root.innerHTML = `<div class="notice">${lang === "kh" ? "មិនទាន់មាន Branch ត្រូវបានចាត់តាំងទេ។ សូមទាក់ទង Owner។" : "No branch assigned yet. Please contact the Owner."}</div>`;
      return;
    }

    root.innerHTML = `
      <div class="pos-layout">
        <div>
          <div class="barcode-bar">
            <input id="barcodeInput" placeholder="${lang === "kh" ? "ស្កេនបាកូដ ឬវាយ SKU រួចចុច Enter..." : "Scan barcode or enter SKU & press Enter..."}" autofocus>
            <button type="button" class="btn outline" id="openPosScanner">${t("scan_btn")}</button>
          </div>
          <div class="toolbar">
            <input id="posSearch" placeholder="${lang === "kh" ? "ស្វែងរកផលិតផលតាមឈ្មោះ ឬប្រភេទ..." : "Search product by name or category..."}">
          </div>
          <div id="posProducts" class="product-grid"></div>
        </div>

        <div class="panel cart-panel">
          <div class="section-row">
            <h2>${t("current_order")}</h2>
            <button type="button" class="mini" id="clearCart">${t("clear_cart")}</button>
          </div>
          <div id="cartLines"></div>
          <div class="discount-row">
            <span class="muted">${t("discount_label")}</span>
            <input id="cartDiscount" type="number" min="0" step="0.01" value="${discountAmount}">
          </div>
          <div id="cartTotals"></div>

          <label class="field-label">${t("payment_method")}</label>
          <select id="payMethod" style="width:100%">
            <option value="cash">Cash (សាច់ប្រាក់)</option>
            <option value="bank transfer">Bank Transfer</option>
            <option value="card">Card</option>
            <option value="khqr" disabled>KHQR / Bakong (Merchant API Pending)</option>
            <option value="aba payway" disabled>ABA PayWay (Merchant API Pending)</option>
          </select>

          <div class="cash-box" id="cashBox">
            <div class="cash-row">
              <span class="muted">${t("cash_received")}</span>
              <input id="cashReceived" type="number" min="0" step="0.01" placeholder="0.00">
            </div>
            <div id="quickCashBar" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"></div>
            <div>
            </div>
            <div class="change-row">
              <span>${t("change_due")}</span>
              <span id="changeAmount">${money(0)}</span>
            </div>
          </div>

          <button type="button" class="btn primary full" id="checkoutBtn">${t("complete_sale")}</button>
        </div>
      </div>
    `;

    const drawProducts = () => {
      const q = $("posSearch").value.toLowerCase();
      const filtered = activeProducts().filter(p => (p.name + p.sku + (p.category || "")).toLowerCase().includes(q));
      $("posProducts").innerHTML = filtered.map(p => {
        const stock = qty(p.id);
        const imgHtml = p.image_url
          ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" class="tile-thumb" />`
          : `<span class="tile-icon">📦</span>`;
        return `
          <button type="button" class="product-tile" data-add="${p.id}" ${stock <= 0 ? "disabled" : ""}>
            <div class="tile-top">
              ${imgHtml}
              <span class="pill ${stock <= 0 ? "out" : stock <= (p.min_stock || 0) ? "low" : ""}">${stock}</span>
            </div>
            <b>${esc(p.name)}</b>
            <small>${esc(p.sku)}</small>
            <strong>${money(p.selling_price)}</strong>
          </button>
        `;
      }).join("") || `<div class="empty">${t("no_data")}</div>`;
    };

    drawProducts();
    $("posSearch").oninput = drawProducts;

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
    $("posProducts").onclick = e => {
      const id = e.target.closest("[data-add]")?.dataset.add;
      if (id) addToCart(id);
    };

    $("cartDiscount").oninput = () => {
      discountAmount = Math.max(0, Number($("cartDiscount").value || 0));
      drawCart();
    };

    $("cashReceived").oninput = () => updateChangeDue();
    $("payMethod").onchange = () => {
      $("cashBox").classList.toggle("hidden", $("payMethod").value !== "cash");
    };

    $("clearCart").onclick = () => {
      cart = [];
      discountAmount = 0;
      $("cartDiscount").value = 0;
      $("cashReceived").value = "";
      drawCart();
    };

    $("checkoutBtn").onclick = () => checkout().catch(fail);
    drawCart();
  }

  function getCartGrandTotal() {
    const subtotal = cart.reduce((a, c) => {
      const p = products.find(x => x.id === c.id);
      return a + Number(p?.selling_price || 0) * c.quantity;
    }, 0);
    return { subtotal, grand: Math.max(0, subtotal - discountAmount) };
  }


  // --- V3.3 ENHANCEMENTS ---
  function quickCashPresets(grand) {
    const g = Number(grand || 0);
    const exact = Number(g.toFixed(2));
    const vals = Array.from(new Set([exact, 1, 5, 10, 20, 50].filter(v => v > 0))).sort((a, b) => a - b);
    return vals.map(v => `<button type="button" class="mini" data-qc="${v}">${v === exact ? (lang === "kh" ? "គ្រប់ចំនួន" : "Exact") : money(v)}</button>`).join("");
  }

  function bindPosQuickCash() {
    const box = $("quickCashBar");
    if (!box) return;
    const { grand } = getCartGrandTotal();
    box.innerHTML = quickCashPresets(grand);
    box.querySelectorAll("[data-qc]").forEach(btn => {
      btn.onclick = () => {
        if ($("cashReceived")) {
          $("cashReceived").value = Number(btn.dataset.qc).toFixed(2);
          updateChangeDue();
        }
      };
    });
  }

  function updateChangeDue() {
    const { grand } = getCartGrandTotal();
    const cashIn = Number($("cashReceived")?.value || 0);
    const change = Math.max(0, cashIn - grand);
    if ($("changeAmount")) $("changeAmount").textContent = money(change);
    bindPosQuickCash();
  }

  function addProductByBarcode(code) {
    const clean = code.trim().toLowerCase();
    const match = activeProducts().find(p => String(p.sku || "").toLowerCase() === clean);
    if (!match) {
      toast(lang === "kh" ? `រកមិនឃើញបាកូដ: ${code}` : `Barcode not found: ${code}`);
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
      return toast(lang === "kh" ? "ស្តុកមិនគ្រប់គ្រាន់ទេ!" : "Insufficient stock!");
    }
    if (line) line.quantity++;
    else cart.push({ id: productId, quantity: 1 });
    drawCart();
  }

  function drawCart() {
    const lines = $("cartLines");
    if (!lines) return;
    lines.innerHTML = cart.map(c => {
      const p = products.find(x => x.id === c.id);
      return `
        <div class="cart-line">
          <div><b>${esc(p.name)}</b><div class="muted">${money(p.selling_price)}</div></div>
          <div class="qty-control">
            <button type="button" data-q="${p.id}" data-d="-1">−</button>
            <span>${c.quantity}</span>
            <button type="button" data-q="${p.id}" data-d="1">+</button>
          </div>
          <b>${money(Number(p.selling_price) * c.quantity)}</b>
        </div>
      `;
    }).join("") || `<div class="empty">${t("cart_empty")}</div>`;

    const { subtotal, grand } = getCartGrandTotal();
    $("cartTotals").innerHTML = `
      <div class="total-line"><span>${t("subtotal_label")}</span><span>${money(subtotal)}</span></div>
      <div class="total-line grand"><span>${t("total_label")}</span><b>${money(grand)}</b></div>
    `;
    updateChangeDue();

    lines.querySelectorAll("[data-q]").forEach(b => b.onclick = () => {
      const c = cart.find(x => x.id === b.dataset.q);
      c.quantity += Number(b.dataset.d);
      if (c.quantity <= 0) cart = cart.filter(x => x !== c);
      if (c && c.quantity > qty(c.id)) {
        c.quantity = qty(c.id);
        toast(lang === "kh" ? "ដល់កម្រិតស្តុកអតិបរមា" : "Max stock reached");
      }
      drawCart();
    });
  }

  async function checkout() {
    if (!cart.length) return toast(t("cart_empty"));
    const method = $("payMethod").value;
    const itemsSnapshot = cart.map(c => {
      const p = products.find(x => x.id === c.id);
      return { product_id: c.id, name: p.name, quantity: c.quantity, price: Number(p.selling_price) };
    });
    const subtotal = itemsSnapshot.reduce((a, i) => a + i.price * i.quantity, 0);
    const total = Math.max(0, subtotal - discountAmount);
    const cashReceived = method === "cash" ? Number($("cashReceived")?.value || total) : total;
    const changeDue = method === "cash" ? Math.max(0, cashReceived - total) : 0;

    const rpcItems = cart.map(c => ({ product_id: c.id, quantity: c.quantity }));
    const { data, error } = await cloud.rpc("pos_checkout", {
      p_branch_id: currentBranch,
      p_payment_method: method,
      p_items: rpcItems,
      p_discount: discountAmount
    });
    if (error) throw error;

    const invoiceNo = data?.invoice_no || "INV-" + Date.now();
    cart = [];
    const savedDiscount = discountAmount;
    discountAmount = 0;

    await refresh();
    toast(`${lang === "kh" ? "បង្កើត Invoice ជោគជ័យ" : "Invoice created"}: ${invoiceNo}`);
    openReceiptModal({
      invoice_no: invoiceNo,
      date: new Date().toLocaleString(),
      branch: branchName(),
      cashier: profile.full_name,
      method,
      items: itemsSnapshot,
      subtotal,
      discount: savedDiscount,
      total,
      cashReceived,
      changeDue
    });
  }

  // 3. CAMERA BARCODE SCANNER
  function startBarcodeScanner(mode) {
    scanTargetMode = mode;
    $("scannerDialog").showModal();
    if (!window.Html5Qrcode) {
      $("qrReader").innerHTML = `<div class="empty" style="color:#fff">Scanner SDK unavailable. Use USB/Bluetooth scanner.</div>`;
      return;
    }
    html5QrScanner = new Html5Qrcode("qrReader");
    html5QrScanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 240, height: 150 } },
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
      $("qrReader").innerHTML = `<div class="empty" style="color:#fff">Camera unavailable or permission denied (HTTPS required on iPhone).</div>`;
    });
  }

  function stopBarcodeScanner() {
    if (html5QrScanner) {
      html5QrScanner.stop().then(() => html5QrScanner.clear()).catch(() => {});
      html5QrScanner = null;
    }
    if ($("scannerDialog").open) $("scannerDialog").close();
  }

  // 4. PRODUCT MANAGEMENT (Owner Only)
  function productsPage(root) {
    if (!isOwner()) {
      root.innerHTML = `<div class="notice">${t("owner_only_notice")}</div>`;
      return;
    }
    root.innerHTML = `
      <div class="toolbar">
        <input id="productSearch" placeholder="${lang === "kh" ? "ស្វែងរកផលិតផលតាមឈ្មោះ SKU ឬប្រភេទ..." : "Search product by name, SKU, or category..."}">
        <select id="productSort">
          <option value="name">${lang === "kh" ? "តម្រៀប៖ ឈ្មោះ" : "Sort: Name"}</option>
          <option value="price_desc">${lang === "kh" ? "តម្រៀប៖ តម្លៃខ្ពស់ទៅទាប" : "Sort: Price High-Low"}</option>
          <option value="profit_desc">${lang === "kh" ? "តម្រៀប៖ ប្រាក់ចំណេញខ្ពស់" : "Sort: Unit Profit"}</option>
        </select>
        <button type="button" class="btn primary" id="addProduct">${t("add_product_btn")}</button>
      </div>
      <div id="productRows"></div>
    `;

    const draw = () => {
      const q = $("productSearch").value.toLowerCase();
      const sortMode = $("productSort").value;
      const rows = products
        .filter(p => (p.name + p.sku + (p.category || "")).toLowerCase().includes(q))
        .sort((a, b) => {
          if (sortMode === "price_desc") return Number(b.selling_price) - Number(a.selling_price);
          if (sortMode === "profit_desc") {
            return (Number(b.selling_price) - Number(b.cost_price)) - (Number(a.selling_price) - Number(a.cost_price));
          }
          return String(a.name).localeCompare(String(b.name));
        });

      $("productRows").innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>IMG</th><th>PRODUCT</th><th>SKU / BARCODE</th><th>CATEGORY</th>
                <th>COST</th><th>PRICE</th><th>PROFIT/U</th><th>MIN</th><th>STATUS</th><th>ACTION</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(p => {
                const unitProfit = Number(p.selling_price || 0) - Number(p.cost_price || 0);
                const activeFlag = p.is_active !== false;
                return `
                  <tr>
                    <td>${p.image_url ? `<img src="${esc(p.image_url)}" class="thumb-sm" alt="" />` : "—"}</td>
                    <td><b>${esc(p.name)}</b></td>
                    <td><code>${esc(p.sku)}</code></td>
                    <td>${esc(p.category || "General")}</td>
                    <td>${money(p.cost_price)}</td>
                    <td><b>${money(p.selling_price)}</b></td>
                    <td style="color:${unitProfit >= 0 ? "var(--success)" : "var(--danger)"}"><b>${money(unitProfit)}</b></td>
                    <td>${p.min_stock ?? 0}</td>
                    <td><span class="pill ${activeFlag ? "" : "out"}">${activeFlag ? "Active" : "Inactive"}</span></td>
                    <td>
                      <div class="action-group">
                        <button type="button" class="mini" data-edit="${p.id}">Edit</button>
                        <button type="button" class="mini" data-toggle-active="${p.id}">${activeFlag ? "Disable" : "Enable"}</button>
                        <button type="button" class="mini" data-delete-prod="${p.id}" style="color:var(--danger)">Delete</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("") || `<tr><td colspan="10" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      `;
    };

    draw();
    $("productSearch").oninput = draw;
    $("productSort").onchange = draw;
    $("addProduct").onclick = () => openProduct();
    $("productRows").onclick = async e => {
      const editId = e.target.dataset.edit;
      if (editId) return openProduct(products.find(p => p.id === editId));

      const toggleId = e.target.dataset.toggleActive;
      if (toggleId) {
        const prod = products.find(p => p.id === toggleId);
        if (!prod) return;
        try {
          const nextActive = prod.is_active === false;
          const { error } = await cloud.from("products").update({ is_active: nextActive }).eq("id", toggleId);
          if (error) throw error;
          await refresh();
          toast(nextActive ? "Product enabled" : "Product disabled");
        } catch (err) { fail(err); }
        return;
      }

      const delId = e.target.dataset.deleteProd;
      if (delId) {
        const prod = products.find(p => p.id === delId);
        if (!prod) return;
        const confirmMsg = lang === "kh"
          ? `តើអ្នកប្រាកដថាចង់លុបផលិតផល "${prod.name}" មែនឬ?`
          : `Delete product "${prod.name}"?`;
        if (!window.confirm(confirmMsg)) return;
        try {
          const invDel = await cloud.from("branch_inventory").delete().eq("product_id", delId);
          if (invDel.error) throw invDel.error;
          const movDel = await cloud.from("stock_movements").delete().eq("product_id", delId);
          if (movDel.error) throw movDel.error;
          const { error } = await cloud.from("products").delete().eq("id", delId);
          if (error) throw error;
          cart = cart.filter(c => c.id !== delId);
          await refresh();
          toast(lang === "kh" ? "បានលុបផលិតផល" : "Product deleted");
        } catch (err) {
          const msg = String(err?.message || "");
          if (msg.toLowerCase().includes("foreign key") || msg.includes("sale_items")) {
            toast(lang === "kh"
              ? "ផលិតផលនេះមានប្រវត្តិលក់រួចហើយ មិនអាចលុបបានទេ — សូមប្រើ Disable ជំនួស"
              : "Product has sales history and cannot be deleted — use Disable instead");
          } else {
            fail(err);
          }
        }
      }
    };
  }

  function openProduct(p = null) {
    $("productForm").reset();
    $("productId").value = p?.id || "";
    $("pExistingImageUrl").value = p?.image_url || "";
    $("productModalTitle").textContent = p ? (lang === "kh" ? "កែប្រែផលិតផល" : "Edit Product") : t("add_product_btn");
    $("pName").value = p?.name || "";
    $("pSku").value = p?.sku || "";
    $("pCategory").value = p?.category || "General";
    $("pCost").value = p?.cost_price ?? 0;
    $("pPrice").value = p?.selling_price ?? 1.00;
    $("pMin").value = p?.min_stock ?? 5;
    $("pStock").value = p ? qty(p.id) : 0;
    $("pBranch").innerHTML = branches.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join("");
    $("pBranch").value = currentBranch || "";
    $("productDialog").showModal();
  }

  async function maybeUploadProductImage(file, fallbackUrl) {
    if (!file) return fallbackUrl || null;
    const bucket = cfg.storageBucket || "product-images";
    const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${profile.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await cloud.storage.from(bucket).upload(path, file, { upsert: false });
    if (error) {
      console.warn("Image upload skipped:", error.message);
      toast(lang === "kh" ? "រក្សាទុកទំនិញ (Storage រង់ចាំកំណត់)" : "Saved product (Storage bucket pending)");
      return fallbackUrl || null;
    }
    const { data } = cloud.storage.from(bucket).getPublicUrl(path);
    return data?.publicUrl || fallbackUrl || null;
  }

  async function saveProduct(e) {
    e.preventDefault();
    const imgFile = $("pImageFile").files?.[0] || null;
    const imageUrl = await maybeUploadProductImage(imgFile, $("pExistingImageUrl").value);

    const payload = {
      p_id: $("productId").value || null,
      p_name: $("pName").value.trim(),
      p_sku: $("pSku").value.trim(),
      p_category: $("pCategory").value.trim() || "General",
      p_cost: Number($("pCost").value),
      p_price: Number($("pPrice").value),
      p_min_stock: Number($("pMin").value),
      p_branch_id: $("pBranch").value,
      p_quantity: Number($("pStock").value)
    };
    const { data, error } = await cloud.rpc("admin_upsert_product", payload);
    if (error) throw error;

    const targetId = $("productId").value || data?.id || data;
    if (imageUrl && targetId) {
      await cloud.from("products").update({ image_url: imageUrl }).eq("id", targetId);
    }

    $("productDialog").close();
    await refresh();
    toast(lang === "kh" ? "រក្សាទុកទំនិញជោគជ័យ!" : "Product saved");
  }

  // 5. INVENTORY MANAGEMENT (Owner Only)
  function inventoryPage(root) {
    if (!isOwner()) {
      root.innerHTML = `<div class="notice">${t("owner_only_notice")}</div>`;
      return;
    }
    const rows = branchInventory();
    const branchMoves = stockMovements.filter(m => m.branch_id === currentBranch).slice(0, 20);

    const otherBranches = branches.filter(b => b.id !== currentBranch);
    root.innerHTML = `
      <div class="inv-compact">
      ${isOwner() && otherBranches.length ? `
      <div class="panel">
        <div class="section-row"><h2>${lang === "kh" ? "ផ្ទេរស្តុករវាងសាខា (Stock Transfer)" : "Transfer Stock Between Branches"}</h2></div>
        <form id="transferForm" class="toolbar" style="flex-wrap:wrap;gap:8px">
          <select id="trProduct" required>
            <option value="">${lang === "kh" ? "ជ្រើសរើសផលិតផល" : "Select Product"}</option>
            ${activeProducts().map(p => `<option value="${p.id}">${esc(p.name)} (${lang === "kh" ? "មាន" : "Avail"}: ${qty(p.id)})</option>`).join("")}
          </select>
          <select id="trToBranch" required>
            ${otherBranches.map(b => `<option value="${b.id}">${lang === "kh" ? "ទៅសាខា" : "To"}: ${esc(b.name)}</option>`).join("")}
          </select>
          <input id="trQty" type="number" min="1" step="1" value="1" style="width:90px" required />
          <button type="submit" class="btn primary">${lang === "kh" ? "ផ្ទេរស្តុក" : "Transfer"}</button>
        </form>
      </div>` : ""}
      <div class="panel">
        <div class="section-row"><h2>${t("nav_inventory")} — ${esc(branchName())}</h2></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>PRODUCT</th><th>BARCODE</th><th>ON HAND</th><th>MIN</th><th>STATUS</th><th>ADJUST</th></tr></thead>
            <tbody>
              ${rows.map(x => {
                const q = Number(x.quantity || 0);
                const minS = Number(x.products?.min_stock || 0);
                return `
                  <tr>
                    <td><b>${esc(x.products?.name || "")}</b></td>
                    <td><code>${esc(x.products?.sku || "")}</code></td>
                    <td><b>${q}</b></td>
                    <td>${minS}</td>
                    <td>${q === 0 ? '<span class="pill out">Out</span>' : q <= minS ? '<span class="pill low">Low</span>' : '<span class="pill">OK</span>'}</td>
                    <td>
                      <div class="action-group">
                        <button type="button" class="mini" data-adjust="${x.product_id}" data-delta="-1">−1</button>
                        <button type="button" class="mini" data-adjust="${x.product_id}" data-delta="1">+1</button>
                        <button type="button" class="mini" data-adjust="${x.product_id}" data-delta="10">+10</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("") || `<tr><td colspan="6" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div class="section-row"><h2>Stock Movement History</h2></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>DATE</th><th>PRODUCT</th><th>DELTA</th><th>NOTE</th></tr></thead>
            <tbody>
              ${branchMoves.map(m => {
                const pName = products.find(p => p.id === m.product_id)?.name || m.product_id;
                const d = Number(m.delta || 0);
                return `<tr><td>${new Date(m.created_at).toLocaleString()}</td><td><b>${esc(pName)}</b></td><td style="color:${d >= 0 ? "var(--success)" : "var(--danger)"}"><b>${d >= 0 ? "+" + d : d}</b></td><td>${esc(m.note || "")}</td></tr>`;
              }).join("") || `<tr><td colspan="4" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
      </div>
    `;


    $("transferForm")?.addEventListener("submit", async ev => {
      ev.preventDefault();
      const prodId = $("trProduct").value;
      const toBranchId = $("trToBranch").value;
      const moveQty = Math.floor(Number($("trQty").value || 0));
      if (!prodId || !toBranchId || moveQty <= 0) return;
      const avail = qty(prodId);
      if (moveQty > avail) {
        return toast(lang === "kh" ? "ស្តុកសាខាបច្ចុប្បន្នមិនគ្រប់គ្រាន់ទេ" : "Not enough stock in current branch");
      }
      try {
        const decRes = await cloud.rpc("admin_adjust_stock", {
          p_branch_id: currentBranch,
          p_product_id: prodId,
          p_delta: -moveQty,
          p_note: `Transfer out to ${branchName(toBranchId)}`
        });
        if (decRes.error) throw decRes.error;

        const incRes = await cloud.rpc("admin_adjust_stock", {
          p_branch_id: toBranchId,
          p_product_id: prodId,
          p_delta: moveQty,
          p_note: `Transfer in from ${branchName(currentBranch)}`
        });
        if (incRes.error) throw incRes.error;

        await refresh();
        toast(lang === "kh" ? "ផ្ទេរស្តុកជោគជ័យ!" : "Stock transferred!");
      } catch (err) {
        fail(err);
      }
    });

    root.querySelectorAll("[data-adjust]").forEach(b => b.onclick = async () => {
      try {
        const { error } = await cloud.rpc("admin_adjust_stock", {
          p_branch_id: currentBranch,
          p_product_id: b.dataset.adjust,
          p_delta: Number(b.dataset.delta),
          p_note: "Owner manual stock adjustment"
        });
        if (error) throw error;
        await refresh();
        toast(lang === "kh" ? "បានកែប្រែស្តុក" : "Stock updated");
      } catch (err) { fail(err); }
    });
  }

  // 6. SALES HISTORY & RECEIPT
  function salesPage(root) {
    const rows = sales.filter(s => s.branch_id === currentBranch);
    root.innerHTML = `
      <div class="toolbar">
        <input id="salesSearch" placeholder="${lang === "kh" ? "ស្វែងរកតាម Invoice Number..." : "Search by invoice number..."}">
        <input id="salesDate" type="date">
        <button type="button" class="btn outline" id="exportSalesCsv">⬇ ${t("export_csv")}</button>
      </div>
      <div id="salesRows"></div>
    `;
    const getFiltered = () => {
      const q = $("salesSearch").value.toLowerCase();
      const d = $("salesDate").value;
      return rows.filter(s =>
        s.invoice_no.toLowerCase().includes(q) &&
        (!d || s.created_at.slice(0, 10) === d)
      );
    };

    const draw = () => {
      const list = getFiltered();
      $("salesRows").innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>INVOICE</th><th>DATE</th><th>PAYMENT</th><th>STATUS</th><th>TOTAL</th><th>ACTION</th></tr></thead>
            <tbody>
              ${list.map(s => {
                const isVoid = s.payment_status === "void";
                return `
                <tr>
                  <td><b>${esc(s.invoice_no)}</b></td>
                  <td>${new Date(s.created_at).toLocaleString()}</td>
                  <td>${esc(s.payment_method)}</td>
                  <td><span class="pill ${isVoid ? "out" : s.payment_status === "pending" ? "low" : ""}">${esc(s.payment_status || "paid")}</span></td>
                  <td><b>${money(s.total)}</b></td>
                  <td>
                    <div class="action-group">
                      <button type="button" class="mini" data-print-sale="${s.id}">🖨 Print</button>
                      ${isOwner() && !isVoid ? `<button type="button" class="mini" data-void-sale="${s.id}" style="color:var(--danger)">${t("void_sale")}</button>` : ""}
                    </div>
                  </td>
                </tr>
              `;
              }).join("") || `<tr><td colspan="6" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      `;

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
            items,
            subtotal: Number(sale.subtotal || sale.total),
            discount: Number(sale.discount || 0),
            total: Number(sale.total)
          });
        };
      });

      $("salesRows").querySelectorAll("[data-void-sale]").forEach(btn => {
        btn.onclick = async () => {
          const sale = sales.find(x => x.id === btn.dataset.voidSale);
          if (!sale) return;
          const msg = lang === "kh"
            ? `បោះបង់វិក្កយបត្រ "${sale.invoice_no}" មែនឬ?`
            : `Void invoice "${sale.invoice_no}"?`;
          if (!window.confirm(msg)) return;
          try {
            const { error } = await cloud.from("sales").update({ payment_status: "void" }).eq("id", sale.id);
            if (error) throw error;
            await refresh();
            toast(lang === "kh" ? "បានបោះបង់វិក្កយបត្រ" : "Invoice voided");
          } catch (err) {
            fail(err);
          }
        };
      });
    };
    draw();
    $("salesSearch").oninput = draw;
    $("salesDate").onchange = draw;
    $("exportSalesCsv").onclick = () => {
      const list = getFiltered();
      downloadCsv(
        `yukk-pos-sales-${todayStr()}.csv`,
        ["Invoice", "Date", "Branch", "Payment Method", "Status", "Subtotal", "Discount", "Total"],
        list.map(s => [
          s.invoice_no,
          s.created_at,
          branchName(s.branch_id),
          s.payment_method,
          s.payment_status || "paid",
          Number(s.subtotal || s.total).toFixed(2),
          Number(s.discount || 0).toFixed(2),
          Number(s.total || 0).toFixed(2)
        ])
      );
    };
  }

  function openReceiptModal(r) {
    $("receiptPrintArea").innerHTML = `
      <div class="receipt-header">
        <h3>YUKK POS V3.3</h3>
        <div>${esc(r.branch)}</div>
      </div>
      <div class="receipt-meta">
        <div>Invoice: <b>${esc(r.invoice_no)}</b></div>
        <div>Date: ${esc(r.date)}</div>
        <div>Staff: ${esc(r.cashier)}</div>
        <div>Payment: ${esc(String(r.method || "").toUpperCase())}</div>
      </div>
      <table class="receipt-table">
        <thead><tr><th>Item</th><th>Qty</th><th style="text-align:right">Total</th></tr></thead>
        <tbody>
          ${r.items.map(i => `<tr><td>${esc(i.name)}</td><td>x${i.quantity}</td><td style="text-align:right">${money(i.price * i.quantity)}</td></tr>`).join("")}
        </tbody>
      </table>
      <div class="receipt-totals">
        <div><span>Subtotal:</span><span>${money(r.subtotal)}</span></div>
        ${r.discount > 0 ? `<div><span>Discount:</span><span>-${money(r.discount)}</span></div>` : ""}
        <div style="font-weight:bold;font-size:15px"><span>TOTAL:</span><span>${money(r.total)}</span></div>
        ${typeof r.cashReceived === "number" && r.method === "cash" ? `<div><span>Cash:</span><span>${money(r.cashReceived)}</span></div><div><span>Change:</span><span>${money(r.changeDue || 0)}</span></div>` : ""}
      </div>
      <div class="receipt-footer">
        អរគុណសម្រាប់ការគាំទ្រ!<br>Thank you for your business!
      </div>
    `;
    $("receiptDialog").showModal();
  }

  // 7. REPORTS
  function reportsPage(root) {
    const rows = sales.filter(s => s.branch_id === currentBranch && s.payment_status !== "void");
    const { revenue, cogs, profit } = calcProfitForSales(rows);
    const saleIds = new Set(rows.map(s => s.id));

    // Top-selling items in current branch
    const itemMap = {};
    saleItems.filter(i => saleIds.has(i.sale_id)).forEach(i => {
      const k = i.product_name || "Item";
      if (!itemMap[k]) itemMap[k] = { qty: 0, amount: 0 };
      itemMap[k].qty += Number(i.quantity || 0);
      itemMap[k].amount += Number(i.quantity || 0) * Number(i.unit_price || 0);
    });
    const topItems = Object.entries(itemMap).sort((a, b) => b[1].qty - a[1].qty).slice(0, 8);

    root.innerHTML = `
      <div class="section-row">
        <h2>${t("nav_reports")} — ${esc(branchName())}</h2>
        <div class="lang-inline">
          <button type="button" class="mini" id="exportReportCsv">⬇ ${t("export_csv")}</button>
          <button type="button" class="mini" onclick="window.print()">🖨 ${lang === "kh" ? "បោះពុម្ពរបាយការណ៍" : "Print Report"}</button>
        </div>
      </div>
      <div class="stats-grid">
        ${stat(lang === "kh" ? "របាយការណ៍ចំណូល" : "Revenue Report", money(revenue), "$", `${rows.length} invoices`)}
        ${stat(lang === "kh" ? "របាយការណ៍ចំណេញ" : "Profit Report", money(profit), "↗", `COGS: ${money(cogs)}`)}
      </div>

      <div class="panel">
        <h2>${lang === "kh" ? "ផលិតផលលក់ដាច់" : "Top Selling Products"}</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>PRODUCT</th><th>QTY SOLD</th><th>SALES AMOUNT</th></tr></thead>
            <tbody>
              ${topItems.map(([name, v]) => `<tr><td><b>${esc(name)}</b></td><td><b>${v.qty}</b></td><td><b>${money(v.amount)}</b></td></tr>`).join("") || `<tr><td colspan="3" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <h2>${lang === "kh" ? "របាយការណ៍ស្តុក" : "Branch Stock Report"}</h2>
        ${stockTable(branchInventory())}
      </div>
    `;
    $("exportReportCsv")?.addEventListener("click", () => {
      downloadCsv(
        `yukk-pos-report-${todayStr()}.csv`,
        ["Metric", "Value"],
        [
          ["Branch", branchName()],
          ["Invoices", rows.length],
          ["Revenue", revenue.toFixed(2)],
          ["COGS", cogs.toFixed(2)],
          ["Gross Profit", profit.toFixed(2)]
        ]
      );
    });
  }

  // 8. BRANCHES
  function branchesPage(root) {
    root.innerHTML = `
      ${isOwner() ? `
      <div class="section-row">
        <div>
          <h2>${t("nav_branches")}</h2>
          <p class="muted">${lang === "kh" ? "បង្កើត និងប្តូរសាខាហាង" : "Create and switch store branches"}</p>
        </div>
        <button type="button" class="btn primary" id="openAddBranch">＋ ${t("add_branch_title")}</button>
      </div>` : ""}
      <div class="branch-cards">
        ${branches.map(b => `
          <div class="branch-card">
            <span class="pill">Active</span>
            <h3>${esc(b.name)}</h3>
            <p>${esc(b.address || "Cambodia")} ${b.phone ? "· " + esc(b.phone) : ""}</p>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="btn ghost" data-open="${b.id}">${lang === "kh" ? "ប្តូរទៅសាខានេះ" : "Switch Branch"}</button>
              ${isOwner() ? `<button type="button" class="mini" data-edit-branch="${b.id}">✏️ ${lang === "kh" ? "កែ" : "Edit"}</button>` : ""}
            </div>
          </div>
        `).join("") || `<div class="empty">${lang === "kh" ? "មិនមាន Branch ត្រូវបានចាត់តាំងទេ" : "No assigned branches"}</div>`}
      </div>
    `;
    $("openAddBranch")?.addEventListener("click", () => {
      $("branchForm")?.reset();
      if ($("branchId")) $("branchId").value = "";
      $("branchFormMsg").textContent = "";
      $("branchDialog")?.showModal();
    });
    root.querySelectorAll("[data-edit-branch]").forEach(btn => {
      btn.onclick = async () => {
        const br = branches.find(x => x.id === btn.dataset.editBranch);
        if (!br) return;
        const newName = window.prompt(lang === "kh" ? "ឈ្មោះសាខា:" : "Branch name:", br.name);
        if (!newName || !newName.trim()) return;
        const newAddr = window.prompt(lang === "kh" ? "អាសយដ្ឋាន:" : "Address:", br.address || "Cambodia");
        const newPhone = window.prompt(lang === "kh" ? "លេខទូរស័ព្ទ:" : "Phone:", br.phone || "");
        try {
          const { error } = await cloud.from("branches").update({
            name: newName.trim(),
            address: (newAddr || "Cambodia").trim(),
            phone: newPhone ? newPhone.trim() : null
          }).eq("id", br.id);
          if (error) throw error;
          await refresh();
          toast(lang === "kh" ? "បានកែប្រែសាខា" : "Branch updated");
        } catch (err) {
          fail(err);
        }
      };
    });
    root.querySelectorAll("[data-open]").forEach(b => b.onclick = () => {
      currentBranch = b.dataset.open;
      $("branchSelect").value = currentBranch;
      cart = [];
      discountAmount = 0;
      setPage("dashboard");
    });
  }

  async function createBranchAccount(e) {
    e.preventDefault();
    const btn = $("saveBranchBtn");
    const msg = $("branchFormMsg");
    msg.textContent = "";
    const nameVal = $("bName").value.trim();
    const addrVal = $("bAddress").value.trim() || "Cambodia";
    const phoneVal = $("bPhone").value.trim() || null;
    if (!nameVal) {
      msg.textContent = lang === "kh" ? "សូមបញ្ចូលឈ្មោះសាខា" : "Please enter a branch name.";
      return;
    }

    btn.disabled = true;
    try {
      const { data, error } = await cloud
        .from("branches")
        .insert({ name: nameVal, address: addrVal, phone: phoneVal, is_active: true })
        .select("id")
        .single();
      if (error) throw error;

      if (data?.id && profile?.id) {
        const { error: ubErr } = await cloud
          .from("user_branches")
          .insert({ user_id: profile.id, branch_id: data.id });
        if (ubErr) {
          console.warn("user_branches link note:", ubErr.message);
        }
        currentBranch = data.id;
      }

      $("branchDialog").close();
      await refresh();
      toast(lang === "kh" ? "បង្កើតសាខាជោគជ័យ!" : "Branch created!");
    } catch (err) {
      const raw = err?.message || "Failed to create branch";
      const isRls = /row-level security|permission denied|policy/i.test(raw);
      msg.textContent = isRls
        ? (lang === "kh"
            ? "Supabase RLS រារាំងការបង្កើតសាខា៖ សូមបន្ថែម Policy INSERT សម្រាប់ owner លើតារាង branches (" + raw + ")"
            : "Blocked by Supabase RLS policy on branches: " + raw)
        : raw;
    } finally {
      btn.disabled = false;
    }
  }

  // 9. STAFF & PERMISSIONS (Owner Only)
  function openEditUserNameModal(userObj) {
    const isSelf = userObj.id === profile?.id;
    $("editTargetUserId").value = userObj.id;
    $("editNameModalTitle").textContent = isSelf
      ? (lang === "kh" ? "កែឈ្មោះរបស់ Owner" : "Edit My Name (Owner)")
      : (lang === "kh" ? "ដាក់ឈ្មោះ / កែឈ្មោះ Admin & Staff" : "Set / Edit User Name");
    $("editTargetMetaLabel").textContent = `${lang === "kh" ? "ឈ្មោះពេញ" : "Full Name"} (${esc((userObj.role || "").toUpperCase())})`;
    $("editTargetFullName").value = userObj.full_name || "";
    $("editNameMsg").textContent = "";
    if ($("editTargetRoleWrap")) {
      $("editTargetRoleWrap").classList.toggle("hidden", isSelf || userObj.role === "owner");
      if ($("editTargetRole")) $("editTargetRole").value = userObj.role === "admin" ? "admin" : "staff";
    }
    $("editNameDialog")?.showModal();
  }

  async function saveEditedUserName(e) {
    e.preventDefault();
    const targetId = $("editTargetUserId")?.value;
    const newName = $("editTargetFullName")?.value.trim();
    const msg = $("editNameMsg");
    const btn = $("saveEditNameBtn");
    if (!targetId || !newName) return;
    if (msg) msg.textContent = "";
    if (btn) btn.disabled = true;

    try {
      const targetUser = staffList.find(u => u.id === targetId) || (targetId === profile?.id ? profile : null);
      const patch = { full_name: newName };
      if (targetId !== profile?.id && targetUser?.role !== "owner" && $("editTargetRole")) {
        patch.role = $("editTargetRole").value;
      }

      const { error } = await cloud.from("profiles").update(patch).eq("id", targetId);
      if (error) throw error;

      if (targetId === profile?.id) {
        profile.full_name = newName;
        $("userName").textContent = newName;
        $("userAvatar").textContent = newName.charAt(0).toUpperCase() || "Y";
      }

      $("editNameDialog")?.close();
      await loadStaffData();
      render();
      toast(lang === "kh" ? "រក្សាទុកឈ្មោះជោគជ័យ!" : "Name updated!");
    } catch (err) {
      if (msg) msg.textContent = err?.message || "Failed to update name";
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function staffPage(root) {
    if (!isOwner()) {
      root.innerHTML = `<div class="notice">${t("owner_only_notice")}</div>`;
      return;
    }
    const list = staffList.length ? staffList : (profile ? [profile] : []);
    root.innerHTML = `
      <div class="section-row">
        <div>
          <h2>${t("nav_staff")}</h2>
          <p class="muted">${lang === "kh" ? "Owner កែឈ្មោះខ្លួនឯង បង្កើត Admin / Staff និងដាក់ឈ្មោះឱ្យ Admin / Staff" : "Owner edits own name, creates Admin/Staff accounts, and sets names for Admin/Staff"}</p>
        </div>
        <div class="action-group">
          <button type="button" class="btn outline" id="editOwnerNameBtn">✏️ ${lang === "kh" ? "កែឈ្មោះខ្ញុំ" : "Edit My Name"}</button>
          <button type="button" class="btn primary" id="openAddStaff">＋ ${t("add_staff_title")}</button>
        </div>
      </div>
      <div class="panel">
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>FULL NAME</th><th>EMAIL</th><th>ROLE</th><th>ASSIGNED BRANCHES</th><th>STATUS</th><th>ACTION</th></tr></thead>
            <tbody>
              ${list.map(u => {
                const assignedIds = staffBranchMap.filter(m => m.user_id === u.id).map(m => m.branch_id);
                const assignedText = u.role === "owner"
                  ? (lang === "kh" ? "គ្រប់ Branch" : "All Branches")
                  : (assignedIds.map(id => branchName(id)).join(", ") || "—");
                return `
                  <tr>
                    <td><b>${esc(u.full_name || "User")}</b></td>
                    <td>${esc(u.email || "—")}</td>
                    <td><span class="pill">${esc((u.role || "").toUpperCase())}</span></td>
                    <td>${esc(assignedText)}</td>
                    <td><span class="pill ${u.is_active !== false ? "" : "out"}">${u.is_active !== false ? "Active" : "Inactive"}</span></td>
                    <td>
                      <div class="action-group">
                        <button type="button" class="mini" data-edit-user="${u.id}">✏️ ${lang === "kh" ? "ដាក់ឈ្មោះ" : "Set Name"}</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("") || `<tr><td colspan="6" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
    $("editOwnerNameBtn").onclick = () => openEditUserNameModal(profile);
    $("openAddStaff").onclick = openStaffModal;
    root.querySelectorAll("[data-edit-user]").forEach(btn => {
      btn.onclick = () => {
        const u = list.find(x => x.id === btn.dataset.editUser);
        if (u) openEditUserNameModal(u);
      };
    });
  }

  function openStaffModal() {
    $("staffForm").reset();
    $("staffFormMsg").textContent = "";
    $("sRole").innerHTML = `
      <option value="staff">Staff (POS, Sales, Reports · Assigned Branch)</option>
      <option value="admin">Admin (POS, Sales, Reports · Assigned Branch)</option>
    `;
    $("sBranchCheckboxes").innerHTML = branches.map(b => `
      <label class="check-item">
        <input type="checkbox" name="staffBranches" value="${b.id}" ${b.id === currentBranch ? "checked" : ""}>
        <span>${esc(b.name)}</span>
      </label>
    `).join("");
    $("staffDialog").showModal();
  }

  async function createStaffAccount(e) {
    e.preventDefault();
    const btn = $("saveStaffBtn");
    const msg = $("staffFormMsg");
    msg.textContent = "";
    const selectedBranches = Array.from(document.querySelectorAll('input[name="staffBranches"]:checked')).map(cb => cb.value);
    if (!selectedBranches.length) {
      msg.textContent = lang === "kh" ? "សូមជ្រើសរើស Branch យ៉ាងហោចណាស់ ១" : "Select at least one branch.";
      return;
    }

    btn.disabled = true;
    try {
      const fnName = cfg.createUserEdgeFunction || "create-user";
      const { data, error } = await cloud.functions.invoke(fnName, {
        body: {
          email: $("sEmail").value.trim(),
          password: $("sPassword").value,
          full_name: $("sFullName").value.trim(),
          role: $("sRole").value,
          branch_ids: selectedBranches
        }
      });
      if (error) throw new Error(error.message || "Edge Function error");
      if (data?.error) throw new Error(data.error);

      $("staffDialog").close();
      await loadStaffData();
      render();
      toast(lang === "kh" ? "បង្កើតគណនីជោគជ័យ!" : "Account created!");
    } catch (err) {
      msg.textContent = err.message || "Failed to create account";
    } finally {
      btn.disabled = false;
    }
  }

  // 10. SETTINGS & PAYMENT STATUS
  function settingsPage(root) {
    const pCfg = cfg.payments || {};
    root.innerHTML = `
      <div class="panel">
        <h2>YUKK POS V3.3 — Cloud & Payment Status</h2>
        <p class="muted">Account: <b>${esc(profile?.full_name || "User")}</b> (${esc(profile?.role?.toUpperCase() || "")})</p>
        <p class="muted">Supabase URL: <code>${esc(cfg.supabaseUrl || "")}</code></p>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>PAYMENT METHOD</th><th>STATUS</th></tr></thead>
            <tbody>
              <tr><td>Cash</td><td><span class="pill">${pCfg.cash?.enabled !== false ? "Active" : "Planned"}</span></td></tr>
              <tr><td>Bank Transfer</td><td><span class="pill">${pCfg.bankTransfer?.enabled !== false ? "Active" : "Planned"}</span></td></tr>
              <tr><td>Card</td><td><span class="pill">${pCfg.card?.enabled !== false ? "Active" : "Planned"}</span></td></tr>
              <tr><td>KHQR / Bakong</td><td><span class="pill low">Pending Merchant API</span></td></tr>
              <tr><td>ABA PayWay</td><td><span class="pill low">Pending Merchant API</span></td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // APP LIFECYCLE
  async function refresh() {
    await loadCore();
    await loadSaleItems();
    if (isOwner()) {
      await loadStockMovements();
      await loadStaffData();
    }
    render();
  }

  async function showApp(user) {
    const { data: prof, error } = await cloud
      .from("profiles")
      .select("id,full_name,role,is_active")
      .eq("id", user.id)
      .single();
    if (error) throw error;
    if (prof.is_active === false) throw new Error("Account is disabled.");
    profile = prof;

    $("userName").textContent = prof.full_name || user.email;
    $("userRoleBadge").textContent = prof.role;
    $("userAvatar").textContent = (prof.full_name || "Y").charAt(0).toUpperCase();

    document.querySelectorAll(".owner-only").forEach(el => {
      el.classList.toggle("hidden", !isOwner());
    });

    await refresh();
    $("loginScreen").classList.add("hidden");
    $("appShell").classList.remove("hidden");
    applyLanguage(lang);

    const _dShow = $("diagStatus"); if (_dShow) {
      _dShow.textContent = !window.supabase
        ? "Status: Supabase SDK not loaded (check network/CDN)"
        : !cloud
        ? "Status: Set supabaseAnonKey in cloud-config.js"
        : "Status: Ready (" + (cfg.supabaseUrl || "") + ")";
    }

  }

  async function signIn(e) {
    e.preventDefault();
    $("loginMessage").textContent = lang === "kh" ? "កំពុងចូលប្រើ..." : "Signing in...";
    const { data, error } = await cloud.auth.signInWithPassword({
      email: $("email").value.trim(),
      password: $("password").value
    });
    if (error) {
      $("loginMessage").textContent = error.message;
      return;
    }
    try {
      await showApp(data.user);
    } catch (err) {
      $("loginMessage").textContent = err.message;
      await cloud.auth.signOut();
    }
  }

  async function logout() {
    await cloud.auth.signOut();
    profile = null;
    cart = [];
    $("appShell").classList.add("hidden");
    $("loginScreen").classList.remove("hidden");
  }

  async function boot() {
    $("todayLabel").textContent = new Date().toLocaleDateString("en", {
      weekday: "short", month: "short", day: "numeric", year: "numeric"
    });
    applyLanguage(lang);


    document.querySelectorAll(".lang-btn, .lang-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        applyLanguage(btn.dataset.lang);
        const _dLang = $("diagStatus"); if (_dLang) {
          _dLang.textContent = (btn.dataset.lang === "kh" ? "ភាសា៖ ខ្មែរ (KH)" : "Language: English (EN)") +
            (!cloud ? " · Set Anon Key in cloud-config.js" : " · Ready");
        }
      });
    });


    if (!cloud) {
      const sdkOk = Boolean(window.supabase && typeof window.supabase.createClient === "function");
      $("loginMessage").textContent = !sdkOk
        ? (lang === "kh"
            ? "មិនអាចទាញយក Supabase SDK ពី CDN បានទេ (សូមពិនិត្យអ៊ីនធឺណិត ឬ AdBlocker/Firewall)។"
            : "Failed to load Supabase SDK from CDN. Check internet connection or browser blockers.")
        : (lang === "kh"
            ? "សូមកំណត់ Supabase URL និង Anon Key ក្នុង cloud-config.js ជាមុន។"
            : "Configure Supabase URL and Anon Key in cloud-config.js first.");
      return;
    }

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

    $("productForm").addEventListener("submit", e => saveProduct(e).catch(fail));
    $("closeProduct").onclick = $("cancelProduct").onclick = () => $("productDialog").close();
    $("scanForProductBtn").onclick = () => startBarcodeScanner("product");

    $("closeScanner").onclick = $("closeScannerBtn").onclick = stopBarcodeScanner;

    $("branchForm")?.addEventListener("submit", e => createBranchAccount(e).catch(fail));
    if ($("closeBranch")) $("closeBranch").onclick = $("cancelBranch").onclick = () => $("branchDialog").close();

    $("staffForm").addEventListener("submit", e => createStaffAccount(e).catch(fail));
    $("closeStaff").onclick = $("cancelStaff").onclick = () => $("staffDialog").close();

    $("editNameForm")?.addEventListener("submit", e => saveEditedUserName(e).catch(fail));
    if ($("closeEditName")) $("closeEditName").onclick = $("cancelEditName").onclick = () => $("editNameDialog").close();

    $("closeReceipt").onclick = $("closeReceiptBtn").onclick = () => $("receiptDialog").close();
    $("printReceiptBtn").onclick = () => window.print();

    const { data: { session } } = await cloud.auth.getSession();
    if (session) {
      try {
        await showApp(session.user);
      } catch (err) {
        fail(err);
        await cloud.auth.signOut();
      }
    }
  }

  function startApp() {
    boot().catch(err => {
      console.error("Boot error:", err);
      const msg = $("loginMessage");
      if (msg) msg.textContent = err?.message || "មានបញ្ហាក្នុងការចាប់ផ្តើមកម្មវិធី";
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startApp, { once: true });
  } else {
    startApp();
  }
})();
