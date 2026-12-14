import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const utcStamp = () => {
  const d = new Date();
  return d.getUTCFullYear().toString()+String(d.getUTCMonth()+1).padStart(2,"0")+String(d.getUTCDate()).padStart(2,"0")+
    String(d.getUTCHours()).padStart(2,"0")+String(d.getUTCMinutes()).padStart(2,"0")+String(d.getUTCSeconds()).padStart(2,"0");
};
async function hmacBase64(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name:"HMAC", hash:"SHA-512" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  let binary = ""; bytes.forEach(b => binary += String.fromCharCode(b)); return btoa(binary);
}
async function confirmWithPayWay(tranId: string, merchantId: string, apiKey: string) {
  const reqTime = utcStamp();
  const hash = await hmacBase64(apiKey, reqTime + merchantId + tranId);
  const response = await fetch("https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/check-transaction-2", {
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({req_time:reqTime,merchant_id:merchantId,tran_id:tranId,hash}),
  });
  const data = await response.json().catch(()=>({}));
  if (!response.ok || String(data?.status?.code) !== "00") throw new Error(data?.status?.message || "PayWay status check failed");
  return data?.data || {};
}
async function finalize(admin: any, payment: any, verified: any) {
  // Compare the merchant order amount/currency, not the payer settlement currency.
  // ABA KHQR may settle a USD order in KHR (or vice versa).
  const amount = Number(verified.original_amount ?? verified.total_amount ?? payment.amount);
  const currency = String(verified.original_currency || payment.currency).toUpperCase();
  if (Number(verified.payment_status_code) !== 0 && String(verified.payment_status).toUpperCase() !== "APPROVED") {
    return { status: String(verified.payment_status || "pending").toLowerCase(), paid: false };
  }
  if (!Number.isFinite(amount) || Math.abs(amount - Number(payment.amount)) > 0.01 || currency !== payment.currency) {
    throw new Error("Verified payment amount/currency does not match this POS order.");
  }
  const providerTxn = String(payment.order_reference);
  const { data, error } = await admin.rpc("payment_finalize_verified", {
    p_payment_transaction_id: payment.id,
    p_provider_transaction_id: providerTxn,
    p_verified_amount: amount,
    p_verified_currency: currency,
    p_provider_bank_name: verified.bank_name || null,
    p_provider_payment_type: verified.payment_type || null,
    p_payer_account_masked: verified.payer_account || null,
  });
  if (error) throw error;
  return { status:"paid", paid:true, sale_id:data?.sale_id };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok",{headers:cors});
  if (req.method !== "POST") return json({error:"Method not allowed"},405);
  try {
    const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const merchant=Deno.env.get("PAYWAY_MERCHANT_ID")!, key=Deno.env.get("PAYWAY_API_KEY")!;
    const auth=req.headers.get("Authorization");
    if (!auth) return json({error:"Authentication required"},401);
    const user=createClient(url,anon,{global:{headers:{Authorization:auth}}});
    const {data:session,error:authError}=await user.auth.getUser();
    if(authError||!session.user) return json({error:"Invalid session"},401);
    const {payment_transaction_id}=await req.json();
    if(!payment_transaction_id) return json({error:"Missing payment_transaction_id"},400);
    const {data:payment,error:readError}=await user.from("payment_transactions").select("*").eq("id",payment_transaction_id).single();
    if(readError||!payment||payment.provider!=="aba_payway") return json({error:"Payment not found or access denied"},404);
    if(payment.status==="paid") return json({success:true,paid:true,status:"paid",sale_id:payment.sale_id});
    const admin=createClient(url,service);
    if(payment.status!=="pending" && !["cancelled","expired"].includes(payment.status)) {
      return json({success:true,paid:false,status:payment.status});
    }
    // Recheck cancelled/expired transactions too, so an ABA payment that raced
    // with the cashier's cancel action can still be reconciled as paid.
    const verified=await confirmWithPayWay(payment.order_reference,merchant,key);
    const result=await finalize(admin,payment,verified);
    if(!result.paid && payment.status==="pending" && payment.expires_at && new Date(payment.expires_at).getTime()<=Date.now()) {
      const {error:expireError}=await admin.rpc("payment_expire_and_release",{p_payment_transaction_id:payment.id});
      if(expireError) throw expireError;
      return json({success:true,paid:false,status:"expired"});
    }
    return json({success:true,...result});
  } catch(error) {
    console.error("aba-payway-check",error);
    return json({error:error instanceof Error?error.message:"Payment status check failed"},502);
  }
});
