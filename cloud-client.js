// KHMER POS V3.1 — Supabase client
(() => {
  const cfg = window.KHMER_POS_CLOUD_CONFIG || {};
  if (!window.supabase?.createClient || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    console.error("KHMER POS: Supabase config or library missing.");
    return;
  }
  const client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.KHMER_POS_CLOUD = { client };
})();