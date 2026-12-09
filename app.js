
(() => {
  "use strict";

  const cloud = window.YUKK_POS_CLOUD?.client;
  const cfg = window.YUKK_POS_CLOUD_CONFIG || {};
  const $ = id => document.getElementById(id);
  const money = n => "$" + Number(n || 0).toFixed(2);
  const today = () => new Date().toLocaleDateString("en-CA");

  // App State
  let lang = localStorage.getItem("yukk_pos_lang") || "km";
  let profile = null;
  let branches = [];
  let userBranchIds = [];
  let products = [];
  let inventory = [];
  let sales = [];
  let saleItems = [];
  let staffList = [];
  let staffBranchMap = [];
  let currentBranch = null;
  let cart = [];
  let discountAmount = 0;
  let page = "dashboard";
  let html5QrScanner = null;
  let scanTargetMode = "pos";

  // Bilingual Dictionary (Khmer / English)
  const I18N = {
    km: {
      login_title: "ចូលប្រើប្រព័ន្ធ",
      login_sub: "ចូលប្រើដោយប្រើគណនី YUKK POS Cloud របស់អ្នក",
      email_label: "ឈ្មោះអ្នកប្រើ / Email Owner",
      password_label: "ពាក្យសម្ងាត់ / Password",
      sign_in_btn: "ចូលប្រើប្រព័ន្ធ / Sign In",
      login_note: "Owner ប្រើ Email។ Admin និង Staff ប្រើ Username។",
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
      add_product_btn: "＋ បន្ថែមទំនិញ",
      scan_btn: "📷 ស្កេនបាកូដ",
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
      login_title: "System Sign In",
      login_sub: "Sign in with your YUKK POS Cloud account",
      email_label: "Username / Owner Email",
      password_label: "Password",
      sign_in_btn: "Sign In",
      login_note: "Owner uses Email. Admin and Staff use Username.",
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
      add_product_btn: "＋ Add Product",
      scan_btn: "📷 Scan Barcode",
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

  function t(key) {
    return I18N[lang]?.[key] || I18N.en[key] || key;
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
    if (profile) {
      updatePageHeader();
      render();
    }
  }

  // Role Helpers
  function isOwner() { return profile?.role === "owner"; }
  function isAdminOrOwner() {
    return profile?.role === "owner" || profile?.role === "admin";
  }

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
    return String(v ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[c]));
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

  // Data Loading with Branch Security Enforcement
  async function loadCore() {
    const [bRes, ubRes, pRes, iRes, sRes] = await Promise.all([
      cloud.from("branches").select("id,name,address,phone,is_active").eq("is_active", true).order("name"),
      cloud.from("user_branches").select("branch_id").eq("user_id", profile.id),
      cloud.from("products").select("id,name,sku,category,cost_price,selling_price,min_stock,is_active").eq("is_active", true).order("name"),
      cloud.from("branch_inventory").select("branch_id,product_id,quantity,products(name,sku,selling_price,cost_price,min_stock)").order("updated_at", { ascending: false }),
      cloud.from("sales").select("id,invoice_no,branch_id,subtotal,discount,total,payment_method,payment_status,created_at,created_by").order("created_at", { ascending: false }).limit(400)
    ]);

    for (const r of [bRes, pRes, iRes, sRes]) {
      if (r.error) throw r.error;
    }

    const allBranches = bRes.data || [];
    userBranchIds = (ubRes.data || []).map(x => x.branch_id);

    if (isOwner() || userBranchIds.length === 0) {
      branches = allBranches;
    } else {
      branches = allBranches.filter(b => userBranchIds.includes(b.id));
    }

    products = pRes.data || [];
    inventory = iRes.data || [];
    sales = sRes.data || [];

    if (!currentBranch || !branches.some(x => x.id === currentBranch)) {
      currentBranch = branches[0]?.id || null;
    }

    $("branchSelect").innerHTML = branches.map(x =>
      `<option value="${x.id}">${esc(x.name)}</option>`
    ).join("");
    $("branchSelect").value = currentBranch || "";
  }

  async function loadSaleItems() {
    if (!sales.length) {
      saleItems = [];
      return;
    }
    const ids = sales.map(s => s.id);
    const { data, error } = await cloud.from("sale_items")
      .select("sale_id,product_name,quantity,unit_price,unit_cost")
      .in("sale_id", ids);
    if (error) throw error;
    saleItems = data || [];
  }

  async function loadStaffData() {
    if (!isAdminOrOwner()) return;

    const [profRes, ubAllRes] = await Promise.all([
      cloud.from("profiles")
        .select("id,full_name,username,role,is_active,created_at")
        .order("created_at", { ascending: false }),
      cloud.from("user_branches").select("user_id,branch_id")
    ]);

    if (profRes.error) throw profRes.error;
    if (ubAllRes.error) throw ubAllRes.error;

    staffList = profRes.data || [];
    staffBranchMap = ubAllRes.data || [];
  }

  function stat(label, value, icon, foot) {
    return `<div class="stat-card">
      <div class="stat-top"><span>${label}</span><span class="stat-icon">${icon}</span></div>
      <div class="stat-value">${value}</div>
      <div class="stat-foot">${foot}</div>
    </div>`;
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
    if (next === "staff" && !isAdminOrOwner()) {
      return toast(lang === "km" ? "សិទ្ធិ Admin/Owner ត្រូវបានទាមទារ" : "Admin/Owner access required");
    }
    page = next;
    document.querySelectorAll(".nav-link").forEach(b =>
      b.classList.toggle("active", b.dataset.page === page)
    );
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
      settings: settingsPage
    };
    (pages[page] || dashboardPage)(root);
  }

  // 1. DASHBOARD PAGE
  function dashboardPage(root) {
    const inv = branchInventory();
    const daySales = sales.filter(s =>
      s.branch_id === currentBranch &&
      s.created_at.slice(0, 10) === today() &&
      s.payment_status !== "void"
    );
    const revenue = daySales.reduce((a, s) => a + Number(s.total), 0);
    const low = inv.filter(x =>
      Number(x.quantity) > 0 &&
      Number(x.quantity) <= Number(x.products?.min_stock || 0)
    ).length;
    const out = inv.filter(x => Number(x.quantity) === 0).length;

    root.innerHTML = `
      <div class="stats-grid">
        ${stat(t("today_sales"), money(revenue), "↗", esc(branchName()))}
        ${stat(t("orders_today"), daySales.length, "▣", today())}
        ${stat(t("active_products"), activeProducts().length, "▤", "Catalog")}
        ${stat(t("accessible_branches"), branches.length, "⌂", profile.role.toUpperCase())}
        ${stat(t("low_stock"), low, "⚠", "Needs reorder")}
        ${stat(t("out_of_stock"), out, "⊘", "Zero stock")}
      </div>
      <div class="panel">
        <div class="section-row"><h2>${t("inv_alerts")}</h2><span class="muted">${esc(branchName())}</span></div>
        ${stockTable(inv.filter(x =>
          Number(x.quantity) <= Number(x.products?.min_stock || 0)
        ))}
      </div>
      <div class="panel">
        <div class="section-row"><h2>${t("recent_tx")}</h2><button class="btn ghost" data-go="sales">${t("view_all")}</button></div>
        ${recentSales(sales.filter(s => s.branch_id === currentBranch).slice(0, 6))}
      </div>
    `;
    root.querySelector("[data-go]")?.addEventListener("click", () => setPage("sales"));
  }

  function stockTable(rows) {
    return `<div class="table-wrap"><table class="data-table">
      <thead><tr><th>PRODUCT</th><th>BARCODE / SKU</th><th>STOCK</th><th>MIN</th><th>STATUS</th></tr></thead>
      <tbody>${
        rows.map(x => `<tr>
          <td><b>${esc(x.products?.name || "")}</b></td>
          <td>${esc(x.products?.sku || "")}</td>
          <td><b>${x.quantity}</b></td>
          <td>${x.products?.min_stock ?? 0}</td>
          <td>${Number(x.quantity) === 0
            ? '<span class="pill out">Out</span>'
            : '<span class="pill low">Low</span>'}</td>
        </tr>`).join("") ||
        `<tr><td colspan="5" class="empty">${t("no_data")}</td></tr>`
      }</tbody>
    </table></div>`;
  }

  function recentSales(rows) {
    return rows.map(s => `<div class="activity">
      <div><b>${esc(s.invoice_no)}</b><span class="muted">${new Date(s.created_at).toLocaleString()} · ${esc(s.payment_method)}</span></div>
      <strong>${money(s.total)}</strong>
    </div>`).join("") || `<div class="empty">${t("no_data")}</div>`;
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
          <div class="toolbar">
            <input id="posSearch" placeholder="${lang === "km" ? "ស្វែងរកឈ្មោះទំនិញ ឬប្រភេទ..." : "Filter by product name or category..."}">
          </div>
          <div id="posProducts" class="product-grid"></div>
        </div>

        <div class="panel cart-panel">
          <div class="section-row">
            <h2>${t("current_order")}</h2>
            <button class="mini" id="clearCart">${t("clear_cart")}</button>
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
      const filtered = activeProducts().filter(p =>
        (p.name + p.sku + p.category).toLowerCase().includes(q)
      );
      $("posProducts").innerHTML = filtered.map(p => {
        const stock = qty(p.id);
        return `
          <button class="product-tile" data-add="${p.id}" ${stock <= 0 ? "disabled" : ""}>
            <div class="tile-top">
              <span class="tile-icon">▤</span>
              <span class="pill ${stock <= 0 ? "out" : stock <= p.min_stock ? "low" : ""}">${stock}</span>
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

    $("clearCart").onclick = () => {
      cart = [];
      discountAmount = 0;
      $("cartDiscount").value = 0;
      drawCart();
    };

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

    lines.innerHTML = cart.map(c => {
      const p = products.find(x => x.id === c.id);
      return `
        <div class="cart-line">
          <div><b>${esc(p.name)}</b><div class="muted">${money(p.selling_price)}</div></div>
          <div class="qty-control">
            <button data-q="${p.id}" data-d="-1">−</button>
            <span>${c.quantity}</span>
            <button data-q="${p.id}" data-d="1">+</button>
          </div>
          <b>${money(Number(p.selling_price) * c.quantity)}</b>
        </div>
      `;
    }).join("") || `<div class="empty">${t("cart_empty")}</div>`;

    const subtotal = cart.reduce((a, c) =>
      a + Number(products.find(p => p.id === c.id).selling_price) * c.quantity, 0
    );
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
  }

  async function checkout() {
    if (!cart.length) return toast(t("cart_empty"));

    const method = $("payMethod").value;
    const itemsSnapshot = cart.map(c => {
      const p = products.find(x => x.id === c.id);
      return {
        product_id: c.id,
        name: p.name,
        quantity: c.quantity,
        price: Number(p.selling_price)
      };
    });

    const subtotal = itemsSnapshot.reduce((a, i) => a + i.price * i.quantity, 0);
    const total = Math.max(0, subtotal - discountAmount);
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
    toast(`${lang === "km" ? "លក់ជោគជ័យ" : "Sale completed"}: ${invoiceNo}`);

    openReceiptModal({
      invoice_no: invoiceNo,
      date: new Date().toLocaleString(),
      branch: branchName(),
      cashier: profile.full_name,
      method,
      items: itemsSnapshot,
      subtotal,
      discount: savedDiscount,
      total
    });
  }

  // 3. CAMERA BARCODE SCANNER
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
    const canEdit = isAdminOrOwner();

    root.innerHTML = `
      ${!canEdit ? `<div class="notice">${t("staff_only_notice")}</div>` : ""}
      <div class="toolbar">
        <input id="productSearch" placeholder="${lang === "km" ? "ស្វែងរកឈ្មោះទំនិញ ឬបាកូដ..." : "Search product or barcode..."}">
        ${canEdit ? `<button class="btn primary" id="addProduct">${t("add_product_btn")}</button>` : ""}
      </div>
      <div id="productRows"></div>
    `;

    const draw = () => {
      const q = $("productSearch").value.toLowerCase();
      const rows = activeProducts().filter(p =>
        (p.name + p.sku + p.category).toLowerCase().includes(q)
      );

      $("productRows").innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>PRODUCT</th><th>BARCODE / SKU</th><th>CATEGORY</th>${canEdit ? "<th>COST</th>" : ""}<th>PRICE</th><th>STOCK</th>${canEdit ? "<th>ACTION</th>" : ""}</tr></thead>
            <tbody>
              ${rows.map(p => `
                <tr>
                  <td><b>${esc(p.name)}</b></td>
                  <td><code>${esc(p.sku)}</code></td>
                  <td>${esc(p.category)}</td>
                  ${canEdit ? `<td>${money(p.cost_price)}</td>` : ""}
                  <td><b>${money(p.selling_price)}</b></td>
                  <td><span class="pill ${qty(p.id) <= 0 ? "out" : qty(p.id) <= p.min_stock ? "low" : ""}">${qty(p.id)}</span></td>
                  ${canEdit ? `<td><button class="mini" data-edit="${p.id}">Edit</button></td>` : ""}
                </tr>
              `).join("") || `<tr><td colspan="7" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      `;
    };

    draw();
    $("productSearch").oninput = draw;

    if (canEdit) {
      $("addProduct").onclick = () => openProduct();
      $("productRows").onclick = e => {
        const id = e.target.dataset.edit;
        if (id) openProduct(products.find(p => p.id === id));
      };
    }
  }

  function openProduct(p = null) {
    $("productForm").reset();
    $("productId").value = p?.id || "";
    $("productModalTitle").textContent = p
      ? (lang === "km" ? "កែប្រែទំនិញ" : "Edit Product")
      : (lang === "km" ? "បន្ថែមទំនិញថ្មី" : "Add New Product");
    $("pName").value = p?.name || "";
    $("pSku").value = p?.sku || "";
    $("pCategory").value = p?.category || "General";
    $("pCost").value = p?.cost_price ?? 0;
    $("pPrice").value = p?.selling_price ?? 1.00;
    $("pMin").value = p?.min_stock ?? 5;
    $("pStock").value = p ? qty(p.id) : 0;
    $("pBranch").innerHTML = branches.map(b =>
      `<option value="${b.id}">${esc(b.name)}</option>`
    ).join("");
    $("pBranch").value = currentBranch || "";
    $("productDialog").showModal();
  }

  async function saveProduct(e) {
    e.preventDefault();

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

    const { error } = await cloud.rpc("admin_upsert_product", payload);
    if (error) throw error;

    $("productDialog").close();
    await refresh();
    toast(lang === "km" ? "រក្សាទុកទំនិញជោគជ័យ!" : "Product saved to Cloud");
  }

  // 5. INVENTORY PAGE
  function inventoryPage(root) {
    const canEdit = isAdminOrOwner();
    const rows = branchInventory();

    root.innerHTML = `
      <div class="notice">${canEdit
        ? (lang === "km" ? "ការកែតម្រូវស្តុកត្រូវបានកត់ត្រាដោយស្វ័យប្រវត្តិទៅក្នុង stock_movements។" : "Stock adjustments are protected by RLS and logged in stock_movements.")
        : t("staff_only_notice")}</div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>PRODUCT</th><th>BARCODE</th><th>ON HAND</th><th>MIN STOCK</th>${canEdit ? "<th>QUICK ADJUST</th>" : ""}</tr></thead>
          <tbody>
            ${rows.map(x => `
              <tr>
                <td><b>${esc(x.products?.name || "")}</b></td>
                <td><code>${esc(x.products?.sku || "")}</code></td>
                <td><b>${x.quantity}</b></td>
                <td>${x.products?.min_stock ?? 0}</td>
                ${canEdit ? `<td>
                  <button class="mini" data-adjust="${x.product_id}" data-delta="-1">−1</button>
                  <button class="mini" data-adjust="${x.product_id}" data-delta="1">+1</button>
                  <button class="mini" data-adjust="${x.product_id}" data-delta="10">+10</button>
                </td>` : ""}
              </tr>
            `).join("") || `<tr><td colspan="5" class="empty">${t("no_data")}</td></tr>`}
          </tbody>
        </table>
      </div>
    `;

    if (canEdit) {
      root.querySelectorAll("[data-adjust]").forEach(b => b.onclick = async () => {
        try {
          const { error } = await cloud.rpc("admin_adjust_stock", {
            p_branch_id: currentBranch,
            p_product_id: b.dataset.adjust,
            p_delta: Number(b.dataset.delta),
            p_note: "Manual adjustment"
          });
          if (error) throw error;
          await refresh();
          toast(lang === "km" ? "បានកែប្រែចំនួនស្តុក" : "Stock updated");
        } catch (err) {
          fail(err);
        }
      });
    }
  }

  // 6. SALES HISTORY & PRINTABLE RECEIPT
  function salesPage(root) {
    const rows = sales.filter(s => s.branch_id === currentBranch);

    root.innerHTML = `
      <div class="toolbar">
        <input id="salesSearch" placeholder="${lang === "km" ? "ស្វែងរកលេខវិក្កយបត្រ..." : "Search invoice number..."}">
      </div>
      <div id="salesRows"></div>
    `;

    const draw = () => {
      const q = $("salesSearch").value.toLowerCase();
      const list = rows.filter(s => s.invoice_no.toLowerCase().includes(q));

      $("salesRows").innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>INVOICE</th><th>DATE</th><th>PAYMENT</th><th>STATUS</th><th>TOTAL</th><th>RECEIPT</th></tr></thead>
            <tbody>
              ${list.map(s => `
                <tr>
                  <td><b>${esc(s.invoice_no)}</b></td>
                  <td>${new Date(s.created_at).toLocaleString()}</td>
                  <td>${esc(s.payment_method)}</td>
                  <td><span class="pill ${s.payment_status === "pending" ? "low" : ""}">${esc(s.payment_status)}</span></td>
                  <td><b>${money(s.total)}</b></td>
                  <td><button class="mini" data-print-sale="${s.id}">🖨 Print</button></td>
                </tr>
              `).join("") || `<tr><td colspan="6" class="empty">${t("no_data")}</td></tr>`}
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
    };

    draw();
    $("salesSearch").oninput = draw;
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
      </div>
      <table class="receipt-table">
        <thead><tr><th>Item</th><th>Qty</th><th style="text-align:right">Total</th></tr></thead>
        <tbody>
          ${receipt.items.map(i =>
            `<tr><td>${esc(i.name)}</td><td>x${i.quantity}</td><td style="text-align:right">${money(i.price * i.quantity)}</td></tr>`
          ).join("")}
        </tbody>
      </table>
      <div class="receipt-totals">
        <div><span>Subtotal:</span><span>${money(receipt.subtotal)}</span></div>
        ${receipt.discount > 0 ? `<div><span>Discount:</span><span>-${money(receipt.discount)}</span></div>` : ""}
        <div style="font-weight:bold;font-size:15px"><span>TOTAL:</span><span>${money(receipt.total)}</span></div>
      </div>
      <div class="receipt-footer">
        អរគុណសម្រាប់ការគាំទ្រ!<br>Thank you for your business!
      </div>
    `;
    $("receiptDialog").showModal();
  }

  // 7. REPORTS PAGE
  function reportsPage(root) {
    const rows = sales.filter(s =>
      s.branch_id === currentBranch && s.payment_status !== "void"
    );
    const revenue = rows.reduce((a, s) => a + Number(s.total), 0);
    const branchSaleIds = new Set(rows.map(s => s.id));
    const items = saleItems.filter(i => branchSaleIds.has(i.sale_id));
    const totalCost = items.reduce((a, i) =>
      a + Number(i.unit_cost || 0) * Number(i.quantity || 0), 0
    );
    const grossProfit = revenue - totalCost;

    root.innerHTML = `
      <div class="section-row">
        <h2>${t("nav_reports")} — ${esc(branchName())}</h2>
        <button class="btn outline" onclick="window.print()">🖨 ${lang === "km" ? "បោះពុម្ពរបាយការណ៍" : "Print Report"}</button>
      </div>
      <div class="stats-grid">
        ${stat(lang === "km" ? "ចំណូលលក់សរុប" : "Total Revenue", money(revenue), "$", `${rows.length} invoices`)}
        ${isAdminOrOwner() ? stat(lang === "km" ? "ថ្លៃដើមទំនិញសរុប" : "Total COGS", money(totalCost), "▤", "Product cost") : ""}
        ${isAdminOrOwner() ? stat(lang === "km" ? "ប្រាក់ចំណេញដុល" : "Gross Profit", money(grossProfit), "↗", "Revenue − Cost") : ""}
      </div>
      <div class="panel">
        <h2>${lang === "km" ? "សង្ខេបការលក់តាមវិធីទូទាត់" : "Sales by Payment Method"}</h2>
        ${paymentBreakdownTable(rows)}
      </div>
    `;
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

    return `<div class="table-wrap"><table class="data-table">
      <thead><tr><th>PAYMENT METHOD</th><th>TRANSACTIONS</th><th>TOTAL AMOUNT</th></tr></thead>
      <tbody>${
        entries.map(([m, v]) =>
          `<tr><td><b>${esc(m.toUpperCase())}</b></td><td>${v.count}</td><td><b>${money(v.sum)}</b></td></tr>`
        ).join("") ||
        `<tr><td colspan="3" class="empty">${t("no_data")}</td></tr>`
      }</tbody>
    </table></div>`;
  }

  // 8. BRANCHES PAGE
  function branchesPage(root) {
    root.innerHTML = `
      <div class="branch-cards">
        ${branches.map(b => `
          <div class="branch-card">
            <span class="pill">Active</span>
            <h3>${esc(b.name)}</h3>
            <p>${esc(b.address || "Cambodia")} ${b.phone ? "· " + esc(b.phone) : ""}</p>
            <button class="btn ghost" data-open="${b.id}">${lang === "km" ? "បើកសាខានេះ" : "Switch to Branch"}</button>
          </div>
        `).join("") || `<div class="empty">${t("no_data")}</div>`}
      </div>
    `;

    root.querySelectorAll("[data-open]").forEach(b => b.onclick = () => {
      $("branchSelect").value = b.dataset.open;
      currentBranch = b.dataset.open;
      refresh().then(() => setPage("dashboard")).catch(fail);
    });
  }

  // 9. STAFF & ROLE MANAGEMENT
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
        <button class="btn primary" id="openAddStaff">＋ ${t("add_staff_title")}</button>
      </div>
      <div class="panel">
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>FULL NAME</th><th>USERNAME</th><th>ROLE</th><th>ASSIGNED BRANCHES</th><th>STATUS</th></tr></thead>
            <tbody>
              ${staffList.map(u => {
                const assignedIds = staffBranchMap
                  .filter(m => m.user_id === u.id)
                  .map(m => m.branch_id);

                const assignedNames = u.role === "owner"
                  ? (lang === "km" ? "គ្រប់សាខាទាំងអស់ (All Branches)" : "All Branches")
                  : (assignedIds.map(id => branchName(id)).join(", ") || "—");

                return `
                  <tr>
                    <td><b>${esc(u.full_name || "User")}</b></td>
                    <td>${esc(u.username || "—")}</td>
                    <td><span class="pill role-${esc(u.role)}">${esc(u.role.toUpperCase())}</span></td>
                    <td>${esc(assignedNames)}</td>
                    <td><span class="pill ${u.is_active ? "" : "out"}">${u.is_active ? "Active" : "Inactive"}</span></td>
                  </tr>
                `;
              }).join("") || `<tr><td colspan="5" class="empty">${t("no_data")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;

    $("openAddStaff").onclick = openStaffModal;
  }

  function openStaffModal() {
    $("staffForm").reset();
    $("staffFormMsg").textContent = "";

    // Only Owner can create Admin accounts; Admin can create Staff accounts
    $("sRole").innerHTML = isOwner()
      ? `<option value="staff">Staff (POS & Sales)</option><option value="admin">Admin (Inventory, Products & Staff)</option>`
      : `<option value="staff">Staff (POS & Sales)</option>`;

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

    const username = $("sUsername").value.trim().toLowerCase();
    const password = $("sPassword").value;
    const fullName = $("sFullName").value.trim();

    const selectedBranches = Array.from(
      document.querySelectorAll('input[name="staffBranches"]:checked')
    ).map(cb => cb.value);

    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      msg.textContent = lang === "km"
        ? "Username ត្រូវមាន 3-32 តួអក្សរ និងប្រើតែ a-z, 0-9, dot, underscore ឬ dash ប៉ុណ្ណោះ។"
        : "Username must be 3-32 characters using a-z, 0-9, dot, underscore or dash.";
      return;
    }

    if (password.length < 8) {
      msg.textContent = lang === "km"
        ? "ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច 8 តួអក្សរ។"
        : "Password must be at least 8 characters.";
      return;
    }

    if (!fullName) {
      msg.textContent = lang === "km" ? "សូមបញ្ចូលឈ្មោះពេញ។" : "Please enter full name.";
      return;
    }

    if (!selectedBranches.length) {
      msg.textContent = lang === "km"
        ? "សូមជ្រើសរើសយ៉ាងហោចណាស់ ១ សាខា!"
        : "Please select at least one branch.";
      return;
    }

    btn.disabled = true;
    btn.textContent = lang === "km" ? "កំពុងបង្កើត..." : "Creating...";

    try {
      const payload = {
        username,
        password,
        full_name: fullName,
        role: $("sRole").value,
        branch_ids: selectedBranches
      };

      const fnName = cfg.createUserEdgeFunction || "create-user";
      const { data, error } = await cloud.functions.invoke(fnName, {
        body: payload
      });

      if (error) throw new Error(error.message || "Edge Function error");
      if (data?.error) throw new Error(data.error);

      $("staffDialog").close();
      await loadStaffData();
      render();

      toast(lang === "km"
        ? "បង្កើតគណនីបុគ្គលិកជោគជ័យ!"
        : "User account created!");
    } catch (err) {
      console.error(err);
      msg.textContent = err.message || "Failed to create account";
    } finally {
      btn.disabled = false;
      btn.textContent = t("create_account_btn");
    }
  }

  // 10. SETTINGS PAGE
  function settingsPage(root) {
    root.innerHTML = `
      <div class="panel">
        <h2>YUKK POS V3.2 — Cloud Status</h2>
        <p><span class="live-dot">● Connected to Supabase Cloud</span></p>
        <p class="muted">Account: <b>${esc(profile?.full_name || "User")}</b> (${esc(profile?.role?.toUpperCase() || "")})</p>
        <p class="muted">Supabase Endpoint: <code>${esc(cfg.supabaseUrl)}</code></p>
        <div class="notice">
          Security Active: Role-Based Access Control (Owner / Admin / Staff), Branch Isolation (RLS), Protected RPCs, and Edge Function User Provisioning.
        </div>
      </div>
    `;
  }

  // App Lifecycle & Auth
  async function refresh() {
    await loadCore();
    await loadSaleItems();
    if (isAdminOrOwner()) await loadStaffData();
    render();
  }

  async function showApp(user) {
    const { data: prof, error } = await cloud
      .from("profiles")
      .select("id,full_name,role,is_active")
      .eq("id", user.id)
      .single();

    if (error) throw error;
    if (!prof.is_active) throw new Error("Account is inactive. Contact Owner.");

    profile = prof;

    $("userName").textContent = prof.full_name || user.email || prof.username || "User";
    $("userRoleBadge").textContent = prof.role;
    $("userAvatar").textContent = (prof.full_name || "Y").charAt(0).toUpperCase();

    document.querySelectorAll(".admin-only").forEach(el => {
      el.classList.toggle("hidden", !isAdminOrOwner());
    });

    await refresh();

    $("loginScreen").classList.add("hidden");
    $("appShell").classList.remove("hidden");
    applyLanguage(lang);
  }

  // Owner: Email Login
  // Admin/Staff: Username Login through username-login Edge Function
  async function signIn(e) {
    e.preventDefault();

    const identifier = $("email").value.trim();
    const password = $("password").value;

    $("loginMessage").textContent = lang === "km"
      ? "កំពុងចូលប្រើ..."
      : "Signing in...";

    try {
      let user = null;

      if (identifier.includes("@")) {
        // Owner uses the existing Supabase Email Login
        const { data, error } = await cloud.auth.signInWithPassword({
          email: identifier,
          password
        });

        if (error) throw error;
        user = data.user;
      } else {
        // Admin / Staff use Username Login Edge Function
        const { data, error } = await cloud.functions.invoke("username-login", {
          body: {
            username: identifier.toLowerCase(),
            password
          }
        });

        if (error) {
          throw new Error(error.message || "Username login failed");
        }

        if (data?.error || data?.success === false) {
          throw new Error(data?.error || "Invalid username or password");
        }

        if (!data?.session?.access_token || !data?.session?.refresh_token) {
          throw new Error("Login session was not returned by the server.");
        }

        const { data: sessionData, error: sessionError } = await cloud.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token
        });

        if (sessionError) throw sessionError;

        user = sessionData?.user || data.user;

        if (!user) {
          const { data: userData, error: userError } = await cloud.auth.getUser();
          if (userError) throw userError;
          user = userData.user;
        }
      }

      if (!user) throw new Error("Could not identify signed-in user.");

      await showApp(user);
      $("loginMessage").textContent = "";
    } catch (err) {
      console.error(err);
      $("loginMessage").textContent = err.message || (
        lang === "km" ? "មិនអាចចូលប្រើបានទេ" : "Unable to sign in"
      );

      await cloud.auth.signOut();
    }
  }

  async function logout() {
    await cloud.auth.signOut();
    profile = null;
    cart = [];
    $("appShell").classList.add("hidden");
    $("loginScreen").classList.remove("hidden");
    $("email").value = "";
    $("password").value = "";
    $("loginMessage").textContent = "";
  }

  async function boot() {
    if (!cloud) {
      $("loginMessage").textContent = "Supabase configuration is missing.";
      return;
    }

    $("todayLabel").textContent = new Date().toLocaleDateString("en", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric"
    });

    applyLanguage(lang);

    // Language switchers
    document.querySelectorAll(".lang-btn, .lang-chip").forEach(btn => {
      btn.addEventListener("click", () => applyLanguage(btn.dataset.lang));
    });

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
    $("closeProduct").onclick = $("cancelProduct").onclick = () =>
      $("productDialog").close();
    $("scanForProductBtn").onclick = () => startBarcodeScanner("product");

    // Scanner Modal
    $("closeScanner").onclick = stopBarcodeScanner;

    // Staff Modal
    $("staffForm").addEventListener("submit", e => createStaffAccount(e).catch(fail));
    $("closeStaff").onclick = $("cancelStaff").onclick = () =>
      $("staffDialog").close();

    // Receipt Modal
    $("closeReceipt").onclick = $("closeReceiptBtn").onclick = () =>
      $("receiptDialog").close();
    $("printReceiptBtn").onclick = () => window.print();

    const { data: { session } } = await cloud.auth.getSession();

    if (session) {
      try {
        await showApp(session.user);
      } catch (e) {
        fail(e);
        await cloud.auth.signOut();
      }
    }
  }

  boot().catch(fail);
})();
