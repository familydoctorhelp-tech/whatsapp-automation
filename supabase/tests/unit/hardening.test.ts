import { describe, expect, it } from "vitest";
import { handleInbound } from "../../functions/_shared/bot/engine.ts";
import { isEmergency } from "../../functions/_shared/i18n.ts";
import { notifyClinic, sendCancelled, sendConfirmation, sendHoldExpired, sendPaymentFailed, sendReminder } from "../../functions/_shared/notifier.ts";
import { handlePaymentCompleted, handlePaymentFailed } from "../../functions/_shared/payments.ts";
import { runScheduler } from "../../functions/_shared/scheduler.ts";
import type { AppointmentView } from "../../functions/_shared/types.ts";
import { parseWebhook } from "../../functions/_shared/whatsapp.ts";
import { DOC_ID, makeDeps, SLOT_A } from "./fakes.ts";

const textMsg = (waId: string, text: string, id = "m1") => ({ id, waId, timestamp: 1, type: "text" as const, text });
const replyMsg = (waId: string, id: string, title = "") => ({ id: "r1", waId, timestamp: 1, type: "reply" as const, reply: { id, title } });

async function setupContact(t: ReturnType<typeof makeDeps>, waId = "919876543210", lang: "en" | "kn" = "en") {
  const c = await t.repo.upsertContact(waId);
  await t.repo.setContact(c.id, { lang, consent_at: "2026-11-30T04:00:00Z" });
  return c;
}

function sampleAppt(contactId: string, over: Partial<AppointmentView> = {}): AppointmentView {
  return {
    id: "00000000-0000-4000-8000-000000000999", code: "A1099", contact_id: contactId,
    patient_id: "00000000-0000-4000-8000-000000000111", doctor_id: DOC_ID,
    slot_start: SLOT_A, slot_end: "2026-12-01T04:45:00.000Z", status: "held",
    hold_expires_at: "2026-11-30T05:16:00.000Z", confirmed_at: null, fee_inr: 300,
    meet_link: null, calendar_event_id: null, reminders_sent: [],
    patient_name: "Geetha R", patient_code: "FD-001001", doctor_name: "Dr. Ananya Rao",
    doctor_google_email: null, wa_id: "919876543210", lang: "en", last_inbound_at: "2026-11-30T04:50:00.000Z",
    ...over,
  };
}

describe("emergency guidance", () => {
  it("matches whole words only so 108 inside IDs/phones does not trigger", () => {
    expect(isEmergency("Please call 108")).toBe(true);
    expect(isEmergency("having chest pain right now")).toBe(true);
    expect(isEmergency("ನನಗೆ ಎದೆ ನೋವು ಇದೆ")).toBe(true);
    expect(isEmergency("A1081")).toBe(false);
    expect(isEmergency("9876510843")).toBe(false);
    expect(isEmergency("FD-001081")).toBe(false);
    expect(isEmergency("Order 1080")).toBe(false);
  });

  it("sends 108 guidance AND still saves help.note without resetting state", async () => {
    const t = makeDeps();
    t.repo.s.clinic_alert_whatsapp = "919900000000";
    const c = await setupContact(t);
    await t.repo.saveSession(c.id, "help.note", {});
    await handleInbound(t.deps, textMsg(c.wa_id, "severe chest pain please help"));
    expect(t.wa.sent.some((m) => m.kind === "text" && m.body.includes("108"))).toBe(true);
    expect(t.repo.requests).toHaveLength(1);
    expect(t.repo.requests[0].message).toContain("chest pain");
    // Alert uses clinic_alert template and contains NO health details
    const alert = t.wa.sent.find((m) => m.kind === "template" && m.to === "919900000000");
    expect(alert).toMatchObject({ kind: "template", name: "clinic_alert" });
    expect(JSON.stringify(alert)).not.toContain("chest pain");
  });
});

