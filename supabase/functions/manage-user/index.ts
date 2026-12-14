import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) return reply({ error: "Server configuration missing" }, 500);

    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return reply({ error: "Unauthorized" }, 401);
    const token = authHeader.slice(7);
    const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authResult, error: authError } = await auth.auth.getUser(token);
    if (authError || !authResult.user) return reply({ error: "Invalid session" }, 401);

    const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const callerId = authResult.user.id;
    const { data: caller, error: callerError } = await db.from("profiles")
      .select("id,role,is_active").eq("id", callerId).single();
    if (callerError || !caller?.is_active || !["owner", "admin"].includes(caller.role)) {
      return reply({ error: "Permission denied" }, 403);
    }

    const body = await req.json();
    const action = String(body.action || "");
    const targetId = String(body.user_id || "");
    if (!targetId) return reply({ error: "user_id is required" }, 400);
    if (targetId === callerId) return reply({ error: "You cannot modify your own account here" }, 403);

    const { data: target, error: targetError } = await db.from("profiles")
      .select("id,role,username,is_active").eq("id", targetId).single();
    if (targetError || !target) return reply({ error: "User not found" }, 404);
    if (target.role === "owner") return reply({ error: "Owner account cannot be managed here" }, 403);
    if (caller.role === "owner" && target.role !== "admin") {
      return reply({ error: "Owners can manage Admin accounts only. Staff is managed by its Admin." }, 403);
    }
    if (caller.role === "admin" && target.role !== "cashier") {
      return reply({ error: "Admins can manage Staff accounts only" }, 403);
    }

    // Admins may manage only Staff whose assigned branches are owned by this Admin.
    if (caller.role === "admin") {
      const { data: theirs, error: theirsError } = await db
        .from("user_branches")
        .select("branch_id,branches!inner(owner_admin_id)")
        .eq("user_id", targetId);
      if (theirsError) return reply({ error: "Could not verify branch ownership" }, 500);
      if (!(theirs || []).length || (theirs || []).some((x: any) =>
        !x.branches || x.branches.owner_admin_id !== callerId
      )) {
        return reply({ error: "User is outside your managed business branches" }, 403);
      }
    }

    if (action === "set_active") {
      if (typeof body.is_active !== "boolean") return reply({ error: "is_active must be boolean" }, 400);
      const { error } = await db.from("profiles").update({ is_active: body.is_active }).eq("id", targetId);
      if (error) throw error;
      return reply({ success: true, message: body.is_active ? "User activated" : "User deactivated" });
    }

    if (action === "reset_password") {
      const password = String(body.password || "");
      if (password.length < 8) return reply({ error: "Password must be at least 8 characters" }, 400);
      const { error } = await db.auth.admin.updateUserById(targetId, { password });
      if (error) throw error;
      return reply({ success: true, message: "Password reset successfully" });
    }

    if (action === "delete") {
      // Remove dependent permission and branch-membership rows before deleting the profile.
      // Keep each failure explicit so the client can show the actual database reason.
      const { error: permissionsError } = await db
        .from("user_permissions")
        .delete()
        .eq("user_id", targetId);
      if (permissionsError) {
        console.error("DELETE_USER_PERMISSIONS_ERROR", permissionsError);
        return reply({ error: "Could not remove user permissions: " + permissionsError.message }, 409);
      }

      const { error: membershipsError } = await db
        .from("user_branches")
        .delete()
        .eq("user_id", targetId);
      if (membershipsError) {
        console.error("DELETE_USER_BRANCHES_ERROR", membershipsError);
        return reply({ error: "Could not remove user branch memberships: " + membershipsError.message }, 409);
      }

      const { error: profileError } = await db
        .from("profiles")
        .delete()
        .eq("id", targetId);
      if (profileError) {
        console.error("DELETE_USER_PROFILE_ERROR", profileError);
        return reply({ error: "Could not delete user profile: " + profileError.message }, 409);
      }

      const { error: authDeleteError } = await db.auth.admin.deleteUser(targetId);
      if (authDeleteError) {
        console.error("DELETE_USER_AUTH_ERROR", authDeleteError);
        return reply({ error: "Profile removed, but Auth account deletion failed: " + authDeleteError.message }, 409);
      }

      console.log("DELETE_USER_SUCCESS", { targetId, role: target.role });
      return reply({ success: true, message: "User deleted" });
    }

    if (action === "update") {
      const fullName = String(body.full_name || "").trim();
      const username = String(body.username || "").trim().toLowerCase();
      const branchIds = Array.isArray(body.branch_ids) ? [...new Set(body.branch_ids.map(String))] : null;
      if (fullName.length < 2 || fullName.length > 100) return reply({ error: "Full name must be 2–100 characters" }, 400);
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) return reply({ error: "Invalid username" }, 400);
      if (caller.role === "admin" && target.role !== "cashier") return reply({ error: "Admins can edit Staff only" }, 403);

      const { data: duplicate, error: duplicateError } = await db.from("profiles").select("id")
        .ilike("username", username).neq("id", targetId).limit(1);
      if (duplicateError) throw duplicateError;
      if (duplicate?.length) return reply({ error: "Username is already in use" }, 409);

      if (branchIds) {
        if (!branchIds.length) return reply({ error: "Assign at least one branch" }, 400);
        const { data: activeBranches, error: branchError } = await db.from("branches")
          .select("id").in("id", branchIds).eq("is_active", true);
        if (branchError || activeBranches?.length !== branchIds.length) return reply({ error: "Invalid or inactive branch" }, 400);
        if (caller.role === "admin") {
          const { data: ownedBranches, error: ownedError } = await db.from("branches")
            .select("id").in("id", branchIds).eq("owner_admin_id", callerId).eq("is_active", true);
          if (ownedError) throw ownedError;
          const allowed = new Set((ownedBranches || []).map(x => x.id));
          if (branchIds.some(id => !allowed.has(id))) return reply({ error: "Cannot assign user outside your business branches" }, 403);
        }
      }

      const internalEmail = `${username}@login.yukkpos.invalid`;
      const { error: authUpdateError } = await db.auth.admin.updateUserById(targetId, { email: internalEmail, email_confirm: true });
      if (authUpdateError) throw authUpdateError;
      const { error: profileUpdateError } = await db.from("profiles").update({ full_name: fullName, username }).eq("id", targetId);
      if (profileUpdateError) throw profileUpdateError;
      if (branchIds) {
        const { error: removeError } = await db.from("user_branches").delete().eq("user_id", targetId);
        if (removeError) throw removeError;
        const { error: addError } = await db.from("user_branches").insert(branchIds.map(branch_id => ({ user_id: targetId, branch_id })));
        if (addError) throw addError;
      }
      return reply({ success: true, message: "User updated" });
    }

    return reply({ error: "Unsupported action" }, 400);
  } catch (error) {
    console.error("manage-user error", error);
    return reply({ error: error instanceof Error ? error.message : "Unexpected server error" }, 400);
  }
});
