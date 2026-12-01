// Edge Function `orvan-owner` as deployed: one-time owner claim.
// The caller must be signed in (email/password). The setup key is checked against a bcrypt hash in public.owner_setup
// (service-role only), must match the configured owner email, locks for 15 minutes after 5 bad tries, and works once.
import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let body: any; try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u, error: ue } = await admin.auth.getUser(token);
  if (ue || !u?.user?.email) return json({ error: "unauthorized" }, 401);
  if (body.action === "claim") {
    const key = String(body.key ?? "").trim().toUpperCase();
    if (key.length < 8 || key.length > 64) return json({ error: "bad_key" }, 400);
    const { data, error } = await admin.rpc("consume_owner_key", { p_key: key, p_email: u.user.email });
    if (error) return json({ error: "server" }, 500);
    if (data === "locked") return json({ error: "locked" }, 429);
    if (data === "used") return json({ error: "used" }, 409);
    if (data !== "ok") return json({ error: "bad" }, 403);
    const { error: pe } = await admin.from("profiles").upsert({ id: u.user.id, name: "Owner", role: "owner" }, { onConflict: "id" });
    return pe ? json({ error: "profile" }, 500) : json({ ok: true });
  }
  return json({ error: "action" }, 400);
});
