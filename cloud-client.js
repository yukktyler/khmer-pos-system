/**
 * YUKK POS V3.3 — Supabase browser client.
 * The browser may contain only the Supabase publishable/anon key.
 * Never place service_role keys or other secrets in frontend files.
 */
(() => {
  "use strict";

  const config = window.YUKK_POS_CLOUD_CONFIG || window.KHMER_POS_CLOUD_CONFIG || {};
  const supabaseLibrary = window.supabase;

  if (!supabaseLibrary?.createClient) {
    console.error("YUKK POS: Supabase JS library did not load.");
    window.YUKK_POS_CLOUD_ERROR = "Supabase JS library did not load.";
    return;
  }

  if (!config.supabaseUrl || !config.supabaseAnonKey) {
    console.error("YUKK POS: Supabase URL or publishable key is missing.");
    window.YUKK_POS_CLOUD_ERROR = "Supabase configuration is incomplete.";
    return;
  }

  try {
    const client = supabaseLibrary.createClient(
      config.supabaseUrl,
      config.supabaseAnonKey,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        },
        global: {
          headers: { "X-Client-Info": "yukk-pos-web-v3.3" }
        }
      }
    );

    window.YUKK_POS_CLOUD = { client, config };
    window.KHMER_POS_CLOUD = window.YUKK_POS_CLOUD;
    window.YUKK_POS_CLOUD_ERROR = null;
  } catch (error) {
    console.error("YUKK POS: Supabase client initialization failed.", error);
    window.YUKK_POS_CLOUD_ERROR = error?.message || "Cloud initialization failed.";
  }
})();
