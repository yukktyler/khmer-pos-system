// YUKK POS V3.2 Cloud Configuration
// Replace supabaseUrl and supabaseAnonKey with your actual Supabase project credentials.
// NEVER place the Supabase service_role key in frontend code.

window.YUKK_POS_CLOUD_CONFIG = {
  appName: "YUKK POS V3.2",
  supabaseUrl: "https://YOUR-PROJECT-REF.supabase.co",
  supabaseAnonKey: "YOUR-SUPABASE-ANON-KEY",
  storageBucket: "product-images",
  createUserEdgeFunction: "create-user",
  defaultLanguage: "km",
  currencySymbol: "$",
  payments: {
    cash: { enabled: true, status: "active" },
    bankTransfer: { enabled: true, status: "active" },
    card: { enabled: true, status: "active" },
    khqrBakong: { enabled: false, status: "requires_merchant_api" },
    abaPayWay: { enabled: false, status: "requires_merchant_credentials" }
  }
};
