
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SERVICE_ROLE_KEY) {
      throw new Error("Server configuration error");
    }

    const body = await req.json();
    const username = String(body.username || "")
      .trim()
      .toLowerCase();
    const password = String(body.password || "");

    if (
      !/^[a-z0-9._-]{3,32}$/.test(username) ||
      password.length < 1
    ) {
      return json({ error: "Invalid username or password" }, 400);
    }

    const admin = createClient(
      SUPABASE_URL,
      SERVICE_ROLE_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("id, username, is_active")
      .ilike("username", username)
      .maybeSingle();

    if (
      profileError ||
      !profile ||
      !profile.is_active
    ) {
      return json({ error: "Invalid username or password" }, 401);
    }

    const { data: authUser, error: userError } =
      await admin.auth.admin.getUserById(profile.id);

    if (userError || !authUser.user?.email) {
      return json({ error: "Invalid username or password" }, 401);
    }

    const loginClient = createClient(
      SUPABASE_URL,
      SUPABASE_ANON_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    const { data: loginData, error: loginError } =
      await loginClient.auth.signInWithPassword({
        email: authUser.user.email,
        password,
      });

    if (loginError || !loginData.session) {
      return json({ error: "Invalid username or password" }, 401);
    }

    return json({
      success: true,
      session: loginData.session,
      user: {
        id: profile.id,
        username: profile.username,
      },
    });
  } catch (error) {
    console.error("username-login error:", error);
    return json({ error: "Login service unavailable" }, 500);
  }
});
