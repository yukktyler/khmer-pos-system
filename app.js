(() => {
"use strict";
const cloud = window.KHMER_POS_CLOUD?.client;
const $ = id => document.getElementById(id);
const money = n => "$" + Number(n || 0).toFixed(2);
const today = () => new Date().toLocaleDateString("en-CA");
let profile = null, branches = [], products = [], inventory = [], sales = [], saleItems = [];
let currentBranch = null, cart = [], page = "dashboard";

function toast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2800);
}
function fail(error) {
  console.error(error); toast(error?.message || "មានបញ្ហា សូមព្យាយាមម្ដងទៀត");
}
function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function branchName() { return branches.find(b => b.id === currentBranch)?.name || "Branch"; }
function branchInventory() { return inventory.filter(x => x.branch_id === currentBranch); }
function qty(productId) { return Number(branchInventory().find(x => x.product_id === productId)?.quantity || 0); }
function activeProducts() { return products.filter(p => p.is_active); }

async function loadCore() {
  const [b, p, i, s] = await Promise.all([
    cloud.from("branches").select("id,name,address,phone,is_active").eq("is_active", true).order("name"),
    cloud.from("products").select("id,name,sku,category,cost_price,selling_price,min_stock,is_active").eq("is_active", true).order("name"),
    cloud.from("branch_inventory").select("branch_id,product_id,quantity,products(name,sku,selling_price,cost_price,min_stock)").order("updated_at", {ascending:false}),
    cloud.from("sales").select("id,invoice_no,branch_id,subtotal,discount,total,payment_method,payment_status,created_at").order("created_at", {ascending:false}).limit(300)
  ]);
  for (const r of [b,p,i,s]) if (r.error) throw r.error;
  branches=b.data||[]; products=p.data||[]; inventory=i.data||[]; sales=s.data||[];
  const allowed = branches;
  if (!currentBranch || !allowed.some(x=>x.id===currentBranch)) currentBranch=allowed[0]?.id || null;
  $("branchSelect").innerHTML = branches.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join("");
  $("branchSelect").value=currentBranch || "";
}
async function loadSaleItems() {
  if (!sales.length) { saleItems=[]; return; }
  const ids=sales.map(s=>s.id);
  const {data,error}=await cloud.from("sale_items").select("sale_id,product_name,quantity,unit_price,unit_cost").in("sale_id",ids);
  if(error) throw error; saleItems=data||[];
}
function stat(label,value,icon,foot) {
  return `<div class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></div>`;
}
function setPage(next) {
  page=next;
  document.querySelectorAll(".nav-link").forEach(b=>b.classList.toggle("active",b.dataset.page===page));
  $("pageTitle").textContent=({dashboard:"Dashboard",pos:"POS / Sales",products:"Products",inventory:"Inventory",branches:"Branches",sales:"Sales History",reports:"Reports",settings:"Settings"})[page]||"Dashboard";
  $("sidebar").classList.remove("open"); render();
}
function render() {
  const root=$("pageContent");
  const pages={dashboard:dashboardPage,pos:posPage,products:productsPage,inventory:inventoryPage,branches:branchesPage,sales:salesPage,reports:reportsPage,settings:settingsPage};
  (pages[page]||dashboardPage)(root);
}
function dashboardPage(root) {
  const inv=branchInventory(), day=sales.filter(s=>s.branch_id===currentBranch && s.created_at.slice(0,10)===today() && s.payment_status!=="void");
  const revenue=day.reduce((a,s)=>a+Number(s.total),0);
  const low=inv.filter(x=>Number(x.quantity)>0 && Number(x.quantity)<=Number(x.products?.min_stock||0)).length;
  const out=inv.filter(x=>Number(x.quantity)===0).length;
  root.innerHTML=`<div class="stats-grid">
    ${stat("Today’s Sales",money(revenue),"↗","Paid and pending transactions")}
    ${stat("Orders",day.length,"▣","Invoices today")}
    ${stat("Products",activeProducts().length,"▤","Active products")}
    ${stat("Branches",branches.length,"⌂","Accessible branches")}
    ${stat("Low Stock",low,"⚠","Needs reorder")}
    ${stat("Out of Stock",out,"⊘","Unavailable")}
  </div><div class="panel"><div class="section-row"><h2>Inventory alerts</h2><span class="muted">${esc(branchName())}</span></div>${stockTable(inv.filter(x=>Number(x.quantity)<=Number(x.products?.min_stock||0)))}</div>
  <div class="panel"><div class="section-row"><h2>Recent transactions</h2><button class="btn ghost" data-go="sales">View all</button></div>${recentSales(sales.filter(s=>s.branch_id===currentBranch).slice(0,6))}</div>`;
  root.querySelector("[data-go]")?.addEventListener("click",()=>setPage("sales"));
}
function stockTable(rows) {
  return `<div class="table-wrap"><table class="data-table"><thead><tr><th>PRODUCT</th><th>SKU</th><th>STOCK</th><th>MINIMUM</th><th>STATUS</th></tr></thead><tbody>${rows.map(x=>`<tr><td><b>${esc(x.products?.name||"")}</b></td><td>${esc(x.products?.sku||"")}</td><td>${x.quantity}</td><td>${x.products?.min_stock??0}</td><td>${Number(x.quantity)===0?'<span class="pill out">Out</span>':'<span class="pill low">Low</span>'}</td></tr>`).join("")||'<tr><td colspan="5" class="empty">No alerts</td></tr>'}</tbody></table></div>`;
}
function recentSales(rows) {
  return rows.map(s=>`<div class="activity"><div><b>${esc(s.invoice_no)}</b><span class="muted">${new Date(s.created_at).toLocaleString()}</span></div><strong>${money(s.total)}</strong></div>`).join("")||'<div class="empty">No transactions yet</div>';
}
function productsPage(root) {
  root.innerHTML=`<div class="toolbar"><input id="productSearch" placeholder="Search product / SKU"><button class="btn primary" id="addProduct">＋ Add product</button></div><div id="productRows"></div>`;
  const draw=()=>{const q=$("productSearch").value.toLowerCase();const rows=activeProducts().filter(p=>(p.name+p.sku+p.category).toLowerCase().includes(q));
    $("productRows").innerHTML=`<div class="table-wrap"><table class="data-table"><thead><tr><th>PRODUCT</th><th>SKU</th><th>CATEGORY</th><th>COST</th><th>PRICE</th><th>STOCK</th><th></th></tr></thead><tbody>${rows.map(p=>`<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.sku)}</td><td>${esc(p.category)}</td><td>${money(p.cost_price)}</td><td>${money(p.selling_price)}</td><td>${qty(p.id)}</td><td><button class="mini" data-edit="${p.id}">Edit</button></td></tr>`).join("")||'<tr><td colspan="7" class="empty">No products found</td></tr>'}</tbody></table></div>`;
  };
  draw(); $("productSearch").oninput=draw; $("addProduct").onclick=()=>openProduct();
  $("productRows").onclick=e=>{const id=e.target.dataset.edit;if(id)openProduct(products.find(p=>p.id===id));};
}
function openProduct(p=null) {
  $("productForm").reset(); $("productId").value=p?.id||"";
  $("productModalTitle").textContent=p?"Edit product":"Add product";
  $("pName").value=p?.name||""; $("pSku").value=p?.sku||""; $("pCategory").value=p?.category||"General";
  $("pCost").value=p?.cost_price??0; $("pPrice").value=p?.selling_price??1; $("pMin").value=p?.min_stock??5;
  $("pStock").value=p?qty(p.id):0;
  $("pBranch").innerHTML=branches.map(b=>`<option value="${b.id}">${esc(b.name)}</option>`).join("");
  $("pBranch").value=currentBranch||""; $("productDialog").showModal();
}
async function saveProduct(e) {
  e.preventDefault();
  const payload={p_id:$("productId").value||null,p_name:$("pName").value.trim(),p_sku:$("pSku").value.trim(),p_category:$("pCategory").value.trim()||"General",p_cost:Number($("pCost").value),p_price:Number($("pPrice").value),p_min_stock:Number($("pMin").value),p_branch_id:$("pBranch").value,p_quantity:Number($("pStock").value)};
  const {error}=await cloud.rpc("admin_upsert_product",payload); if(error) throw error;
  $("productDialog").close(); await refresh(); toast("Product saved to Cloud");
}
function inventoryPage(root) {
  const rows=branchInventory();
  root.innerHTML=`<div class="notice">Stock adjustments are saved through a protected Supabase RPC and recorded in stock_movements.</div><div class="table-wrap"><table class="data-table"><thead><tr><th>PRODUCT</th><th>ON HAND</th><th>MIN</th><th>ADJUST</th></tr></thead><tbody>${rows.map(x=>`<tr><td><b>${esc(x.products?.name||"")}</b><div class="muted">${esc(x.products?.sku||"")}</div></td><td>${x.quantity}</td><td>${x.products?.min_stock??0}</td><td><button class="mini" data-adjust="${x.product_id}" data-delta="-1">−1</button> <button class="mini" data-adjust="${x.product_id}" data-delta="1">+1</button></td></tr>`).join("")||'<tr><td colspan="4" class="empty">No inventory records for this branch</td></tr>'}</tbody></table></div>`;
  root.querySelectorAll("[data-adjust]").forEach(b=>b.onclick=async()=>{try{const {error}=await cloud.rpc("admin_adjust_stock",{p_branch_id:currentBranch,p_product_id:b.dataset.adjust,p_delta:Number(b.dataset.delta),p_note:"Manual adjustment"});if(error)throw error;await refresh();toast("Stock updated");}catch(e){fail(e);}});
}
function posPage(root) {
  root.innerHTML=`<div class="pos-layout"><div><div class="toolbar"><input id="posSearch" placeholder="Search product or SKU"></div><div id="posProducts" class="product-grid"></div></div><div class="panel"><div class="section-row"><h2>Current order</h2><button class="mini" id="clearCart">Clear</button></div><div id="cartLines"></div><div id="cartTotals"></div><label class="field-label">Payment method</label><select id="payMethod"><option value="cash">Cash</option><option value="bank transfer">Bank transfer</option><option value="card">Card</option><option value="khqr">KHQR / Bakong (pending)</option><option value="aba payway">ABA PayWay (pending)</option></select><button class="btn primary full" id="checkoutBtn">Complete sale</button><p class="muted small">KHQR / ABA PayWay are recorded as pending only. No payment gateway verification is connected.</p></div></div>`;
  const draw=()=>{const q=$("posSearch").value.toLowerCase();$("posProducts").innerHTML=activeProducts().filter(p=>(p.name+p.sku).toLowerCase().includes(q)).map(p=>`<button class="product-tile" data-add="${p.id}" ${qty(p.id)<=0?"disabled":""}><span class="tile-icon">▤</span><b>${esc(p.name)}</b><small>${esc(p.sku)} · Stock ${qty(p.id)}</small><strong>${money(p.selling_price)}</strong></button>`).join("")||'<div class="empty">No products available</div>';};
  draw(); $("posSearch").oninput=draw; $("posProducts").onclick=e=>{const id=e.target.closest("[data-add]")?.dataset.add;if(id){const p=products.find(x=>x.id===id),line=cart.find(x=>x.id===id);if((line?.quantity||0)+1>qty(id))return toast("Not enough stock");if(line)line.quantity++;else cart.push({id,quantity:1});drawCart();}};
  $("clearCart").onclick=()=>{cart=[];drawCart();}; $("checkoutBtn").onclick=checkout; drawCart();
}
function drawCart() {
  const lines=$("cartLines"); if(!lines)return;
  lines.innerHTML=cart.map(c=>{const p=products.find(x=>x.id===c.id);return `<div class="cart-line"><div><b>${esc(p.name)}</b><div class="muted">${money(p.selling_price)} each</div></div><div class="qty-control"><button data-q="${p.id}" data-d="-1">−</button>${c.quantity}<button data-q="${p.id}" data-d="1">+</button></div><b>${money(Number(p.selling_price)*c.quantity)}</b></div>`;}).join("")||'<div class="empty">Cart is empty</div>';
  const total=cart.reduce((a,c)=>a+Number(products.find(p=>p.id===c.id).selling_price)*c.quantity,0);
  $("cartTotals").innerHTML=`<div class="total-line grand"><span>Total</span><b>${money(total)}</b></div>`;
  lines.querySelectorAll("[data-q]").forEach(b=>b.onclick=()=>{const c=cart.find(x=>x.id===b.dataset.q);c.quantity+=Number(b.dataset.d);if(c.quantity<=0)cart=cart.filter(x=>x!==c);if(c&&c.quantity>qty(c.id))c.quantity=qty(c.id);drawCart();});
}
async function checkout() {
  if(!cart.length)return toast("Cart is empty");
  const method=$("payMethod").value;
  const items=cart.map(c=>({product_id:c.id,quantity:c.quantity}));
  const {data,error}=await cloud.rpc("pos_checkout",{p_branch_id:currentBranch,p_payment_method:method,p_items:items,p_discount:0});
  if(error)throw error;
  cart=[]; await refresh(); toast(`Sale saved: ${data.invoice_no}`); render();
}
function salesPage(root) {
  const rows=sales.filter(s=>s.branch_id===currentBranch);
  root.innerHTML=`<div class="toolbar"><input id="salesSearch" placeholder="Search invoice number"></div><div id="salesRows"></div>`;
  const draw=()=>{const q=$("salesSearch").value.toLowerCase(),list=rows.filter(s=>s.invoice_no.toLowerCase().includes(q));
    $("salesRows").innerHTML=`<div class="table-wrap"><table class="data-table"><thead><tr><th>INVOICE</th><th>DATE</th><th>PAYMENT</th><th>STATUS</th><th>TOTAL</th></tr></thead><tbody>${list.map(s=>`<tr><td><b>${esc(s.invoice_no)}</b></td><td>${new Date(s.created_at).toLocaleString()}</td><td>${esc(s.payment_method)}</td><td><span class="pill ${s.payment_status==="pending"?"low":""}">${esc(s.payment_status)}</span></td><td><b>${money(s.total)}</b></td></tr>`).join("")||'<tr><td colspan="5" class="empty">No sales found</td></tr>'}</tbody></table></div>`;
  }; draw(); $("salesSearch").oninput=draw;
}
function branchesPage(root) {
  root.innerHTML=`<div class="branch-cards">${branches.map(b=>`<div class="branch-card"><span class="pill">Active</span><h3>${esc(b.name)}</h3><p>${esc(b.address||"")}</p><button class="btn ghost" data-open="${b.id}">Open branch</button></div>`).join("")||'<div class="empty">No accessible branches</div>'}</div>`;
  root.querySelectorAll("[data-open]").forEach(b=>b.onclick=()=>{$("branchSelect").value=b.dataset.open;currentBranch=b.dataset.open;refresh().then(()=>setPage("dashboard")).catch(fail);});
}
function reportsPage(root) {
  const rows=sales.filter(s=>s.branch_id===currentBranch),revenue=rows.reduce((a,s)=>a+Number(s.total),0);
  const paid=rows.filter(s=>s.payment_status==="paid").reduce((a,s)=>a+Number(s.total),0);
  root.innerHTML=`<div class="stats-grid">${stat("Total sales",money(revenue),"$","All statuses")}${stat("Paid",money(paid),"✓","Confirmed paid sales")}${stat("Transactions",rows.length,"▣","Selected branch")}</div><div class="panel"><h2>Sales summary</h2><p class="muted">Profit reporting can be expanded with cost and expense modules after the base cloud workflow is verified.</p></div>`;
}
function settingsPage(root) {
  root.innerHTML=`<div class="panel"><h2>Cloud connection</h2><p><span class="live-dot">● Connected session</span></p><p class="muted">Signed in as ${esc(profile?.full_name||"User")} · ${esc(profile?.role||"")}</p><p class="muted">Supabase project: ${esc(window.KHMER_POS_CLOUD_CONFIG.supabaseUrl)}</p><div class="notice">Publishable key is used in the browser. Never use a service_role or secret key here. Payment gateways are not connected.</div></div>`;
}
async function refresh() { await loadCore(); await loadSaleItems(); render(); }
async function showApp(user) {
  const {data:prof,error}=await cloud.from("profiles").select("id,full_name,role,is_active").eq("id",user.id).single();
  if(error)throw error; if(!prof.is_active)throw new Error("Account is inactive. Contact owner.");
  profile=prof;
  $("userName").textContent=prof.full_name; $("userRole").textContent=prof.role;
  await refresh(); $("loginScreen").classList.add("hidden"); $("appShell").classList.remove("hidden");
}
async function signIn(e) {
  e.preventDefault(); $("loginMessage").textContent="កំពុងចូលប្រើ...";
  const {data,error}=await cloud.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});
  if(error){$("loginMessage").textContent=error.message;return;}
  try{await showApp(data.user);}catch(err){$("loginMessage").textContent=err.message;await cloud.auth.signOut();}
}
async function logout() { await cloud.auth.signOut(); profile=null; $("appShell").classList.add("hidden"); $("loginScreen").classList.remove("hidden"); }
async function boot() {
  if(!cloud){$("loginMessage").textContent="Supabase configuration is missing.";return;}
  $("todayLabel").textContent=new Date().toLocaleDateString("en",{weekday:"short",month:"short",day:"numeric",year:"numeric"});
  $("loginForm").addEventListener("submit",e=>signIn(e).catch(fail));
  $("logoutBtn").onclick=()=>logout().catch(fail);
  $("mainNav").onclick=e=>{const b=e.target.closest("[data-page]");if(b)setPage(b.dataset.page);};
  $("branchSelect").onchange=()=>{currentBranch=$("branchSelect").value;render();};
  $("menuBtn").onclick=()=>$("sidebar").classList.toggle("open");
  $("productForm").addEventListener("submit",e=>saveProduct(e).catch(fail));
  $("closeProduct").onclick=$("cancelProduct").onclick=()=>$("productDialog").close();
  const {data:{session}}=await cloud.auth.getSession();
  if(session) { try{await showApp(session.user);}catch(e){fail(e);await cloud.auth.signOut();} }
}
boot().catch(fail);
})();