import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}


async function callCloudflareImageModel(form: FormData, accountId: string, providerKey: string, mode: string): Promise<{ response?: Response; failure?: Response }> {
  const endpoint = "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(accountId) + "/ai/run/@cf/black-forest-labs/flux-2-klein-4b";
  for (let attempt = 0; attempt < 2; attempt++) {
    let providerResponse: Response;
    try {
      providerResponse = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: "Bearer " + providerKey },
        body: form,
        signal: AbortSignal.timeout(120000),
      });
    } catch (error) {
      const detail = String(error).slice(0, 180);
      console.error("Cloudflare image request network failure:", JSON.stringify({ mode, attempt: attempt + 1, detail }));
      if (attempt === 0) {
        await new Promise(resolve => setTimeout(resolve, 1200));
        continue;
      }
      return { failure: json({ code: "PROVIDER_NETWORK_ERROR", error: "Could not connect to the AI image service. Please try again." }, 502) };
    }

    if (providerResponse.ok) return { response: providerResponse };

    const rawBody = (await providerResponse.text()).slice(0, 500);
    const safeBody = providerKey ? rawBody.split(providerKey).join("[redacted]") : rawBody;
    const isSafetyBlock = providerResponse.status === 400 &&
      (/3030|flagged|safety.?filter|content.?filter/i.test(safeBody));
    console.error("Cloudflare image provider rejected request:", JSON.stringify({
      mode,
      status: providerResponse.status,
      attempt: attempt + 1,
      code: isSafetyBlock ? "SAFETY_FILTER_BLOCKED" : "PROVIDER_REJECTED",
      body: safeBody,
    }));

    if (isSafetyBlock) {
      return { failure: json({
        code: "SAFETY_FILTER_BLOCKED",
        error: "Cloudflare's safety filter blocked this product description. Adjust the product details and try again. This request was not retried.",
      }, 422) };
    }

    const transient = providerResponse.status === 429 || providerResponse.status >= 500;
    if (transient && attempt === 0) {
      await new Promise(resolve => setTimeout(resolve, providerResponse.status === 429 ? 1800 : 1000));
      continue;
    }

    const code = providerResponse.status === 429 ? "PROVIDER_RATE_LIMIT" : "PROVIDER_ERROR";
    const message = providerResponse.status === 429
      ? "The AI image service is busy. Please wait a moment and try again."
      : "The AI image service rejected the request (HTTP " + providerResponse.status + "). Please try again or simplify the product details.";
    return { failure: json({ code, error: message, providerStatus: providerResponse.status }, providerResponse.status === 429 ? 429 : 502) };
  }
  return { failure: json({ code: "PROVIDER_ERROR", error: "The AI image service could not complete the request. Please try again." }, 502) };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  const accountId = Deno.env.get("CLOUDFLARE_ACCOUNT_ID") || "";
  const providerKey = Deno.env.get("CLOUDFLARE_API_TOKEN") || "";
  if (!supabaseUrl || !supabaseKey) return json({ error: "Supabase auth configuration is missing" }, 503);

  // Verify the caller and restrict paid image generation to Admin / Owner accounts.
  const userResponse = await fetch(supabaseUrl + "/auth/v1/user", {
    headers: { apikey: supabaseKey, Authorization: authorization },
  });
  if (!userResponse.ok) return json({ error: "Invalid session" }, 401);
  const user = await userResponse.json();
  const profileResponse = await fetch(
    supabaseUrl + "/rest/v1/profiles?select=role,is_active&id=eq." + encodeURIComponent(user.id),
    { headers: { apikey: supabaseKey, Authorization: authorization } },
  );
  if (!profileResponse.ok) return json({ error: "Could not verify account role" }, 403);
  const profiles = await profileResponse.json();
  const profile = profiles?.[0];
  if (!profile || profile.is_active !== true) return json({ error: "Active account required" }, 403);
  const role = String(profile.role || "").toLowerCase();
  if (!["admin", "owner"].includes(role)) return json({ error: "Only Admin / Owner can generate product images" }, 403);
  if (!accountId || !providerKey) return json({ error: "Cloudflare Workers AI is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to Supabase Edge Function secrets." }, 503);

  let body: { productName?: string; barcode?: string; packagingDetails?: { type?: string; material?: string; shape?: string; color?: string; closure?: string; net_quantity?: string } };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body" }, 400); }
  const productName = String(body.productName || "").trim().slice(0, 180);
  const barcode = String(body.barcode || "").trim().slice(0, 40);
  if (!productName) return json({ error: "Product name is required" }, 400);
  const packaging = body.packagingDetails || {};
  const packagingDescription = [
    packaging.type && packaging.type !== "unknown" ? "package type: " + String(packaging.type).slice(0, 40) : "",
    packaging.material && packaging.material !== "unknown" ? "package material: " + String(packaging.material).slice(0, 40) : "",
    packaging.shape ? "package shape: " + String(packaging.shape).slice(0, 80) : "",
    packaging.color ? "package color: " + String(packaging.color).slice(0, 80) : "",
    packaging.closure ? "cap or closure: " + String(packaging.closure).slice(0, 80) : "",
    packaging.net_quantity ? "visible net quantity: " + String(packaging.net_quantity).slice(0, 60) : ""
  ].filter(Boolean).join("; ");
  const prompt = [
    "Create a fresh, photorealistic premium ecommerce product packshot using only the supplied product identity and details. Do not use or recreate any previous generated image.",
    "Product identity, including the supplied brand and product name: " + productName + ".",
    barcode ? "Barcode identifier for product disambiguation only (do not draw or print the barcode): " + barcode + "." : "",
    packagingDescription ? "Recognized original packaging details: " + packagingDescription + ". Use these details to guide the package type, shape, material, color and visible quantity." : "Use a commercially plausible package appropriate to the exact product category and name.",
    "Keep the same product category and supplied product identity; do not substitute a different product or invent another brand.",
    "Do not invent readable label text, logos, barcodes, certifications or package claims. Treat the output as an illustrative AI packshot, not a verified exact retail package.",
    "One single product only, centered, full product visible, realistic commercial packaging proportions.",
    "Seamless very light cool blue-gray matte studio background, soft diffused lighting, accurate natural product colors, crisp material detail and a natural studio contact shadow toward the lower-right.",
    "Square 1:1 composition, realistic camera photograph, not a 3D render, not an illustration."
  ].filter(Boolean).join(" ");
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("width", "1024");
  form.append("height", "1024");
  const providerResult = await callCloudflareImageModel(form, accountId, providerKey, "text-generation");
  if (providerResult.failure) return providerResult.failure;
  const imageResponse = providerResult.response!;
  if (!imageResponse.ok) return json({ code: "PROVIDER_ERROR", error: "The AI image service returned an unexpected response." }, 502);

  let imageBytes: Uint8Array;
  const mimeType = "image/png";
  let generatedBase64 = "";
  try {
    const result = await imageResponse.json();
    if (result?.success === false || result?.errors?.length) {
      const message = result?.errors?.map((item: any) => item?.message).filter(Boolean).join("; ") || "Cloudflare image model returned an error";
      return json({ error: message }, imageResponse.status === 429 ? 429 : 502);
    }
    generatedBase64 = String(result?.result?.image || result?.result?.image_b64 || "");
    if (generatedBase64.startsWith("data:image/") && generatedBase64.includes(",")) generatedBase64 = generatedBase64.slice(generatedBase64.indexOf(",") + 1);
    if (!generatedBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(generatedBase64)) return json({ error: "Cloudflare image model returned no valid image data" }, 502);
    imageBytes = Uint8Array.from(atob(generatedBase64), char => char.charCodeAt(0));
  } catch (error) {
    console.error("Cloudflare image response parsing failed:", String(error));
    return json({ error: "Cloudflare image response was invalid: " + String(error).slice(0, 160) }, 502);
  }
  if (!imageBytes.length || imageBytes.length > 8 * 1024 * 1024) return json({ error: "Generated image is invalid or too large" }, 502);
  let binary = "";
  for (let offset = 0; offset < imageBytes.length; offset += 0x8000) binary += String.fromCharCode(...imageBytes.subarray(offset, offset + 0x8000));
  return json({ imageBase64: btoa(binary), mimeType });
});
