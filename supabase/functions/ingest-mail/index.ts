// Recibe los mails que manda el script de Gmail de cada vendedor.
// Se autentica con el "token de mails" personal del vendedor (no con login).
//   POST { token, action: "rules" }               -> { matches: [...] }
//   POST { token, action: "ingest", mails: [...] } -> { inserted: n }
import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST_ONLY" }, 405);
  try {
    const service = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = await req.json();
    const token = String(body.token || "");
    if (token.length < 20) return json({ error: "BAD_TOKEN" }, 401);

    const { data: seller } = await service.from("profiles").select("id,active").eq("ingest_token", token).maybeSingle();
    if (!seller || !seller.active) return json({ error: "BAD_TOKEN" }, 401);

    if (body.action === "rules") {
      const { data } = await service.from("mail_rules").select("match").eq("seller_id", seller.id);
      return json({ matches: (data || []).map((r) => r.match) });
    }

    if (body.action === "ingest") {
      const mails = Array.isArray(body.mails) ? body.mails.slice(0, 200) : [];
      if (!mails.length) return json({ inserted: 0 });
      const rows = mails.map((m: Record<string, unknown>) => ({
        seller_id: seller.id,
        gmail_id: clip(m.gmail_id, 100),
        from_email: clip(m.from_email, 200).toLowerCase(),
        from_name: clip(m.from_name, 200),
        subject: clip(m.subject, 300),
        snippet: clip(m.snippet, 600),
        received_at: m.received_at ? new Date(String(m.received_at)).toISOString() : new Date().toISOString(),
      })).filter((r: { gmail_id: string }) => r.gmail_id);
      const { data, error } = await service.from("mails")
        .upsert(rows, { onConflict: "seller_id,gmail_id", ignoreDuplicates: true }).select("id");
      if (error) return json({ error: error.message }, 500);
      return json({ inserted: data?.length ?? 0 });
    }

    return json({ error: "BAD_ACTION" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
