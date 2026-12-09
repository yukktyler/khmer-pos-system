// YUKK POS V3.2 — Supabase public client configuration
// Publishable/anon key is intended for browser use with correct RLS.
// NEVER put service_role or secret keys in this file.
window.YUKK_POS_CLOUD_CONFIG = {
  supabaseUrl: "https://amqsfdykxdycmmxbhwlk.supabase.co",
  supabaseAnonKey: "sb_publishable_5vQO2bht_YtZxOsMoTE4Lw_Pcykecx_",
  createUserEdgeFunction: "create-user",
  usernameLoginEdgeFunction: "username-login"
};
// Backward compatibility alias
window.KHMER_POS_CLOUD_CONFIG = window.YUKK_POS_CLOUD_CONFIG;
