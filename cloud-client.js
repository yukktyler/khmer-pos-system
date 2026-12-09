// YUKK POS V3.2 — Supabase client
(() => {
  const cfg = window.YUKK_POS_CLOUD_CONFIG || {};
  if (!window.supabase?.createClient || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    console.error("YUKK POS: Supabase config or library missing.");
    return;
  }
  const client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.YUKK_POS_CLOUD = { client, config: cfg };
  window.KHMER_POS_CLOUD = window.YUKK_POS_CLOUD;
})();
