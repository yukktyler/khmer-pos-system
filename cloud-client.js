// YUKK POS V3.3 Supabase Client Wrapper
(() => {
  "use strict";

  const cfg = window.YUKK_POS_CLOUD_CONFIG || {};
  const hasSupabaseSdk = Boolean(window.supabase && typeof window.supabase.createClient === "function");
  const hasValidConfig =
    typeof cfg.supabaseUrl === "string" &&
    cfg.supabaseUrl.trim().startsWith("https://") &&
    !cfg.supabaseUrl.includes("YOUR-PROJECT-REF") &&
    typeof cfg.supabaseAnonKey === "string" &&
    cfg.supabaseAnonKey.trim().length > 15 &&
    !cfg.supabaseAnonKey.includes("YOUR-SUPABASE-ANON-KEY");

  let client = null;
  let initError = null;
  if (hasSupabaseSdk && hasValidConfig) {
    try {
      client = window.supabase.createClient(cfg.supabaseUrl.trim(), cfg.supabaseAnonKey.trim(), {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
    } catch (err) {
      initError = err?.message || String(err);
    }
  }

  window.YUKK_POS_CLOUD = {
    client,
    sdkLoaded: hasSupabaseSdk,
    hasValidConfig,
    initError,
    configured: Boolean(client),
    config: cfg
  };
})();
