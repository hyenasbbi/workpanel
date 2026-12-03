// Crea y edita vendedores. Solo lo puede usar un admin activo.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const service = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: { user } } = await service.auth.getUser(jwt);
    if (!user) return json({ error: "NO_AUTH" }, 401);
    const { data: me } = await service.from("profiles").select("role,active").eq("id", user.id).single();
    if (!me || me.role !== "admin" || !me.active) return json({ error: "NOT_ADMIN" }, 403);

    const body = await req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const name = String(body.name || "").trim();
    const password = body.password ? String(body.password) : "";

    if (body.action === "create") {
      if (!email || !name || password.length < 6) return json({ error: "BAD_INPUT" }, 400);
      const { data, error } = await service.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { name },
      });
      if (error) return json({ error: error.message.includes("already") ? "EMAIL_USED" : error.message }, 400);
      await service.from("profiles").update({ name, email, role: "vendedor" }).eq("id", data.user.id);
      return json({ id: data.user.id });
    }

    if (body.action === "update") {
      const id = String(body.id || "");
      if (!id || !email || !name) return json({ error: "BAD_INPUT" }, 400);
      if (id === user.id && body.active === false) return json({ error: "SELF_DISABLE" }, 400);
      const attrs: Record<string, unknown> = { email, user_metadata: { name } };
      if (password) {
        if (password.length < 6) return json({ error: "BAD_INPUT" }, 400);
        attrs.password = password;
      }
      if (typeof body.active === "boolean") attrs.ban_duration = body.active ? "none" : "876000h";
      const { error } = await service.auth.admin.updateUserById(id, attrs);
      if (error) return json({ error: error.message.includes("already") ? "EMAIL_USED" : error.message }, 400);
      const upd: Record<string, unknown> = { name, email };
      if (typeof body.active === "boolean") upd.active = body.active;
      await service.from("profiles").update(upd).eq("id", id);
      return json({ ok: true });
    }

    return json({ error: "BAD_ACTION" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
