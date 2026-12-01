// Edge Function `orvan-auth` as deployed. Creates phone-based accounts (email = <phone>@users.orvan.app, auto-confirmed)
// and lets an owner reset a customer's secret. Uses the service role key from the function environment only.
import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const PHONE = /^07[789]\d{7}$/;
const emailOf = (phone: string) => `${phone}@users.orvan.app`;
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let body: any; try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
  const phone = String(body.phone ?? "").replace(/\D/g, ""); const secret = String(body.secret ?? "");
  if (!PHONE.test(phone)) return json({ error: "bad_phone" }, 400);
  if (secret.length < 6 || secret.length > 128) return json({ error: "bad_secret" }, 400);
  if (body.action === "signup") {
    const name = String(body.name ?? "").trim().slice(0, 80); if (name.length < 2) return json({ error: "bad_name" }, 400);
    const { data, error } = await admin.auth.admin.createUser({ email: emailOf(phone), password: secret, email_confirm: true, user_metadata: { name, phone, contact_email: String(body.email ?? "").slice(0, 120) } });
    if (error) { const dup = /already|registered|exists/i.test(error.message); return json({ error: dup ? "exists" : "create_failed" }, dup ? 409 : 400); }
    return json({ ok: true, id: data.user?.id });
  }
  if (body.action === "reset") {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: u } = await admin.auth.getUser(token); if (!u?.user) return json({ error: "unauthorized" }, 401);
    const { data: p } = await admin.from("profiles").select("role").eq("id", u.user.id).maybeSingle(); if (p?.role !== "owner") return json({ error: "forbidden" }, 403);
    const { data: t } = await admin.from("profiles").select("id").eq("phone", phone).maybeSingle(); if (!t) return json({ error: "not_found" }, 404);
    const { error } = await admin.auth.admin.updateUserById(t.id, { password: secret });
    return error ? json({ error: "reset_failed" }, 400) : json({ ok: true });
  }
  return json({ error: "action" }, 400);
});
