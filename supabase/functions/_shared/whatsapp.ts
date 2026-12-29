// WhatsApp Business Platform (Cloud API) client: message builders, sender, webhook parser.
// Docs: https://developers.facebook.com/docs/whatsapp/cloud-api
import { clip, hmacSha256Hex, safeEqual } from "./util.ts";

export type Button = { id: string; title: string };
export type ListRow = { id: string; title: string; description?: string };
export type ListSection = { title?: string; rows: ListRow[] };
export type TemplateButton =
  | { type: "url"; index: number; text: string }
  | { type: "quick_reply"; index: number; payload: string };
export type Extras = { header?: string; footer?: string };

/** Everything the app sends to patients goes through this interface (easy to fake in tests). */
export interface Messenger {
  text(to: string, body: string): Promise<string | null>;
  buttons(to: string, body: string, buttons: Button[], extras?: Extras): Promise<string | null>;
  list(to: string, body: string, buttonLabel: string, sections: ListSection[], extras?: Extras): Promise<string | null>;
  cta(to: string, body: string, displayText: string, url: string, extras?: Extras): Promise<string | null>;
  template(to: string, name: string, lang: string, bodyParams: string[], buttons?: TemplateButton[]): Promise<string | null>;
}

// Meta limits (characters)
export const LIMITS = {
  text: 4096, body: 1024, header: 60, footer: 60, buttonTitle: 20, buttons: 3,
  listButton: 20, rowTitle: 24, rowDesc: 72, sectionTitle: 24, rows: 10, ctaText: 20, id: 200,
};

type Payload = Record<string, unknown>;

const extras = (e?: Extras) => ({
  ...(e?.header ? { header: { type: "text", text: clip(e.header, LIMITS.header) } } : {}),
  ...(e?.footer ? { footer: { text: clip(e.footer, LIMITS.footer) } } : {}),
});

export const build = {
  text(to: string, body: string): Payload {
    return { messaging_product: "whatsapp", to, type: "text", text: { body: clip(body, LIMITS.text), preview_url: true } };
  },
  buttons(to: string, body: string, buttons: Button[], e?: Extras): Payload {
    if (buttons.length < 1 || buttons.length > LIMITS.buttons) throw new Error(`buttons: need 1-3, got ${buttons.length}`);
    return {
      messaging_product: "whatsapp", to, type: "interactive",
      interactive: {
        type: "button", ...extras(e), body: { text: clip(body, LIMITS.body) },
        action: { buttons: buttons.map((b) => ({ type: "reply", reply: { id: b.id.slice(0, LIMITS.id), title: clip(b.title, LIMITS.buttonTitle) } })) },
      },
    };
  },
  list(to: string, body: string, buttonLabel: string, sections: ListSection[], e?: Extras): Payload {
    const total = sections.reduce((n, s) => n + s.rows.length, 0);
    if (total < 1 || total > LIMITS.rows) throw new Error(`list: need 1-10 rows, got ${total}`);
    return {
      messaging_product: "whatsapp", to, type: "interactive",
      interactive: {
        type: "list", ...extras(e), body: { text: clip(body, LIMITS.body) },
        action: {
          button: clip(buttonLabel, LIMITS.listButton),
          sections: sections.map((s) => ({
            ...(s.title ? { title: clip(s.title, LIMITS.sectionTitle) } : {}),
            rows: s.rows.map((r) => ({
              id: r.id.slice(0, LIMITS.id),
              title: clip(r.title, LIMITS.rowTitle),
              ...(r.description ? { description: clip(r.description, LIMITS.rowDesc) } : {}),
            })),
          })),
        },
      },
    };
  },
  cta(to: string, body: string, displayText: string, url: string, e?: Extras): Payload {
    return {
      messaging_product: "whatsapp", to, type: "interactive",
      interactive: {
        type: "cta_url", ...extras(e), body: { text: clip(body, LIMITS.body) },
        action: { name: "cta_url", parameters: { display_text: clip(displayText, LIMITS.ctaText), url } },
      },
    };
  },
  template(to: string, name: string, lang: string, bodyParams: string[], buttons: TemplateButton[] = []): Payload {
    const components: Payload[] = [];
    if (bodyParams.length) components.push({ type: "body", parameters: bodyParams.map((text) => ({ type: "text", text })) });
    for (const b of buttons) {
      components.push(b.type === "url"
        ? { type: "button", sub_type: "url", index: String(b.index), parameters: [{ type: "text", text: b.text }] }
        : { type: "button", sub_type: "quick_reply", index: String(b.index), parameters: [{ type: "payload", payload: b.payload }] });
    }
    return { messaging_product: "whatsapp", to, type: "template", template: { name, language: { code: lang }, components } };
  },
};

export type SendLog = (entry: { to: string; kind: string; payload: Payload; messageId: string | null; error?: string }) => Promise<void>;

export interface WhatsAppConfig { token: string; phoneNumberId: string; graphVersion: string }

export class WhatsAppClient implements Messenger {
  constructor(private cfg: WhatsAppConfig, private log?: SendLog, private fetchFn: typeof fetch = fetch) {}

  private get base() { return `https://graph.facebook.com/${this.cfg.graphVersion}`; }

