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
    if (caller.role === "admin" && target.role !== "cashier") {
      return reply({ error: "Admins can manage Staff accounts only" }, 403);
    }

    // Admins are restricted to users whose every assigned branch belongs to the caller.
    if (caller.role === "admin") {
      const [{ data: mine, error: mineError }, { data: theirs, error: theirsError }] = await Promise.all([
        db.from("user_branches").select("branch_id").eq("user_id", callerId),
        db.from("user_branches").select("branch_id").eq("user_id", targetId),
      ]);
      if (mineError || theirsError) return reply({ error: "Could not verify branch access" }, 500);
      const allowed = new Set((mine || []).map(x => x.branch_id));
      if (!(theirs || []).length || (theirs || []).some(x => !allowed.has(x.branch_id))) {
        return reply({ error: "User is outside your assigned branches" }, 403);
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
      // Remove memberships/profile before deleting the Auth user.
      const { error: membershipsError } = await db.from("user_branches").delete().eq("user_id", targetId);
      if (membershipsError) throw membershipsError;
      const { error: profileError } = await db.from("profiles").delete().eq("id", targetId);
      if (profileError) throw profileError;
      const { error: authDeleteError } = await db.auth.admin.deleteUser(targetId);
      if (authDeleteError) throw authDeleteError;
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
          const { data: mine, error: mineError } = await db.from("user_branches").select("branch_id").eq("user_id", callerId);
          if (mineError) throw mineError;
          const allowed = new Set((mine || []).map(x => x.branch_id));
          if (branchIds.some(id => !allowed.has(id))) return reply({ error: "Cannot assign user outside your branches" }, 403);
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