describe("booking flow resilience & voice notes", () => {
  it("keeps booking state on stray typed text or voice note instead of bouncing to menu", async () => {
    const t = makeDeps();
    const c = await setupContact(t);
    await t.repo.saveSession(c.id, "book.slot", { flow: "book", draft: { doctorId: DOC_ID } });
    await handleInbound(t.deps, textMsg(c.wa_id, "maybe tomorrow?"));
    expect((await t.repo.getSession(c.id))?.state).toBe("book.slot");

    await handleInbound(t.deps, { id: "v1", waId: c.wa_id, timestamp: 2, type: "media", media: { id: "aud1", mime: "audio/ogg; codecs=opus", kind: "audio" } });
    expect((await t.repo.getSession(c.id))?.state).toBe("book.slot");
  });

  it("parses WhatsApp audio messages and saves Help voice notes after stripping codecs", async () => {
    const { inbound } = parseWebhook({
      entry: [{ changes: [{ value: { messages: [
        { from: "9198", id: "a1", timestamp: "1", type: "audio", audio: { id: "aud99", mime_type: "audio/ogg; codecs=opus", voice: true } },
      ] } }] }],
    });
    expect(inbound[0]).toMatchObject({ type: "media", media: { id: "aud99", kind: "audio" } });

    const t = makeDeps();
    t.deps.media = { downloadMedia: async () => ({ bytes: new Uint8Array([1, 2, 3]), mime: "audio/ogg; codecs=opus", size: 3 }) };
    const c = await setupContact(t);
    await t.repo.saveSession(c.id, "help.note", {});
    await handleInbound(t.deps, { id: "v2", waId: c.wa_id, timestamp: 2, type: "media", media: { id: "aud99", mime: "audio/ogg; codecs=opus", kind: "audio" } });
    expect(t.repo.uploads[0]).toMatch(/^requests\/.*\.ogg$/);
    expect(t.repo.requests[0]).toMatchObject({ type: "support", message: "[Voice note]", media_mime: "audio/ogg" });
  });
});

describe("payment retry, dedupe, second payment & clinic alerts", () => {
  it("validates appointment ownership for pay:<id> button", async () => {
    const t = makeDeps();
    const c1 = await setupContact(t, "919800000001");
    const c2 = await setupContact(t, "919800000002");
    const a = sampleAppt(c1.id);
    t.repo.appts.push(a);

    // Wrong contact cannot get payment link for c1's appointment
    await handleInbound(t.deps, replyMsg(c2.wa_id, `pay:${a.id}`));
    expect(t.pay.links).toHaveLength(0);

    // Owning contact gets a fresh payment link
    await handleInbound(t.deps, replyMsg(c1.wa_id, `pay:${a.id}`));
    expect(t.pay.links).toHaveLength(1);
    expect(t.wa.last()).toMatchObject({ kind: "cta", url: "https://mercury-uat.phonepe.com/test1" });
  });

  it("sends at most ONE payment-failed/expired message per appointment", async () => {
    const t = makeDeps();
    const c = await setupContact(t);
    const a = sampleAppt(c.id, { status: "expired" });
    t.repo.appts.push(a);
    await sendPaymentFailed(t.deps, a);
    await sendHoldExpired(t.deps, a);
    await sendPaymentFailed(t.deps, a);
    expect(t.wa.sent).toHaveLength(1);
  });

  it("creates payment_issue request and clinic_alert when second payment returns needs_refund", async () => {
    const t = makeDeps();
    t.repo.s.clinic_alert_whatsapp = "919900000000";
    const c = await setupContact(t);
    const a = sampleAppt(c.id, { status: "confirmed" });
    t.repo.appts.push(a);
    t.repo.confirmResult = { result: "needs_refund", appointment_id: a.id, reason: "already_confirmed" };

    await handlePaymentCompleted(t.deps, "order_second", "tx_2", 30000, {});
    expect(t.repo.requests).toHaveLength(1);
    expect(t.repo.requests[0].type).toBe("payment_issue");
    expect(t.wa.sent.some((m) => m.kind === "template" && m.name === "clinic_alert")).toBe(true);
  });

  it("handles scheduler payment reconciliation only when PhonePe keys are configured", async () => {
    const t = makeDeps();
    const c = await setupContact(t);
    const a = sampleAppt(c.id);
    t.repo.appts.push(a);
    t.repo.pending = [{ link_id: "order_1", appointment_id: a.id }];
    t.pay.statuses.set("order_1", { state: "FAILED" });

    t.pay.configured = false;
    await runScheduler(t.deps);
    expect(t.repo.markedLinks).toHaveLength(0);

    t.pay.configured = true;
    await runScheduler(t.deps);
    expect(t.repo.markedLinks).toEqual([{ link_id: "order_1", status: "expired" }]);
    expect(t.wa.sent).toHaveLength(1);
  });

  it("closes an unpaid expired Payment Link quietly, without a payment-failed message", async () => {
    const t = makeDeps();
    const c = await setupContact(t);
    const a = sampleAppt(c.id);
    t.repo.appts.push(a);
    t.repo.pending = [{ link_id: "order_old", appointment_id: a.id }];
    t.pay.statuses.set("order_old", { state: "EXPIRED" });
    t.pay.configured = true;
    await runScheduler(t.deps);
    expect(t.repo.markedLinks).toEqual([{ link_id: "order_old", status: "expired" }]);
    expect(t.wa.sent).toHaveLength(0);
  });

  it("handles webhook failed payment via shared handler", async () => {
    const t = makeDeps();
    const c = await setupContact(t);
    const a = sampleAppt(c.id);
    t.repo.appts.push(a);
    await handlePaymentFailed(t.deps, "order_fail", a.id);
    expect(t.repo.markedLinks).toEqual([{ link_id: "order_fail", status: "expired" }]);
    expect(t.wa.last()).toMatchObject({ kind: "buttons" });
  });
});

