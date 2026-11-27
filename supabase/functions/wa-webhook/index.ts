// WhatsApp Cloud API webhook: GET = Meta verification handshake, POST = incoming messages & delivery statuses.
// Configure in Meta App → WhatsApp → Configuration: callback URL = <project>/functions/v1/wa-webhook,
// verify token = WHATSAPP_VERIFY_TOKEN, subscribe to the "messages" field.
import { handleInbound } from "../_shared/bot/engine.ts";
import { background, buildDeps, env, json } from "../_shared/deps.ts";
import { t } from "../_shared/i18n.ts";
import { parseWebhook, verifyMetaSignature } from "../_shared/whatsapp.ts";

Deno.serve(async (req) => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === env("WHATSAPP_VERIFY_TOKEN");
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 }) : new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const raw = new Uint8Array(await req.arrayBuffer());
  if (!(await verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), env("WHATSAPP_APP_SECRET")))) {
    return new Response("invalid signature", { status: 401 });
  }

  let body: unknown;
  try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { return new Response("bad json", { status: 400 }); }
  const { inbound, statuses } = parseWebhook(body);
  const deps = buildDeps();

  // Acknowledge immediately (Meta retries slow webhooks); do the work in the background.
  await background((async () => {
    for (const s of statuses) await deps.repo.updateStatus(s.id, s.status, s.error);
    for (const msg of inbound) {
      if (!(await deps.repo.claimInbound(msg.id, msg.waId, msg.type, { text: msg.text, reply: msg.reply, media: msg.media }))) continue;
      deps.wa.markRead(msg.id);
      try {
        await handleInbound(deps, msg);
      } catch (e) {
        console.error(JSON.stringify({ msg: "bot error", waId: msg.waId, error: String((e as Error)?.stack ?? e) }));
        const contact = await deps.repo.upsertContact(msg.waId).catch(() => null);
        await deps.wa.text(msg.waId, t(contact?.lang ?? "kn", "error")).catch(() => undefined);
      }
    }
  })());

  return json({ ok: true });
});
