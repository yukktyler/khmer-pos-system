(() => {
  "use strict";

  const cfg = window.YUKK_POS_CLOUD_CONFIG || {};
  const hasSupabaseSdk = Boolean(window.supabase && typeof window.supabase.createClient === "function");
  const hasUrl = typeof cfg.supabaseUrl === "string" && cfg.supabaseUrl.startsWith("https://");
  const hasKey =
    typeof cfg.supabaseAnonKey === "string" &&
    cfg.supabaseAnonKey.trim().length > 20 &&
    !cfg.supabaseAnonKey.includes("YOUR-SUPABASE-ANON-KEY");

  let client = null;
  let initError = "";

  if (!hasSupabaseSdk) {
    initError = "មិនទាន់ផ្ទុក Supabase SDK ទេ (ពិនិត្យអ៊ីនធឺណិត ឬ script tag)។";
  } else if (!hasUrl || !hasKey) {
    initError = "សូមកំណត់ supabaseUrl និង supabaseAnonKey ពិតប្រាកដក្នុង cloud-config.js ជាមុន។";
  } else {
    try {
      client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey.trim(), {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
    } catch (err) {
      initError = err?.message || "បង្កើត Supabase client មិនបានទេ។";
    }
  }

  window.YUKK_POS_CLOUD = {
    client,
    configured: Boolean(client),
    initError,
    config: cfg
  };
})();
