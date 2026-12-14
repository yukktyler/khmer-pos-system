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
  const openaiKey = Deno.env.get("OPENAI_API_KEY") || "";
  if (!supabaseUrl || !supabaseKey) return json({ error: "Supabase auth configuration is missing" }, 503);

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
  if (!["admin", "owner"].includes(role)) return json({ error: "Only Admin / Owner can use paid product image search" }, 403);
  if (!openaiKey) {
    return json({
      code: "OPENAI_API_KEY_MISSING",
      error: "OpenAI image search is not configured. Add OPENAI_API_KEY to Supabase Edge Function secrets.",
    }, 503);
  }

  let body: { productName?: string; barcode?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body" }, 400); }
  const productName = String(body.productName || "").trim().slice(0, 180);
  const barcode = String(body.barcode || "").trim().slice(0, 40);
  if (!productName && !barcode) return json({ error: "Product name or barcode is required" }, 400);

  const query = [
    productName ? 'Find ORIGINAL retail packaging photos for the exact product: "' + productName + '".' : "",
    barcode ? "Barcode / EAN / UPC: " + barcode + "." : "",
    "Search product images across manufacturer websites, official brand stores, online retailers, and Cambodian retailers where available.",
    "Prioritize an exact match for brand, variant, size or net quantity, and packaging. Do not substitute similar products, different sizes, or AI-created images.",
    "Return image search results and supporting text results. Keep the original image URL and the source webpage URL for every candidate.",
  ].filter(Boolean).join(" ");

  let response: Response;
  try {
    response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + openaiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-5.6",
        reasoning: { effort: "low" },
        tools: [{
          type: "web_search",
          search_content_types: ["image", "text"],
          image_settings: { max_results: 8, caption: true },
          user_location: {
            type: "approximate",
            country: "KH",
            city: "Phnom Penh",
            timezone: "Asia/Phnom_Penh",
          },
        }],
        include: ["web_search_call.results"],
        input: query,
      }),
      signal: AbortSignal.timeout(90000),
    });
  } catch (error) {
    console.error("OpenAI product image search network error:", String(error).slice(0, 180));
    return json({ code: "OPENAI_NETWORK_ERROR", error: "Could not connect to OpenAI image search. Please try again." }, 502);
  }

  if (!response.ok) {
    const raw = (await response.text()).slice(0, 600);
    const safe = openaiKey ? raw.split(openaiKey).join("[redacted]") : raw;
    console.error("OpenAI product image search rejected:", JSON.stringify({ status: response.status, body: safe }));
    if (response.status === 429) {
      return json({ code: "OPENAI_RATE_LIMIT", error: "OpenAI API quota or rate limit reached. Check API billing and limits." }, 429);
    }
    return json({ code: "OPENAI_SEARCH_ERROR", error: "OpenAI image search failed (HTTP " + response.status + ")." }, 502);
  }

  let payload: any;
  try { payload = await response.json(); }
  catch { return json({ error: "OpenAI returned an invalid search response" }, 502); }

  const seen = new Set<string>();
  const results: Array<Record<string, unknown>> = [];
  for (const output of Array.isArray(payload?.output) ? payload.output : []) {
    if (output?.type !== "web_search_call" || !Array.isArray(output.results)) continue;
    for (const item of output.results) {
      if (item?.type !== "image_result") continue;
      const imageUrl = String(item.image_url || "").trim();
      const sourceUrl = String(item.source_website_url || "").trim();
      if (!/^https:\/\//i.test(imageUrl) || !/^https?:\/\//i.test(sourceUrl) || seen.has(imageUrl)) continue;
      seen.add(imageUrl);
      results.push({
        imageUrl,
        thumbnailUrl: /^https:\/\//i.test(String(item.thumbnail_url || "")) ? String(item.thumbnail_url) : imageUrl,
        sourceUrl,
        caption: String(item.caption || "").slice(0, 240),
        imageWidth: Number.isFinite(Number(item.image_width)) ? Number(item.image_width) : null,
        imageHeight: Number.isFinite(Number(item.image_height)) ? Number(item.image_height) : null,
      });
      if (results.length >= 8) break;
    }
    if (results.length >= 8) break;
  }

  return json({
    results,
    count: results.length,
    query: { productName, barcode },
    message: results.length ? "" : "No web image results were returned. Try a fuller product name or brand.",
  });
});
