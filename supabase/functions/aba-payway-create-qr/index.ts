import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const b64 = (value: string) => btoa(unescape(encodeURIComponent(value)));
const utcStamp = () => {
  const d = new Date();
  return d.getUTCFullYear().toString() +
    String(d.getUTCMonth()+1).padStart(2,"0") +
    String(d.getUTCDate()).padStart(2,"0") +
    String(d.getUTCHours()).padStart(2,"0") +
    String(d.getUTCMinutes()).padStart(2,"0") +
    String(d.getUTCSeconds()).padStart(2,"0");
};
async function hmacBase64(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  let binary = "";
  signature.forEach(byte => binary += String.fromCharCode(byte));
  return btoa(binary);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let createdIntentId: string | null = null;
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const merchantId = Deno.env.get("PAYWAY_MERCHANT_ID")!;
    const apiKey = Deno.env.get("PAYWAY_API_KEY")!;
    const callbackToken = Deno.env.get("PAYWAY_CALLBACK_TOKEN")!;
    const paywayEnv = Deno.env.get("PAYWAY_ENV") || "sandbox";
    if (!supabaseUrl || !anonKey || !serviceKey || !merchantId || !apiKey || !callbackToken) {
      return json({ error: "Payment service is not configured. Set Supabase Edge Function secrets." }, 503);
    }
    if (paywayEnv !== "sandbox") return json({ error: "This deployment is restricted to Sandbox." }, 403);

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Authentication required" }, 401);
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return json({ error: "Invalid session" }, 401);

    const input = await req.json();
    const branchId = String(input.branch_id || "");
    const currency = String(input.currency || "USD").toUpperCase();
    const items = input.items;
    const discount = Number(input.discount || 0);
    if (!branchId || !Array.isArray(items) || !items.length || !["USD","KHR"].includes(currency)) {
      return json({ error: "Invalid payment request" }, 400);
    }

    const { data: intent, error: intentError } = await userClient.rpc("pos_create_payment_intent", {
      p_branch_id: branchId,
      p_payment_method: "aba payway",
      p_provider: "aba_payway",
      p_currency: currency,
      p_items: items,
      p_discount: discount,
    });
    if (intentError) return json({ error: intentError.message }, 400);
    createdIntentId = String(intent.payment_transaction_id);

    const tranId = String(intent?.order_reference ?? "").trim();
    if (!/^YK[A-F0-9]{18}$/.test(tranId)) {
      throw new Error(`Invalid PayWay transaction reference (length: ${tranId.length})`);
    }
    const reqTime = utcStamp();
    const amount = currency === "KHR" ? String(Math.round(Number(intent.amount))) : Number(intent.amount).toFixed(2);
    const callbackUrl = b64(supabaseUrl.replace(/\/+$/, "") + "/functions/v1/aba-payway-callback?token=" + encodeURIComponent(callbackToken));
    const returnParams = JSON.stringify({ payment_transaction_id: intent.payment_transaction_id, order_reference: tranId });
    const lifetime = 10;
    const qrTemplate = "template3_color";
    const hashInput = [
      reqTime, merchantId, tranId, amount, "", "", "", "", "", "purchase",
      "abapay_khqr", callbackUrl, "", currency, "", returnParams, "", String(lifetime), qrTemplate,
      "", "", ""
    ].join("");
    const hash = await hmacBase64(apiKey, hashInput);

    const payload = {
      req_time: reqTime,
      merchant_id: merchantId,
      tran_id: tranId,
      amount,
      currency,
      purchase_type: "purchase",
      payment_option: "abapay_khqr",
      callback_url: callbackUrl,
      return_params: returnParams,
      lifetime,
      qr_image_template: qrTemplate,
      hash,
    };
    const endpoint = "https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/generate-qr";
    const paywayResponse = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const paywayData = await paywayResponse.json().catch(() => ({}));
    if (!paywayResponse.ok || String(paywayData?.status?.code) !== "0") {
      console.error("ABA PayWay generate-qr rejected", {
        http_status: paywayResponse.status,
        status_code: paywayData?.status?.code ?? null,
        status_message: paywayData?.status?.message ?? null,
        trace_id: paywayData?.status?.trace_id ?? null,
      });
      const admin = createClient(supabaseUrl, serviceKey);
      await admin.from("payment_transactions").update({ expires_at: new Date().toISOString() })
        .eq("id", intent.payment_transaction_id).eq("status", "pending");
      await admin.rpc("payment_expire_and_release", { p_payment_transaction_id: intent.payment_transaction_id });
      createdIntentId = null;
      return json({ error: paywayData?.status?.message || "ABA PayWay could not create the QR.", details: paywayData }, 502);
    }

    const qrString = String(paywayData.qrString || "");
    const qrImage = String(paywayData.qrImage || "");
    if (!qrString && !qrImage) throw new Error("PayWay returned no QR data");

    const admin = createClient(supabaseUrl, serviceKey);
    const { error: saveError } = await admin.from("payment_transactions").update({
      qr_payload: qrString || null,
      provider_metadata: {
        sandbox: true,
        tran_id: tranId,
        trace_id: paywayData?.status?.trace_id || null,
        abapay_deeplink: paywayData?.abapay_deeplink || null,
        qr_image: qrImage || null,
      },
    }).eq("id", intent.payment_transaction_id).eq("status", "pending");
    if (saveError) throw saveError;

    return json({
      success: true,
      payment_transaction_id: intent.payment_transaction_id,
      sale_id: intent.sale_id,
      invoice_no: intent.invoice_no,
      order_reference: tranId,
      amount: intent.amount,
      currency,
      expires_at: intent.expires_at,
      qr_image: qrImage,
      qr_string: qrString,
      abapay_deeplink: paywayData?.abapay_deeplink || null,
      app_store: paywayData?.app_store || null,
      play_store: paywayData?.play_store || null,
    });
  } catch (error) {
    console.error("aba-payway-create-qr", error);
    if (createdIntentId) {
      try {
        const url = Deno.env.get("SUPABASE_URL")!;
        const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
        const admin = createClient(url, service);
        await admin.from("payment_transactions").update({ expires_at: new Date().toISOString() })
          .eq("id", createdIntentId).eq("status", "pending");
        await admin.rpc("payment_expire_and_release", { p_payment_transaction_id: createdIntentId });
      } catch (releaseError) {
        console.error("Unable to release failed ABA payment hold", releaseError);
      }
    }
    return json({ error: error instanceof Error ? error.message : "Unexpected payment error" }, 500);
  }
});
