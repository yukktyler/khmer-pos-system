import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function constantTimeSecretMatch(candidate: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const a = new Uint8Array(left), b = new Uint8Array(right);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.min(a.length, b.length); i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// Best-effort per-isolate throttling; the Owner Key remains the primary secret.
const attempts = new Map<string, { count: number; resetAt: number }>();
function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const current = attempts.get(ip);
  if (!current || current.resetAt <= now) {
    attempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return false;
  }
  current.count += 1;
  return current.count > 5;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const expectedKey = Deno.env.get("OWNER_MASTER_KEY") ?? "";
    if (!supabaseUrl || !serviceKey || !expectedKey) {
      console.error("OWNER_RESET_CONFIG_ERROR");
      return json({ error: "Password reset service is not configured" }, 503);
    }

    const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    if (isRateLimited(ip)) return json({ error: "Too many attempts. Try again later." }, 429);

    const body = await req.json();
    const username = String(body.username ?? "").trim().toLowerCase();
    const ownerKey = String(body.owner_key ?? "");
    const newPassword = String(body.new_password ?? "");
    if (!/^[a-z0-9._-]{3,32}$/.test(username) || newPassword.length < 8 || newPassword.length > 128) {
      return json({ error: "Invalid username or password format" }, 400);
    }

    if (!ownerKey || !(await constantTimeSecretMatch(ownerKey, expectedKey))) {
      return json({ error: "Owner Key is invalid" }, 403);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id, role, is_active")
      .eq("username", username)
      .maybeSingle();

    if (profileError || !profile || profile.role !== "owner" || !profile.is_active) {
      return json({ error: "Owner account not found or inactive" }, 404);
    }

    const { error: updateError } = await admin.auth.admin.updateUserById(profile.id, { password: newPassword });
    if (updateError) {
      console.error("OWNER_PASSWORD_RESET_FAILED", updateError.message);
      return json({ error: "Could not update Owner password" }, 500);
    }

    attempts.delete(ip);
    console.log("OWNER_PASSWORD_RESET_SUCCESS", { ownerId: profile.id });
    return json({ success: true, message: "Owner password updated" });
  } catch (error) {
    console.error("OWNER_PASSWORD_RESET_ERROR", error instanceof Error ? error.message : "Unexpected error");
    return json({ error: "Password reset service unavailable" }, 500);
  }
});
