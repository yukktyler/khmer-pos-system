
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return response({ error: "Method not allowed" }, 405);
  }

  let newUserId: string | null = null;

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    if (!supabaseUrl || !anonKey || !serviceKey) {
      return response({ error: "Server configuration missing" }, 500);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return response({ error: "Unauthorized" }, 401);
    }

    const token = authHeader.replace("Bearer ", "");

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: authData, error: authError } =
      await authClient.auth.getUser(token);

    if (authError || !authData.user) {
      return response({ error: "Invalid login session" }, 401);
    }

    const db = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const callerId = authData.user.id;

    const { data: caller, error: callerError } = await db
      .from("profiles")
      .select("id, role, is_active")
      .eq("id", callerId)
      .single();

    if (callerError || !caller || !caller.is_active) {
      return response({ error: "Account is inactive or unavailable" }, 403);
    }

    if (!["owner", "admin"].includes(caller.role)) {
      return response({ error: "Permission denied" }, 403);
    }

    const body = await req.json();

    const fullName = String(body.full_name ?? "").trim();
    const username = String(body.username ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const role = String(body.role ?? "").trim().toLowerCase();

    const branchIds = Array.isArray(body.branch_ids)
      ? [...new Set(body.branch_ids.map((id: unknown) => String(id)))]
      : [];

    if (fullName.length < 2 || fullName.length > 100) {
      return response({ error: "Full name must be 2–100 characters" }, 400);
    }

    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      return response({
        error: "Username must be 3–32 characters: letters, numbers, dot, _ or -",
      }, 400);
    }

    if (password.length < 8) {
      return response({ error: "Password must be at least 8 characters" }, 400);
    }

    if (!["admin", "staff"].includes(role)) {
      return response({ error: "Invalid role" }, 400);
    }

    // profiles.role CHECK constraint allows owner/admin/cashier (not "staff").
    // Keep the Staff label in the UI, but persist the existing database role "cashier".
    const databaseRole = role === "staff" ? "cashier" : role;

    const { data: existingUsername, error: usernameLookupError } = await db
      .from("profiles")
      .select("id")
      .ilike("username", username)
      .limit(1);

    if (usernameLookupError) {
      return response({ error: "Could not verify username availability" }, 500);
    }
    if (existingUsername && existingUsername.length > 0) {
      return response({ error: "Username is already in use" }, 409);
    }

    if (caller.role === "admin" && role !== "staff") {
      return response({ error: "Admins can create Staff only" }, 403);
    }

    if (branchIds.length === 0) {
      return response({ error: "Please assign at least one branch" }, 400);
    }

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    if (!branchIds.every((id: string) => uuidPattern.test(id))) {
      return response({ error: "Invalid branch ID" }, 400);
    }

    // Confirm that all requested branches exist.
    const { data: branches, error: branchError } = await db
      .from("branches")
      .select("id")
      .in("id", branchIds)
      .eq("is_active", true);

    if (branchError || !branches || branches.length !== branchIds.length) {
      return response({ error: "One or more selected branches are invalid or inactive" }, 400);
    }

    // Admins may assign users only to their own branches.
    if (caller.role === "admin") {
      const { data: memberships, error: membershipError } = await db
        .from("user_branches")
        .select("branch_id")
        .eq("user_id", callerId);

      if (membershipError) {
        return response({ error: "Could not verify branch permissions" }, 500);
      }

      const allowedBranches = new Set(
        (memberships ?? []).map((item: { branch_id: string }) => item.branch_id),
      );

      if (!branchIds.every((id: string) => allowedBranches.has(id))) {
        return response({ error: "You cannot assign users to that branch" }, 403);
      }
    }

    // Internal login email. Users will sign in with username, not this address.
    const internalEmail = `${username}@login.yukkpos.invalid`;

    const { data: created, error: createError } =
      await db.auth.admin.createUser({
        email: internalEmail,
        password,
        email_confirm: true,
        user_metadata: {
          username,
          full_name: fullName,
        },
      });

    if (createError || !created.user) {
      return response({
        error: createError?.message ?? "Could not create authentication account",
      }, 400);
    }

    newUserId = created.user.id;

    const { error: profileError } = await db
      .from("profiles")
      .insert({
        id: newUserId,
        full_name: fullName,
        username,
        role: databaseRole,
        is_active: true,
      });

    if (profileError) {
      throw new Error(profileError.message);
    }

    const { error: insertMembershipError } = await db
      .from("user_branches")
      .insert(
        branchIds.map((branchId: string) => ({
          user_id: newUserId,
          branch_id: branchId,
        })),
      );

    if (insertMembershipError) {
      throw new Error(insertMembershipError.message);
    }

    return response({
      success: true,
      message: "User created successfully",
      user: {
        id: newUserId,
        username,
        full_name: fullName,
        role,
        database_role: databaseRole,
        branch_ids: branchIds,
      },
    });
  } catch (error) {
    // Roll back the partially created account if any later step fails.
    if (newUserId) {
      try {
        const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
        const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
        const db = createClient(supabaseUrl, serviceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });

        await db.from("user_branches").delete().eq("user_id", newUserId);
        await db.from("profiles").delete().eq("id", newUserId);
        await db.auth.admin.deleteUser(newUserId);
      } catch {
        // Do not expose server cleanup details to the client.
      }
    }

    const message = error instanceof Error ? error.message : "Unexpected error";
    return response({ error: message }, 400);
  }
});
