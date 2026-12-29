import { describe, expect, it } from "vitest";
import { meetSuffix, oneLine, sendConfirmation } from "../../functions/_shared/notifier.ts";
import { PhonePe, verifyPhonePeWebhook } from "../../functions/_shared/phonepe.ts";
import { pickReminder } from "../../functions/_shared/scheduler.ts";
import { fmtTime, inServiceWindow, localDay } from "../../functions/_shared/time.ts";
import { hmacSha256Hex, sha256Hex } from "../../functions/_shared/util.ts";
import { build, parseWebhook, verifyMetaSignature, waMeLink } from "../../functions/_shared/whatsapp.ts";
import type { AppointmentView } from "../../functions/_shared/types.ts";
import { makeDeps } from "./fakes.ts";

describe("WhatsApp message builders", () => {
  it("enforces Meta's limits", () => {
    expect(() => build.buttons("1", "b", [1, 2, 3, 4].map((i) => ({ id: `${i}`, title: "x" })))).toThrow(/1-3/);
    expect(() => build.list("1", "b", "L", [{ rows: Array.from({ length: 11 }, (_, i) => ({ id: `${i}`, title: "x" })) }])).toThrow(/1-10/);
    const p = build.list("1", "b", "A very long button label here", [{ rows: [{ id: "a", title: "A row title that is far too long", description: "d".repeat(100) }] }]) as any;
    expect([...p.interactive.action.button].length).toBe(20);
    expect([...p.interactive.action.sections[0].rows[0].title].length).toBe(24);
    expect(p.interactive.action.sections[0].rows[0].description.length).toBe(72);
  });

  it("builds template components with URL and quick-reply buttons", () => {
    const p = build.template("91", "appointment_confirmed", "kn", ["A1001"], [
      { type: "url", index: 0, text: "abc-defg-hij" }, { type: "quick_reply", index: 1, payload: "fbs:x" },
    ]) as any;
    expect(p.template.language.code).toBe("kn");
    expect(p.template.components[1]).toEqual({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "abc-defg-hij" }] });
    expect(p.template.components[2].parameters[0]).toEqual({ type: "payload", payload: "fbs:x" });
  });

  it("builds wa.me links with encoded text", () => {
    expect(waMeLink("+91 98765 43210", "Rx RX1001 & more")).toBe("https://wa.me/919876543210?text=Rx%20RX1001%20%26%20more");
  });
});

describe("webhook parsing", () => {
  it("normalises text, list replies, template buttons, media and statuses", () => {
    const body = { entry: [{ changes: [{ value: {
      contacts: [{ wa_id: "9198", profile: { name: "Geetha" } }],
      messages: [
        { from: "9198", id: "a", timestamp: "1", type: "text", text: { body: "hi" } },
        { from: "9198", id: "b", timestamp: "2", type: "interactive", interactive: { type: "list_reply", list_reply: { id: "sp:1", title: "Skin" } } },
        { from: "9198", id: "c", timestamp: "3", type: "button", button: { payload: "fbs:9", text: "Give feedback" } },
        { from: "9198", id: "d", timestamp: "4", type: "document", document: { id: "m1", mime_type: "application/pdf", filename: "report.pdf" } },
        { from: "9198", id: "e", timestamp: "5", type: "sticker", sticker: {} },
      ],
      statuses: [{ id: "wamid.1", status: "failed", recipient_id: "9198", errors: [{ title: "Re-engagement message" }] }],
    } }] }] };
    const { inbound, statuses } = parseWebhook(body);
    expect(inbound.map((m) => m.type)).toEqual(["text", "reply", "reply", "media", "unsupported"]);
    expect(inbound[0]).toMatchObject({ waId: "9198", profileName: "Geetha", text: "hi" });
    expect(inbound[1].reply).toEqual({ id: "sp:1", title: "Skin" });
    expect(inbound[2].reply?.id).toBe("fbs:9");
    expect(inbound[3].media).toMatchObject({ id: "m1", kind: "document", filename: "report.pdf" });
    expect(statuses[0]).toEqual({ id: "wamid.1", status: "failed", recipient: "9198", error: "Re-engagement message" });
  });
});

