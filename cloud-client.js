// KHMER POS V3.1 — Cloud client foundation
// Load Supabase JS v2 before this file, then load cloud-config.js.
(function () {
  const cfg = window.KHMER_POS_CLOUD_CONFIG || {};
  if (!window.supabase || !cfg.supabaseUrl || !cfg.supabaseAnonKey ||
      cfg.supabaseUrl.includes("YOUR_") || cfg.supabaseAnonKey.includes("YOUR_")) {
    console.warn("KHMER POS cloud is not configured yet.");
    return;
  }
  window.khmerPosSupabase = window.supabase.createClient(
    cfg.supabaseUrl, cfg.supabaseAnonKey
  );
  window.KHMER_POS_CLOUD = {
    client: window.khmerPosSupabase,
    async signIn(email, password) {
      return this.client.auth.signInWithPassword({ email, password });
    },
    async signOut() { return this.client.auth.signOut(); },
    async getSession() { return this.client.auth.getSession(); },
    async getProfile() {
      const { data: { user }, error: authError } = await this.client.auth.getUser();
      if (authError) throw authError;
      if (!user) return null;
      const { data, error } = await this.client.from("profiles")
        .select("id,full_name,role,is_active").eq("id", user.id).single();
      if (error) throw error;
      return data;
    },
    async getBranches() {
      const { data, error } = await this.client.from("branches")
        .select("id,name,address,phone,is_active").eq("is_active", true);
      if (error) throw error;
      return data;
    },
    async getProducts() {
      const { data, error } = await this.client.from("products")
        .select("id,name,sku,category,cost_price,selling_price,min_stock,is_active")
        .eq("is_active", true).order("name");
      if (error) throw error;
      return data;
    },
    async getInventory(branchId) {
      const { data, error } = await this.client.from("branch_inventory")
        .select("branch_id,product_id,quantity,products(name,sku,selling_price)")
        .eq("branch_id", branchId);
      if (error) throw error;
      return data;
    },
    async checkout(branchId, paymentMethod, items, discount = 0) {
      const { data, error } = await this.client.rpc("pos_checkout", {
        p_branch_id: branchId,
        p_payment_method: paymentMethod,
        p_items: items,
        p_discount: discount
      });
      if (error) throw error;
      return data;
    }
  };
})();
