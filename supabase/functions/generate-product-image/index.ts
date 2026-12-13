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

  let body: { productName?: string; barcode?: string; packagingDetails?: { type?: string; material?: string; shape?: string; color?: string; closure?: string; net_quantity?: string }; referenceImageBase64?: string; referenceImageMimeType?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body" }, 400); }
  const productName = String(body.productName || "").trim().slice(0, 180);
  const referenceBase64 = String(body.referenceImageBase64 || "");
  if (!productName && !referenceBase64) return json({ error: "Product name is required when generating without a reference image" }, 400);
  let imageResponse: Response;
  if (referenceBase64) {
    const inputMime = String(body.referenceImageMimeType || "image/jpeg").toLowerCase();
    if (!["image/jpeg", "image/png", "image/webp"].includes(inputMime)) return json({ error: "Reference image must be JPEG, PNG, or WebP" }, 400);
    if (referenceBase64.length > 7 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(referenceBase64)) return json({ error: "Reference image is invalid or too large" }, 413);
    let referenceBytes: Uint8Array;
    try { referenceBytes = Uint8Array.from(atob(referenceBase64), char => char.charCodeAt(0)); }
    catch { return json({ error: "Reference image could not be decoded" }, 400); }
    if (!referenceBytes.length || referenceBytes.length > 5 * 1024 * 1024) return json({ error: "Reference image is empty or too large" }, 413);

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
      "Professionally retouch this exact real product photograph for a premium ecommerce catalog.",
      packagingDescription ? "Packaging reference detected by vision AI: " + packagingDescription + ". Preserve this exact package form and material." : "Use the reference photo as the authority for package form and material.",
      "CRITICAL: preserve the product identity and physical packaging exactly as shown in the reference image.",
      "Do not redesign, replace, reinterpret, simplify, or invent the package, bottle, box, label, cap, logo, brand name, typography, barcode, colors, proportions, or printed artwork.",
      "Keep all visible text and brand marks in their original positions and appearance; do not add any new text or logos.",
      "Keep the same product, same package, same quantity and same viewpoint. Do not create extra products or props.",
      "Match a premium real ecommerce studio packshot: pure white seamless matte background with generous clean white space, no props, no visible floor line and no reflections.",
      "Keep the package perfectly upright, straight-on and front-facing, centered horizontally and vertically, with the entire product visible and naturally grounded. Preserve carton panels, folded edges, box corners, bottle curvature, can rims, pouch seams, jar shoulders, tube shape and all original package proportions exactly as applicable.",
      "Create a natural carton-packshot style contact shadow: a soft, broad, subtle light-gray grounding shadow directly under the package base, slightly deeper only at the contact point and feathering smoothly outward toward the lower-right. Match the shadow footprint to the real package base (especially flat carton and box bottoms); avoid a floating look, dark halo, hard drop-shadow edge, artificial glow or mirror reflection.",
      "Use large diffused softbox lighting, even exposure, accurate natural package colors, crisp readable original label details and realistic material texture.",
      "Photorealistic commercial product photography, not CGI, not an illustration, not a cutout with a hard outline; square 1:1 composition matching a clean white-background retail catalog photograph."
    ].join(" ");
    const form = new FormData();
    const ext = inputMime === "image/png" ? "png" : inputMime === "image/webp" ? "webp" : "jpg";
    form.append("image", new Blob([referenceBytes], { type: inputMime }), "product-reference." + ext);
    form.append("prompt", prompt);
    form.append("model", "black-forest-labs/flux.2-klein-4b");
    form.append("size", "1024x1024");
    form.append("response_format", "b64_json");
    try {
      imageResponse = await fetch("https://gen.pollinations.ai/v1/images/edits", {
        method: "POST", headers: { Authorization: "Bearer " + providerKey }, body: form,
        signal: AbortSignal.timeout(120000)
      });
    } catch (error) {
      console.error("Pollinations image edit request failed:", String(error));
      return json({ error: "Could not connect to the AI image editor: " + String(error).slice(0, 180) }, 502);
    }
  } else {
    const prompt = [
      "Create a highly photorealistic premium ecommerce product packshot of: " + productName + ".",
      "One single product only, centered, full product visible, realistic commercially available packaging style.",
      "Pure white seamless studio background, professional softbox lighting, accurate natural colors, crisp material detail and subtle contact shadow.",
      "Square 1:1 composition, realistic camera photograph, not a 3D render, not an illustration.",
      "Do not invent or imitate a specific brand logo, barcode, readable label text, certification or package claims.",
      "This is an illustrative AI image and must not be represented as the exact retail package."
    ].join(" ");
    const url = "https://gen.pollinations.ai/image/" + encodeURIComponent(prompt) + "?model=black-forest-labs%2Fflux.1.1-pro&width=1024&height=1024&nologo=true&safe=true";
    try {
      imageResponse = await fetch(url, { headers: { Authorization: "Bearer " + providerKey, Accept: "image/*" }, signal: AbortSignal.timeout(120000) });
    } catch (error) {
      console.error("Pollinations image generation request failed:", String(error));
      return json({ error: "Could not connect to the AI image generator: " + String(error).slice(0, 180) }, 502);
    }
  }
  if (!imageResponse.ok) return json({ error: "AI image provider failed (" + imageResponse.status + "): " + (await imageResponse.text()).slice(0, 300) }, 502);

  let imageBytes: Uint8Array;
  let mimeType = "image/jpeg";
  if (referenceBase64) {
    let result: { data?: Array<{ b64_json?: string; url?: string }>; error?: { message?: string } };
    try { result = await imageResponse.json(); } catch { return json({ error: "AI image edit returned an invalid response" }, 502); }
    const generated = result?.data?.[0];
    if (generated?.b64_json) {
      try { imageBytes = Uint8Array.from(atob(generated.b64_json), char => char.charCodeAt(0)); mimeType = "image/png"; }
      catch { return json({ error: "AI image edit returned invalid image data" }, 502); }
    } else if (generated?.url && /^https:\/\//i.test(generated.url)) {
      let download: Response;
      try { download = await fetch(generated.url, { signal: AbortSignal.timeout(30000) }); }
      catch (error) {
        console.error("Edited product image download failed:", String(error));
        return json({ error: "Could not connect to the edited image download: " + String(error).slice(0, 180) }, 502);
      }
      if (!download.ok) return json({ error: "Could not download the edited product image (" + download.status + ")" }, 502);
      mimeType = download.headers.get("content-type")?.split(";")[0] || "image/png";
      imageBytes = new Uint8Array(await download.arrayBuffer());
    } else return json({ error: result?.error?.message || "AI image edit returned no image" }, 502);
  } else {
    mimeType = imageResponse.headers.get("content-type")?.split(";")[0] || "image/jpeg";
    if (!mimeType.startsWith("image/")) return json({ error: "AI provider did not return an image" }, 502);
    imageBytes = new Uint8Array(await imageResponse.arrayBuffer());
  }
  if (!mimeType.startsWith("image/") || !imageBytes.length || imageBytes.length > 8 * 1024 * 1024) return json({ error: "Generated image is invalid or too large" }, 502);
  let binary = "";
  for (let offset = 0; offset < imageBytes.length; offset += 0x8000) binary += String.fromCharCode(...imageBytes.subarray(offset, offset + 0x8000));
  return json({ imageBase64: btoa(binary), mimeType });
});