describe("signatures", () => {
  it("verifies Meta's X-Hub-Signature-256", async () => {
    const raw = new TextEncoder().encode('{"entry":[{"x":"ಕನ್ನಡ"}]}');
    const sig = "sha256=" + await hmacSha256Hex("app-secret", raw);
    expect(await verifyMetaSignature(raw, sig, "app-secret")).toBe(true);
    expect(await verifyMetaSignature(raw, sig, "wrong")).toBe(false);
    expect(await verifyMetaSignature(raw, null, "app-secret")).toBe(false);
  });

  it("verifies PhonePe v2 SHA-256 Authorization header", async () => {
    const auth = await sha256Hex("clinic_hook:s3cr3t");
    expect(await verifyPhonePeWebhook(auth, "clinic_hook", "s3cr3t")).toBe(true);
    expect(await verifyPhonePeWebhook(auth.toUpperCase(), "clinic_hook", "s3cr3t")).toBe(true);
    expect(await verifyPhonePeWebhook(auth, "clinic_hook", "wrong")).toBe(false);
    expect(await verifyPhonePeWebhook(null, "clinic_hook", "s3cr3t")).toBe(false);
  });

  it("caches PhonePe OAuth token and creates Payment Links", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith("/v1/oauth/token")) {
        return new Response(JSON.stringify({ access_token: "tok_123", expires_at: 2_000_000_000 }), { status: 200 });
      }
      if (url.endsWith("/paylinks/v1/pay")) {
        return new Response(JSON.stringify({ orderId: "OMO123", state: "ACTIVE", paylinkUrl: "https://phon.pe/test123" }), { status: 200 });
      }
      if (url.includes("/paylinks/v1/A1001-xyz/status")) {
        return new Response(JSON.stringify({ state: "COMPLETED", amount: 30000 }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };
    const pp = new PhonePe({
      env: "sandbox", clientId: "cid", clientSecret: "csec", clientVersion: "1",
      webhookUsername: "u", webhookPassword: "p",
    }, mockFetch, () => 1_700_000_000_000);

    const r1 = await pp.createLink({
      amountInr: 300, referenceId: "A1001-xyz", description: "Consultation A1001",
      customerName: "Geetha", customerContact: "+919876543210",
      expireBy: new Date(1_700_000_000_000 + 16 * 60_000),
      notes: { appointment_id: "appt-1" },
    });
    const r2 = await pp.createLink({
      amountInr: 400, referenceId: "A1002-xyz", description: "Consultation A1002",
      customerName: "Geetha", customerContact: "+919876543210",
      expireBy: new Date(1_700_000_000_000 + 60_000),
      notes: {},
    });

    expect(r1).toEqual({ id: "A1001-xyz", url: "https://phon.pe/test123" });
    expect(r2.id).toBe("A1002-xyz");
    expect(calls.filter((c) => c.url.endsWith("/v1/oauth/token"))).toHaveLength(1);
    const pay1 = JSON.parse(String(calls[1].init?.body));
    const pay2 = JSON.parse(String(calls[2].init?.body));
    expect(pay1).toMatchObject({
      merchantOrderId: "A1001-xyz", amount: 30000, description: "Consultation A1001",
      paymentFlow: {
        type: "PAYLINK", customerDetails: { name: "Geetha", phoneNumber: "+919876543210" },
        notificationChannels: { SMS: false, EMAIL: false }, expireAt: 1_700_000_000_000 + 16 * 60_000,
      },
      metaInfo: { udf1: "appointment_id:appt-1" },
    });
    expect(pay2.paymentFlow.expireAt).toBe(1_700_000_060_000);
    expect((await pp.getOrderStatus("A1001-xyz")).state).toBe("COMPLETED");
    expect((calls[1].init?.headers as Record<string, string>).Authorization).toBe("O-Bearer tok_123");
  });
});

