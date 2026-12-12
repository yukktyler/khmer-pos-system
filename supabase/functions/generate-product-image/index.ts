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
  const providerKey = Deno.env.get("POLLINATIONS_API_KEY") || "";
  if (!supabaseUrl || !supabaseKey) return json({ error: "Supabase auth configuration is missing" }, 503);

  // Verify the caller and restrict paid image generation to Admin / Owner accounts.
  const userResponse = await fetch(supabaseUrl + "/auth/v1/user", {
    headers: { apikey: supabaseKey, Authorization: authorization },
  });
  if (!userResponse.ok) return json({ error: "Invalid session" }, 401);
  const user = await userResponse.json();
  const profileResponse = await fetch(
    supabaseUrl + "/rest/v1/profiles?select=role&id=eq." + encodeURIComponent(user.id),
    { headers: { apikey: supabaseKey, Authorization: authorization } },
  );
  if (!profileResponse.ok) return json({ error: "Could not verify account role" }, 403);
  const profiles = await profileResponse.json();
  const role = String(profiles?.[0]?.role || "").toLowerCase();
  if (!["admin", "owner"].includes(role)) return json({ error: "Only Admin / Owner can generate product images" }, 403);
  if (!providerKey) return json({ error: "AI image generation is not configured. Add POLLINATIONS_API_KEY to Supabase Edge Function secrets." }, 503);

  let body: { productName?: string; barcode?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body" }, 400); }
  const productName = String(body.productName || "").trim().slice(0, 180);
  if (!productName) return json({ error: "Product name is required" }, 400);

  const prompt = [
    "Create a photorealistic premium ecommerce product packshot of: " + productName + ".",
    "One single product only, centered, full product visible, front three-quarter view.",
    "Pure white seamless studio background, soft professional lighting, subtle realistic contact shadow.",
    "Clean commercial catalog photography, crisp details, natural accurate colors, square composition.",
    "No extra objects, no hands, no promotional text, no watermark, no invented readable brand logo.",
    "This is an illustrative AI image, do not claim exact package artwork when uncertain.",
  ].join(" ");

  const imageUrl = "https://gen.pollinations.ai/image/" + encodeURIComponent(prompt)
    + "?model=black-forest-labs%2Fflux.1-schnell&width=768&height=768&nologo=true&safe=true";
  const imageResponse = await fetch(imageUrl, {
    headers: { Authorization: "Bearer " + providerKey, Accept: "image/*" },
    signal: AbortSignal.timeout(90000),
  });
  if (!imageResponse.ok) {
    const detail = (await imageResponse.text()).slice(0, 300);
    return json({ error: "AI image provider failed (" + imageResponse.status + "): " + detail }, 502);
  }
  const mimeType = imageResponse.headers.get("content-type")?.split(";")[0] || "image/jpeg";
  if (!mimeType.startsWith("image/")) return json({ error: "AI provider did not return an image" }, 502);
  const imageBytes = new Uint8Array(await imageResponse.arrayBuffer());
  if (!imageBytes.length || imageBytes.length > 8 * 1024 * 1024) return json({ error: "Generated image is empty or too large" }, 502);

  let binary = "";
  for (let offset = 0; offset < imageBytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...imageBytes.subarray(offset, offset + 0x8000));
  }
  return json({ imageBase64: btoa(binary), mimeType });
});
