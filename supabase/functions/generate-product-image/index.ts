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
        error: "Cloudflare's safety filter blocked this image request. Try a different, clear product photo. This request was not retried.",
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
      : "The AI image service rejected the request (HTTP " + providerResponse.status + "). Please try again or use a different photo.";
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

    const ext = inputMime === "image/png" ? "png" : inputMime === "image/webp" ? "webp" : "jpg";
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
      "AUTO-UPRIGHT ORIENTATION: before styling, inspect the package itself and identify its true designed top and bottom from its cap, opening, sealed top, base, label direction, printed text and package construction. If the reference was photographed sideways, upside down or rotated by any angle from 0 to 180 degrees, rotate the PRODUCT within the square composition so its true top points upward and its base is level on the studio surface. The finished product must stand vertically at 90 degrees to the ground, with readable label text upright. Correct in-plane rotation only; do not create a leaning perspective, bend the object, stretch it, or rotate the studio horizon. Do not guess when the package is naturally designed to lie horizontally; follow clear package design cues.",
      "Match a premium real ecommerce studio packshot with a seamless, very light cool blue-gray matte background (soft pale gray with a subtle blue undertone), evenly lit and consistent across the full square frame; no props, no visible horizon line and no reflections.",
      "Keep the product standing naturally upright: its main vertical axis must be straight and its base level, with no accidental tilt, leaning, slanting, bending, warping, stretching or squashing. Preserve the exact product-specific silhouette, height-to-width ratio, volume, cap, closure and construction for THIS item; never force different product categories into one common shape. Keep the same camera viewpoint and perspective as the reference, including any visible side panel or natural three-quarter angle; do not force a flat front-on view. Keep the entire product visible, centered and resting naturally on the studio surface. Preserve carton panels, folded edges, box corners, bottle curvature, can rims, pouch seams, jar shoulders, tube shape and all original package proportions exactly as applicable.",
      "Create a natural studio contact shadow matching the pale blue-gray background: a soft, broad, subtle gray grounding shadow directly beneath and slightly behind the product, gently darker at the exact contact points and feathering smoothly outward toward the lower-right. Match the shadow footprint to THIS product base and shape (flat carton, rounded bottle, can, pouch or jar as applicable); avoid floating, dark halos, hard drop-shadow edges, artificial glow or mirror reflection.",
      "Use large diffused softbox lighting, even exposure, accurate natural package colors, crisp readable original label details and realistic material texture.",
      "Photorealistic commercial product photography, not CGI, not an illustration, not a cutout with a hard outline; square 1:1 composition matching a premium cool light-gray studio retail catalog photograph."
    ].join(" ");
    const form = new FormData();
    form.append("prompt", prompt);
    form.append("input_image_0", new Blob([referenceBytes], { type: inputMime }), "product-reference." + ext);
    form.append("width", "1024");
    form.append("height", "1024");
    const providerResult = await callCloudflareImageModel(form, accountId, providerKey, "reference-edit");
    if (providerResult.failure) return providerResult.failure;
    imageResponse = providerResult.response!;
  } else {
    const prompt = [
      "Create a highly photorealistic premium ecommerce product packshot of: " + productName + ".",
      "One single product only, centered, full product visible, realistic commercially available packaging style.",
      "Seamless pale cool blue-gray studio background, soft diffused lighting, accurate natural colors, crisp material detail and a subtle realistic contact shadow.",
      "Square 1:1 composition, realistic camera photograph, not a 3D render, not an illustration.",
      "Do not invent or imitate a specific brand logo, barcode, readable label text, certification or package claims.",
      "This is an illustrative AI image and must not be represented as the exact retail package."
    ].join(" ");
    const form = new FormData();
    form.append("prompt", prompt);
    form.append("width", "1024");
    form.append("height", "1024");
    const providerResult = await callCloudflareImageModel(form, accountId, providerKey, "text-generation");
    if (providerResult.failure) return providerResult.failure;
    imageResponse = providerResult.response!;
  }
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