describe("time", () => {
  it("formats in clinic time and tracks the 24h service window", () => {
    const now = new Date("2026-11-30T18:45:00Z");   // 00:15 IST next day
    expect(localDay(now)).toBe("2026-12-01");
    expect(fmtTime("2026-12-01T04:30:00Z", "en").toLowerCase()).toMatch(/^10:00\s?am$/);
    expect(inServiceWindow("2026-11-30T00:00:00Z", now)).toBe(true);
    expect(inServiceWindow("2026-11-29T18:00:00Z", now)).toBe(false);
    expect(inServiceWindow(null, now)).toBe(false);
  });
});

describe("reminders", () => {
  const slot = "2026-12-01T05:00:00Z";
  const base = { slot_start: slot, confirmed_at: "2026-11-29T05:00:00Z", reminders_sent: [] as number[] };
  const at = (minsBefore: number) => new Date(Date.parse(slot) - minsBefore * 60_000);

  it("sends the 60-minute reminder, then the 15-minute one", () => {
    expect(pickReminder(base, [60, 15], at(90))).toEqual({ send: null, mark: [] });
    expect(pickReminder(base, [60, 15], at(58))).toEqual({ send: 60, mark: [60] });
    expect(pickReminder({ ...base, reminders_sent: [60] }, [60, 15], at(14))).toEqual({ send: 15, mark: [15] });
  });

  it("never sends a 60-minute reminder after the 15-minute one", () => {
    expect(pickReminder(base, [60, 15], at(10))).toEqual({ send: 15, mark: [15, 60] });
  });

  it("skips reminders for last-minute bookings", () => {
    expect(pickReminder({ ...base, confirmed_at: new Date(at(40)).toISOString() }, [60, 15], at(39))).toEqual({ send: null, mark: [60] });
  });
});

describe("notifications", () => {
  const appt = (lastInbound: string | null): AppointmentView => ({
    id: "a1", code: "A1001", contact_id: "c1", patient_id: "p1", doctor_id: "d1", slot_start: "2026-12-01T04:30:00Z", slot_end: "2026-12-01T04:45:00Z",
    status: "confirmed", hold_expires_at: null, confirmed_at: null, fee_inr: 300, meet_link: "https://meet.google.com/abc-defg-hij",
    calendar_event_id: "ev1", reminders_sent: [], patient_name: "Geetha R", patient_code: "FD-001001", doctor_name: "Dr. Ananya Rao",
    doctor_google_email: null, wa_id: "9198", lang: "en", last_inbound_at: lastInbound,
  });

  it("uses an interactive message inside the 24h window", async () => {
    const t = makeDeps("2026-11-30T05:00:00Z");
    await sendConfirmation(t.deps, appt("2026-11-30T04:50:00Z"), "https://meet.google.com/abc-defg-hij");
    expect(t.wa.last()).toMatchObject({ kind: "cta", url: "https://meet.google.com/abc-defg-hij", text: "Join consultation" });
  });

  it("falls back to the approved template outside the window", async () => {
    const t = makeDeps("2026-11-30T05:00:00Z");
    await sendConfirmation(t.deps, appt("2026-11-28T05:00:00Z"), "https://meet.google.com/abc-defg-hij");
    expect(t.wa.last()).toMatchObject({
      kind: "template", name: "appointment_confirmed", lang: "en",
      buttons: [{ type: "url", index: 0, text: "abc-defg-hij" }],
    });
  });

  it("falls back to the template if WhatsApp reports the window closed (131047)", async () => {
    const t = makeDeps("2026-11-30T05:00:00Z");
    t.wa.failNextWith = "WhatsApp 400: Re-engagement message (code 131047)";
    await sendConfirmation(t.deps, appt("2026-11-30T04:50:00Z"), "https://meet.google.com/abc-defg-hij");
    expect(t.wa.last()).toMatchObject({ kind: "template", name: "appointment_confirmed" });
  });

  it("keeps template parameters on one line", () => {
    expect(oneLine("Line 1\nLine 2\t\tx     y")).toBe("Line 1 · Line 2 · x   y");
    expect(meetSuffix("https://meet.google.com/abc-defg-hij")).toBe("abc-defg-hij");
  });
});
