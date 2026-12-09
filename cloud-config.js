window.YUKK_POS_CLOUD_CONFIG = {
  appName: "YUKK POS V3.2",
  supabaseUrl: "https://amqsfdykxdycmmxbhwlk.supabase.co",
  supabaseAnonKey: "sb_publishable_5vQO2bht_YtZxOsMoTE4Lw_Pcykecx_",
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