  async send(kind: string, payload: Payload): Promise<string | null> {
    const to = String(payload.to);
    try {
      const res = await this.fetchFn(`${this.base}/${this.cfg.phoneNumberId}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.cfg.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = (json as { error?: { message?: string; code?: number } }).error;
        throw new Error(`WhatsApp ${res.status}: ${err?.message ?? "unknown error"} (code ${err?.code ?? "?"})`);
      }
      const id = (json as { messages?: { id: string }[] }).messages?.[0]?.id ?? null;
      await this.log?.({ to, kind, payload, messageId: id });
      return id;
    } catch (e) {
      await this.log?.({ to, kind, payload, messageId: null, error: (e as Error).message });
      throw e;
    }
  }

  text(to: string, body: string) { return this.send("text", build.text(to, body)); }
  buttons(to: string, body: string, b: Button[], e?: Extras) { return this.send("buttons", build.buttons(to, body, b, e)); }
  list(to: string, body: string, label: string, s: ListSection[], e?: Extras) { return this.send("list", build.list(to, body, label, s, e)); }
  cta(to: string, body: string, text: string, url: string, e?: Extras) { return this.send("cta", build.cta(to, body, text, url, e)); }
  template(to: string, name: string, lang: string, params: string[], buttons?: TemplateButton[]) {
    return this.send(`template:${name}`, build.template(to, name, lang, params, buttons));
  }

  /** Blue ticks + typing indicator while the bot works. Best effort. */
  async markRead(messageId: string): Promise<void> {
    await this.fetchFn(`${this.base}/${this.cfg.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: messageId, typing_indicator: { type: "text" } }),
    }).catch(() => undefined);
  }

  /** Download media a patient sent (reports / old prescriptions). */
  async downloadMedia(mediaId: string): Promise<{ bytes: Uint8Array; mime: string; size: number }> {
    const auth = { Authorization: `Bearer ${this.cfg.token}` };
    const infoRes = await this.fetchFn(`${this.base}/${mediaId}`, { headers: auth });
    if (!infoRes.ok) throw new Error(`media info ${infoRes.status}`);
    const info = await infoRes.json() as { url: string; mime_type: string; file_size: number };
    const fileRes = await this.fetchFn(info.url, { headers: auth });
    if (!fileRes.ok) throw new Error(`media download ${fileRes.status}`);
    const bytes = new Uint8Array(await fileRes.arrayBuffer());
    return { bytes, mime: info.mime_type, size: info.file_size ?? bytes.byteLength };
  }
}

// ---------------------------------------------------------------- inbound webhooks

export type Inbound = {
  id: string;
  waId: string;
  profileName?: string;
  timestamp: number;
  type: "text" | "reply" | "media" | "unsupported";
  text?: string;
  reply?: { id: string; title: string };
  media?: { id: string; mime: string; filename?: string; kind: "image" | "document" | "audio" };
};

export type StatusUpdate = { id: string; status: string; recipient: string; error?: string };

// deno-lint-ignore no-explicit-any
type Any = any;

export function parseWebhook(body: Any): { inbound: Inbound[]; statuses: StatusUpdate[] } {
  const inbound: Inbound[] = [];
  const statuses: StatusUpdate[] = [];
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const v = change?.value ?? {};
      const names = new Map<string, string>((v.contacts ?? []).map((c: Any) => [c.wa_id, c.profile?.name]));
      for (const m of v.messages ?? []) {
        const base = { id: m.id, waId: m.from, profileName: names.get(m.from), timestamp: Number(m.timestamp) || 0 };
        if (m.type === "text") inbound.push({ ...base, type: "text", text: String(m.text?.body ?? "") });
        else if (m.type === "interactive") {
          const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
          inbound.push(r ? { ...base, type: "reply", reply: { id: r.id, title: r.title } } : { ...base, type: "unsupported" });
        } else if (m.type === "button") {
          // quick-reply button on a template message
          inbound.push({ ...base, type: "reply", reply: { id: m.button?.payload ?? "", title: m.button?.text ?? "" } });
        } else if (m.type === "image" || m.type === "document" || m.type === "audio") {
          const md = m[m.type];
          inbound.push({ ...base, type: "media", media: { id: md.id, mime: md.mime_type, filename: md.filename, kind: m.type } });
        } else inbound.push({ ...base, type: "unsupported" });
      }
      for (const s of v.statuses ?? []) {
        statuses.push({ id: s.id, status: s.status, recipient: s.recipient_id, error: s.errors?.[0]?.title });
      }
    }
  }
  return { inbound, statuses };
}

/** Verify Meta's X-Hub-Signature-256 header against the raw request body. */
export async function verifyMetaSignature(raw: Uint8Array, header: string | null, appSecret: string): Promise<boolean> {
  if (!header?.startsWith("sha256=") || !appSecret) return false;
  const expected = await hmacSha256Hex(appSecret, raw);
  return safeEqual(header.slice(7), expected);
}

/** wa.me deep link that opens a chat with pre-filled text (used for the pharmacy handoff). */
export function waMeLink(number: string, text: string): string {
  return `https://wa.me/${number.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}
