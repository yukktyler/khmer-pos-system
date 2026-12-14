// YUKK POS V3.2 — Supabase client
(() => {
  const cfg = window.YUKK_POS_CLOUD_CONFIG || {};
  if (!window.supabase?.createClient || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    console.error("YUKK POS: Supabase config or library missing.");
    return;
  }
  // Keep the installed Home Screen app's auth session isolated from the
  // browser Website. Both may share the same origin on iOS; a sign-out or
  // account switch in one context must not clear the other context's session.
  const isStandalonePwa = window.matchMedia?.("(display-mode: standalone)")?.matches
    || window.navigator.standalone === true;
  const authOptions = {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  };
  if (isStandalonePwa) authOptions.storageKey = "yukk-pos-pwa-auth-v1";
  const client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: authOptions
  });
  window.YUKK_POS_AUTH_CONTEXT = Object.freeze({
    isStandalonePwa,
    mode: isStandalonePwa ? "pwa-isolated" : "website",
    hasDedicatedStorageKey: Boolean(authOptions.storageKey)
  });
  window.YUKK_POS_CLOUD = { client, config: cfg };
  window.KHMER_POS_CLOUD = window.YUKK_POS_CLOUD;
})();