describe("out-of-window fallbacks without Meet link", () => {
  it("falls back to clinic_update template for reminder and confirmation when meet_link is missing", async () => {
    const t = makeDeps("2026-11-30T05:00:00Z");
    const c = await setupContact(t);
    const a = sampleAppt(c.id, { status: "confirmed", last_inbound_at: "2026-11-28T00:00:00Z", meet_link: null });
    await sendReminder(t.deps, a, 15);
    expect(t.wa.last()).toMatchObject({ kind: "template", name: "clinic_update" });
    await sendConfirmation(t.deps, a, null);
    expect(t.wa.last()).toMatchObject({ kind: "template", name: "clinic_update" });
  });

  it("uses clinic_alert template (not clinic_update) for clinic alerts", async () => {
    const t = makeDeps();
    t.repo.s.clinic_alert_whatsapp = "919900000000";
    await notifyClinic(t.deps, "New booking", "A1001 · Dr. Ananya Rao");
    expect(t.wa.last()).toMatchObject({ kind: "template", name: "clinic_alert", to: "919900000000" });
  });

  it("suppresses sendPaymentFailed and sendHoldExpired when contact has a newer held/confirmed appointment, while still marking notified", async () => {
    const t = makeDeps();
    const c = await setupContact(t);
    const oldFailed = sampleAppt(c.id, { id: "00000000-0000-4000-8000-000000000101", code: "A1101", status: "expired" });
    const oldExpired = sampleAppt(c.id, { id: "00000000-0000-4000-8000-000000000102", code: "A1102", status: "expired" });
    const newer = sampleAppt(c.id, { id: "00000000-0000-4000-8000-000000000103", code: "A1103", status: "confirmed" });
    t.repo.appts.push(oldFailed, oldExpired, newer);

    await sendPaymentFailed(t.deps, oldFailed);
    await sendHoldExpired(t.deps, oldExpired);

    expect(t.wa.sent).toHaveLength(0);
    expect(t.repo.failedNotified.has(oldFailed.id)).toBe(true);
    expect(t.repo.failedNotified.has(oldExpired.id)).toBe(true);
  });

  it("includes refund policy line in English and Kannada only for paid cancelled appointments", async () => {
    const t = makeDeps();
    const cEn = await setupContact(t, "919800000011", "en");
    const cKn = await setupContact(t, "919800000012", "kn");
    const paidEn = sampleAppt(cEn.id, { wa_id: cEn.wa_id, lang: "en", status: "cancelled", confirmed_at: "2026-11-30T04:10:00Z" });
    const unpaidEn = sampleAppt(cEn.id, { wa_id: cEn.wa_id, lang: "en", status: "cancelled", confirmed_at: null });
    const paidKn = sampleAppt(cKn.id, { wa_id: cKn.wa_id, lang: "kn", status: "cancelled", confirmed_at: "2026-11-30T04:10:00Z" });

    await sendCancelled(t.deps, paidEn, null);
    expect(t.wa.last()).toMatchObject({ kind: "text" });
    expect((t.wa.last() as { body: string }).body).toContain("If you have paid, the clinic will process any refund due as per its refund policy.");

    await sendCancelled(t.deps, unpaidEn, null);
    expect((t.wa.last() as { body: string }).body).not.toContain("refund policy");

    await sendCancelled(t.deps, paidKn, "Doctor unavailable");
    expect((t.wa.last() as { body: string }).body).toContain("ಮರುಪಾವತಿ ನೀತಿಯ ಪ್ರಕಾರ");
  });
});
