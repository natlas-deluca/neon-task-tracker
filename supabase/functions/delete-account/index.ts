import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers":
          "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      },
    });
  }

  if (req.method !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json(500, { error: "Supabase environment not configured" });
  }

  // Prefer gateway-provided verified claims.
  // This requires "Verify JWT" to remain enabled for the function.
  let userId = "";
  const claimsHeader = req.headers.get("x-jwt-claims");
  if (claimsHeader) {
    try {
      const claims = JSON.parse(claimsHeader);
      userId = claims?.sub || "";
    } catch {
      // fall through
    }
  }

  // Fallback: decode bearer token payload to get sub.
  if (!userId) {
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return json(401, { error: "Missing bearer token" });
    }
    const accessToken = authHeader.replace("Bearer ", "");
    try {
      const parts = accessToken.split(".");
      if (parts.length < 2) throw new Error("Malformed JWT");
      const payload = JSON.parse(atob(parts[1]));
      userId = payload?.sub || "";
    } catch {
      return json(401, { error: "Invalid JWT" });
    }
  }

  if (!userId) {
    return json(401, { error: "Missing user id in token claims" });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(userId);
  if (deleteError) {
    return json(500, { error: deleteError.message || "Failed to delete user" });
  }

  return json(200, { ok: true });
});
