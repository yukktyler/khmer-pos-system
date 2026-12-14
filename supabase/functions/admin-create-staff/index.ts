import "jsr:@supabase/functions-js/edge-runtime.d.ts";

/**
 * Retired legacy endpoint.
 * Account creation is centralized in create-user, which enforces Owner/Admin
 * role boundaries and Admin-owned branch membership.
 */
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  return new Response(JSON.stringify({
    error: "This legacy endpoint has been retired. Use create-user.",
  }), { status: 410, headers });
});
