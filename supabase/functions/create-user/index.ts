async function constantTimeSecretMatch(candidate: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.min(a.length, b.length); i++) diff |= a[i] ^ b[i];
  return diff === 0;
}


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
  let newBranchId: string | null = null;

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !anonKey || !serviceKey) {
      console.error("CONFIG_ERROR: Missing Supabase environment variables");
      return response({ error: "Server configuration missing" }, 500);
    }

    const authHeader = req.headers.get("Authorization");

    if (!authHeader?.startsWith("Bearer ")) {
      console.error("AUTH_ERROR: Missing Bearer token");
      return response({ error: "Unauthorized" }, 401);
    }

    const token = authHeader.replace("Bearer ", "");

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: authData, error: authError } =
      await authClient.auth.getUser(token);

    if (authError || !authData.user) {
      console.error("AUTH_ERROR: Invalid login session", authError?.message);
      return response({ error: "Invalid login session" }, 401);
    }

    const db = createClient(supabaseUrl, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const callerId = authData.user.id;

    const { data: caller, error: callerError } = await db
      .from("profiles")
      .select("id, role, is_active")
      .eq("id", callerId)
      .single();

    console.log("CREATE_USER_PROFILE_CHECK", {
      profileFound: !!caller,
      profileError: callerError?.message ?? null,
      isActive: caller?.is_active ?? null,
      role: caller?.role ?? null,
    });

    if (callerError || !caller || !caller.is_active) {
      console.error("PROFILE_DENIED");
      return response({
        error: "Account is inactive or unavailable",
        detail: callerError?.message ?? "Profile missing or inactive",
      }, 403);
    }

    const callerRole = String(caller.role ?? "").trim().toLowerCase();

    if (!["owner", "admin"].includes(callerRole)) {
      console.error("ROLE_DENIED", { role: callerRole });
      return response({
        error: "Permission denied",
        detail: "Only owner or admin can create users",
      }, 403);
    }

    const body = await req.json();

    const fullName = String(body.full_name ?? "").trim();
    const username = String(body.username ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const role = String(body.role ?? "").trim().toLowerCase();
    const ownerKey = String(body.owner_key ?? "");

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

    if (password.length < 8 || password.length > 128) {
      return response({
        error: "Password must be 8–128 characters",
      }, 400);
    }

    if (!["admin", "staff", "owner"].includes(role)) {
      return response({ error: "Invalid role" }, 400);
    }

    if (role === "owner") {
      if (callerRole !== "owner") {
        return response({ error: "Only an Owner can create another Owner" }, 403);
      }
      const configuredKey = Deno.env.get("OWNER_MASTER_KEY") ?? "";
      if (!configuredKey || !ownerKey || !(await constantTimeSecretMatch(ownerKey, configuredKey))) {
        return response({ error: "Owner Key is invalid or not configured" }, 403);
      }
      if (branchIds.length > 0) {
        return response({ error: "Owner accounts do not use branch assignments" }, 400);
      }
    }

    const databaseRole = role === "staff" ? "cashier" : role;

    const { data: existingUsername, error: usernameLookupError } = await db
      .from("profiles")
      .select("id")
      .ilike("username", username)
      .limit(1);

    if (usernameLookupError) {
      console.error("USERNAME_LOOKUP_ERROR", usernameLookupError.message);
      return response({
        error: "Could not verify username availability",
      }, 500);
    }

    if (existingUsername && existingUsername.length > 0) {
      return response({ error: "Username is already in use" }, 409);
    }

    if (callerRole === "owner" && !["admin", "owner"].includes(role)) {
      console.error("OWNER_ROLE_DENIED");
      return response({
        error: "Owners can create Admin or Owner accounts only",
      }, 403);
    }

    if (callerRole === "admin" && role !== "staff") {
      console.error("ADMIN_ROLE_DENIED");
      return response({
        error: "Admins can create Staff only",
      }, 403);
    }

    if (role === "staff" && branchIds.length === 0) {
      return response({
        error: "Please assign at least one branch",
      }, 400);
    }

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    if (role === "staff") {
      if (!branchIds.every((id: string) => uuidPattern.test(id))) {
        return response({ error: "Invalid branch ID" }, 400);
      }

      let branchQuery = db.from("branches")
        .select("id,owner_admin_id")
        .in("id", branchIds)
        .eq("is_active", true);

      if (callerRole === "admin") {
        branchQuery = branchQuery.eq("owner_admin_id", callerId);
      }

      const { data: selectedBranches, error: branchError } = await branchQuery;
      if (branchError || !selectedBranches || selectedBranches.length !== branchIds.length) {
        console.error("BRANCH_VALIDATION_ERROR", {
          error: branchError?.message ?? null,
          requested: branchIds.length,
          found: selectedBranches?.length ?? 0,
        });
        return response({
          error: "One or more selected branches are invalid, inactive, or outside your business",
        }, 400);
      }
    }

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
      console.error("AUTH_CREATE_ERROR", createError?.message);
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

    let assignedBranchIds = branchIds;
    let mainBranch: { id: string; name: string } | null = null;

    if (role === "admin") {
      const { data: createdBranch, error: mainBranchError } = await db
        .from("branches")
        .insert({
          name: "Main Branch",
          address: "",
          phone: "",
          is_active: true,
          owner_admin_id: newUserId,
        })
        .select("id,name")
        .single();

      if (mainBranchError || !createdBranch) {
        throw new Error(mainBranchError?.message || "Could not create Admin Main Branch");
      }
      newBranchId = createdBranch.id;
      mainBranch = createdBranch;
      assignedBranchIds = [createdBranch.id];
    }

    // Admin membership is attached by the database branch-insert trigger.
    // Staff memberships are assigned explicitly here.
    if (role === "staff") {
      const { error: insertMembershipError } = await db
        .from("user_branches")
        .insert(
          assignedBranchIds.map((branchId: string) => ({
            user_id: newUserId,
            branch_id: branchId,
          })),
        );
      if (insertMembershipError) throw new Error(insertMembershipError.message);
    }

    if (role === "admin") {
      const allPermissions = [
        "dashboard.view", "pos.use", "products.view", "products.manage",
        "inventory.view", "inventory.adjust", "inventory.transfer",
        "sales.view", "reports.view", "branches.manage", "staff.manage",
        "settings.manage", "finance.view", "finance.manage",
      ];
      const { error: permissionError } = await db
        .from("user_permissions")
        .insert(allPermissions.map((permission_key: string) => ({
          user_id: newUserId,
          permission_key,
          enabled: true,
          updated_by: callerId,
        })));
      if (permissionError) throw new Error(permissionError.message);
    }

    console.log("CREATE_USER_SUCCESS", {
      userId: newUserId,
      role: databaseRole,
      mainBranchId: newBranchId,
    });

    return response({
      success: true,
      message: role === "admin"
        ? "Admin created with all permissions and a separate Main Branch"
        : "User created successfully",
      user: {
        id: newUserId,
        username,
        full_name: fullName,
        role,
        database_role: databaseRole,
        branch_ids: assignedBranchIds,
        main_branch: mainBranch,
        permissions: role === "admin" ? "all" : undefined,
      },
    });
  } catch (error) {
    console.error(
      "CREATE_USER_ERROR",
      error instanceof Error ? error.message : "Unexpected error",
    );

    if (newUserId) {
      try {
        const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
        const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

        const db = createClient(supabaseUrl, serviceKey, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
          },
        });

        await db.from("user_permissions").delete().eq("user_id", newUserId);
        await db.from("user_branches").delete().eq("user_id", newUserId);
        if (newBranchId) await db.from("branches").delete().eq("id", newBranchId);
        await db.from("profiles").delete().eq("id", newUserId);
        await db.auth.admin.deleteUser(newUserId);
      } catch (cleanupError) {
        console.error("CLEANUP_ERROR", cleanupError);
      }
    }

    const message = error instanceof Error
      ? error.message
      : "Unexpected error";

    return response({ error: message }, 400);
  }
});
