import { createClient } from "npm:@supabase/supabase-js@2";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const utcStamp=()=>{const d=new Date();return d.getUTCFullYear().toString()+String(d.getUTCMonth()+1).padStart(2,"0")+String(d.getUTCDate()).padStart(2,"0")+String(d.getUTCHours()).padStart(2,"0")+String(d.getUTCMinutes()).padStart(2,"0")+String(d.getUTCSeconds()).padStart(2,"0");};
async function hash(secret:string,value:string){const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-512"},false,["sign"]);const b=new Uint8Array(await crypto.subtle.sign("HMAC",k,new TextEncoder().encode(value)));let s="";b.forEach(x=>s+=String.fromCharCode(x));return btoa(s);}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return new Response("Method not allowed",{status:405,headers:cors});
 try{
  const url=Deno.env.get("SUPABASE_URL")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,merchant=Deno.env.get("PAYWAY_MERCHANT_ID")!,key=Deno.env.get("PAYWAY_API_KEY")!;
  const callbackToken=Deno.env.get("PAYWAY_CALLBACK_TOKEN")!;
  if(!callbackToken || new URL(req.url).searchParams.get("token")!==callbackToken) return new Response("Unauthorized",{status:401,headers:cors});
  const body=await req.json();
  let callbackParams:any={};
  try { callbackParams=typeof body.return_params==="string"?JSON.parse(body.return_params):(body.return_params||{}); } catch { callbackParams={}; }
  const tranId=String(callbackParams.order_reference||body.tran_id||"");
  if(!tranId||String(body.status)!=="0")return new Response("Ignored",{status:200,headers:cors});
  const admin=createClient(url,service);
  let lookup=admin.from("payment_transactions").select("*").eq("provider","aba_payway");
  const {data:payment,error}=callbackParams.payment_transaction_id
    ? await lookup.eq("id",String(callbackParams.payment_transaction_id)).maybeSingle()
    : await lookup.eq("order_reference",tranId).maybeSingle();
  if(error||!payment)return new Response("Unknown transaction",{status:404,headers:cors});
  if(String(payment.order_reference)!==tranId) return new Response("Transaction reference mismatch",{status:400,headers:cors});
  if(payment.status==="paid")return new Response("Already paid",{status:200,headers:cors});
  const reqTime=utcStamp();const requestHash=await hash(key,reqTime+merchant+tranId);
  const check=await fetch("https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/check-transaction-2",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({req_time:reqTime,merchant_id:merchant,tran_id:tranId,hash:requestHash})});
  const result=await check.json().catch(()=>({}));
  if(!check.ok||String(result?.status?.code)!=="00")return new Response("Verification pending",{status:202,headers:cors});
  const data=result?.data||{};
  if(Number(data.payment_status_code)!==0&&String(data.payment_status).toUpperCase()!=="APPROVED")return new Response("Not approved",{status:200,headers:cors});
  // Verify against the original merchant order values. KHQR may settle in a different payer currency.
  const amount=Number(data.original_amount??data.total_amount??payment.amount);const currency=String(data.original_currency||payment.currency).toUpperCase();
  if(!Number.isFinite(amount)||Math.abs(amount-Number(payment.amount))>0.01||currency!==payment.currency)return new Response("Amount mismatch",{status:400,headers:cors});
  const {error:finalizeError}=await admin.rpc("payment_finalize_verified",{p_payment_transaction_id:payment.id,p_provider_transaction_id:payment.order_reference,p_verified_amount:amount,p_verified_currency:currency,p_provider_bank_name:data.bank_name||body.bank_name||null,p_provider_payment_type:data.payment_type||body.payment_type||null,p_payer_account_masked:data.payer_account||body.payer_account||null});
  if(finalizeError)throw finalizeError;
  return new Response("Verified",{status:200,headers:cors});
 }catch(error){console.error("aba-payway-callback",error);return new Response("Verification error",{status:500,headers:cors});}
});
