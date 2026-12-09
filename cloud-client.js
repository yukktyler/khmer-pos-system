// YUKK POS V3.2 Supabase Client Wrapper
(() => {
  "use strict";

  const cfg = window.YUKK_POS_CLOUD_CONFIG || {};
  const hasSupabaseSdk = Boolean(window.supabase && typeof window.supabase.createClient === "function");
  const hasValidConfig =
    typeof cfg.supabaseUrl === "string" &&
    cfg.supabaseUrl.startsWith("https://") &&
    !cfg.supabaseUrl.includes("YOUR-PROJECT-REF") &&
    typeof cfg.supabaseAnonKey === "string" &&
    cfg.supabaseAnonKey.length > 20 &&
    !cfg.supabaseAnonKey.includes("YOUR-SUPABASE-ANON-KEY");

  const client = hasSupabaseSdk && hasValidConfig
    ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      })
    : null;

  window.YUKK_POS_CLOUD = {
    client,
    configured: Boolean(client),
    config: cfg
  };
})();
