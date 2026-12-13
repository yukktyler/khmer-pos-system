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
  if (!accountId || !providerKey) return json({ error: "Cloudflare Workers AI is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to Supabase Edge Function secrets." }, 503);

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
  if (!["admin", "owner"].includes(role)) return json({ error: "Only Admin / Owner can identify products" }, 403);

  let body: { imageBase64?: string; mimeType?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body" }, 400); }
  const imageBase64 = String(body.imageBase64 || "");
  const mimeType = String(body.mimeType || "image/jpeg").toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) return json({ error: "Photo must be JPEG, PNG, or WebP" }, 400);
  if (!imageBase64 || imageBase64.length > 8 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) {
    return json({ error: "Product photo is invalid or too large" }, 413);
  }

  const prompt = [
    "You are a careful retail product identification assistant for a Cambodian POS inventory system.",
    "Inspect this single product photo. Identify the exact retail product from visible packaging, brand, logos, label text, variant and size.",
    "Read any printed barcode digits only if they are genuinely visible and legible. Never guess or invent a barcode. Return null if unreadable.",
    "Prefer the full commercial product name including brand, variant/flavour and package size. Read Khmer and English packaging text where possible.",
    "Choose one category from: Food & Grocery, Beverages, Personal Care, Skincare, Household, Health & Wellness, Baby, Pet Supplies, Electronics, Other.",
    "Identify the physical packaging as carefully as the product. Classify packaging_type as one of: bottle, can, box, carton, pouch, jar, tube, sachet, bag, tray, wrapper, blister, bucket, other, unknown.",
    "Also identify packaging_material as one of: plastic, glass, metal, paper_cardboard, flexible_film, mixed, other, unknown; packaging_shape, packaging_color, cap_or_closure, and net_quantity when visibly supported.",
    "Do not confuse product category with packaging type. A drink can be packaged in a bottle, can, carton or pouch. Do not infer hidden material or closure; use unknown or empty text when uncertain.",
    "Return only a JSON object with keys: product_name, brand, variant, size, category, barcode, packaging_type, packaging_material, packaging_shape, packaging_color, cap_or_closure, net_quantity, confidence, visible_text, search_terms.",
    "Use empty strings for unknown text, null for an unreadable barcode, confidence as a number from 0 to 1, visible_text as a short array, search_terms as a short array of useful exact catalog search phrases.",
    "If multiple products appear, identify the main centered product and state ambiguity in visible_text. Do not fabricate details, prices, ingredients, or claims."
  ].join(" ");

  const endpoint = "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(accountId) + "/ai/run/@cf/meta/llama-3.2-11b-vision-instruct";
  const requestVision = async () => await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: "Bearer " + providerKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [
        { role: "system", content: "You are a careful retail product identification assistant. Return only valid JSON matching the user's requested schema." },
        { role: "user", content: prompt }
      ],
      image: "data:" + mimeType + ";base64," + imageBase64,
      max_tokens: 900,
      temperature: 0.1
    }),
    signal: AbortSignal.timeout(60000)
  });
  let aiResponse: Response;
  try {
    aiResponse = await requestVision();
    if (!aiResponse.ok) {
      const firstError = await aiResponse.clone().text();
      if (/license|agree|acceptable use/i.test(firstError)) {
        const agreement = await fetch(endpoint, {
          method: "POST",
          headers: { Authorization: "Bearer " + providerKey, "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: "agree" }),
          signal: AbortSignal.timeout(30000)
        });
        if (agreement.ok) aiResponse = await requestVision();
        else return json({ error: "Cloudflare Vision model requires license acceptance. Please check Workers AI model access in Cloudflare." }, 502);
      }
    }
  } catch (error) {
    console.error("Cloudflare product recognition request failed:", String(error));
    return json({ error: "Could not connect to Cloudflare AI product recognition: " + String(error).slice(0, 180) }, 502);
  }
  if (!aiResponse.ok) {
    const detail = (await aiResponse.text()).slice(0, 300);
    const status = aiResponse.status === 429 ? 429 : 502;
    return json({ error: "Cloudflare AI vision failed (" + aiResponse.status + "): " + detail }, status);
  }

  let completion: any;
  try { completion = await aiResponse.json(); } catch { return json({ error: "AI vision returned an invalid response" }, 502); }
  const content = completion?.result?.response || completion?.result?.description || completion?.result?.output || completion?.response;
  let result: any;
  try {
    const raw = typeof content === "string" ? content : JSON.stringify(content || {});
    result = JSON.parse(raw.trim().replace(/^\uFEFF/, ""));
  } catch {
    return json({ error: "Cloudflare AI could not return structured product details" }, 502);
  }

  const barcodeRaw = String(result.barcode || "").replace(/\D/g, "");
  const barcode = [8, 12, 13, 14].includes(barcodeRaw.length) ? barcodeRaw : null;
  return json({
    product_name: String(result.product_name || "").trim().slice(0, 180),
    brand: String(result.brand || "").trim().slice(0, 100),
    variant: String(result.variant || "").trim().slice(0, 120),
    size: String(result.size || "").trim().slice(0, 60),
    category: String(result.category || "Other").trim().slice(0, 60),
    barcode,
    packaging_type: ["bottle", "can", "box", "carton", "pouch", "jar", "tube", "sachet", "bag", "tray", "wrapper", "blister", "bucket", "other"].includes(String(result.packaging_type || "").toLowerCase()) ? String(result.packaging_type).toLowerCase() : "unknown",
    packaging_material: ["plastic", "glass", "metal", "paper_cardboard", "flexible_film", "mixed", "other"].includes(String(result.packaging_material || "").toLowerCase()) ? String(result.packaging_material).toLowerCase() : "unknown",
    packaging_shape: String(result.packaging_shape || "").trim().slice(0, 80),
    packaging_color: String(result.packaging_color || "").trim().slice(0, 80),
    cap_or_closure: String(result.cap_or_closure || "").trim().slice(0, 80),
    net_quantity: String(result.net_quantity || "").trim().slice(0, 60),
    confidence: Math.max(0, Math.min(1, Number(result.confidence) || 0)),
    visible_text: Array.isArray(result.visible_text) ? result.visible_text.slice(0, 12).map((v: unknown) => String(v).slice(0, 100)) : [],
    search_terms: Array.isArray(result.search_terms) ? result.search_terms.slice(0, 6).map((v: unknown) => String(v).slice(0, 100)) : []
  });
});
