import { describe, expect, it } from "vitest";
import { handleInbound } from "../../functions/_shared/bot/engine.ts";
import { isEmergency } from "../../functions/_shared/i18n.ts";
import { notifyClinic, onPaymentConfirmed, sendCancelled, sendConfirmation, sendHoldExpired, sendMeetLinkReady, sendPaymentFailed, sendReminder, sendRescheduled } from "../../functions/_shared/notifier.ts";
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
    doctor_google_email: null, doctor_whatsapp: null, wa_id: "919876543210", lang: "en", last_inbound_at: "2026-11-30T04:50:00.000Z",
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

  it("alerts both clinic owner and doctor on booking confirmation, deduplicating when same number", async () => {
    const t = makeDeps();
    t.repo.s.clinic_alert_whatsapp = "919900000000";
    const c = await setupContact(t);
    const a = sampleAppt(c.id, { status: "confirmed", doctor_whatsapp: "919911111111" });
    t.repo.appts.push(a);

    await onPaymentConfirmed(t.deps, a.id);
    const alerts = t.wa.sent.filter((m) => m.kind === "template" && m.name === "clinic_alert");
    expect(alerts.map((m) => m.to)).toEqual(["919900000000", "919911111111"]);
    expect(JSON.stringify(alerts[1])).toContain("Geetha R");
    expect(JSON.stringify(alerts[1])).toContain("A1099");

    // Same number for clinic owner and doctor → send only one combined alert with doctor, patient, date/time, fee, and Meet link
    t.wa.clear();
    a.doctor_whatsapp = "919900000000";
    a.meet_link = "https://meet.google.com/abc-defg-hij";
    await onPaymentConfirmed(t.deps, a.id);
    const deduped = t.wa.sent.filter((m) => m.kind === "template" && m.name === "clinic_alert");
    expect(deduped.map((m) => m.to)).toEqual(["919900000000"]);
    const combined = JSON.stringify(deduped[0]);
    expect(combined).toContain("Dr. Ananya Rao");
    expect(combined).toContain("Geetha R");
    expect(combined).toContain("₹300");
    expect(combined).toContain("https://meet.google.com/abc-defg-hij");
  });

  it("skips doctor alert when doctor_whatsapp is null", async () => {
    const t = makeDeps();
    t.repo.s.clinic_alert_whatsapp = "919900000000";
    const c = await setupContact(t);
    const a = sampleAppt(c.id, { status: "confirmed", doctor_whatsapp: null });
    t.repo.appts.push(a);

    await onPaymentConfirmed(t.deps, a.id);
    const alerts = t.wa.sent.filter((m) => m.kind === "template" && m.name === "clinic_alert");
    expect(alerts.map((m) => m.to)).toEqual(["919900000000"]);
  });

  it("alerts doctor on cancel (only if confirmed, without reason/health details)", async () => {
    const t = makeDeps();
    const c = await setupContact(t);
    const confirmed = sampleAppt(c.id, { status: "cancelled", confirmed_at: "2026-11-30T04:10:00Z", doctor_whatsapp: "919911111111" });
    await sendCancelled(t.deps, confirmed, "Severe fever");
    const docAlert = t.wa.sent.find((m) => m.kind === "template" && m.name === "clinic_alert" && m.to === "919911111111");
    expect(docAlert).toBeDefined();
    expect(JSON.stringify(docAlert)).toContain("Appointment cancelled");
    expect(JSON.stringify(docAlert)).toContain("A1099");
    expect(JSON.stringify(docAlert)).toContain("Geetha R");
    expect(JSON.stringify(docAlert)).not.toContain("Severe fever");

    // Unconfirmed appointment cancellation should NOT alert doctor
    t.wa.clear();
    const unpaid = sampleAppt(c.id, { status: "cancelled", confirmed_at: null, doctor_whatsapp: "919911111111" });
    await sendCancelled(t.deps, unpaid, null);
    expect(t.wa.sent.some((m) => m.kind === "template" && m.name === "clinic_alert")).toBe(false);
  });

  it("alerts doctor on reschedule with code, patient, date/time, and Meet link", async () => {
    const t = makeDeps();
    const c = await setupContact(t);
    const a = sampleAppt(c.id, {
      status: "confirmed",
      confirmed_at: "2026-11-30T04:10:00Z",
      doctor_whatsapp: "919911111111",
      meet_link: "https://meet.google.com/abc-defg-hij",
    });
    await sendRescheduled(t.deps, a);
    const docAlert = t.wa.sent.find((m) => m.kind === "template" && m.name === "clinic_alert" && m.to === "919911111111");
    expect(docAlert).toBeDefined();
    expect(JSON.stringify(docAlert)).toContain("Appointment rescheduled");
    expect(JSON.stringify(docAlert)).toContain("A1099");
    expect(JSON.stringify(docAlert)).toContain("Geetha R");
    expect(JSON.stringify(docAlert)).toContain("https://meet.google.com/abc-defg-hij");
  });

  it("alerts doctor when Meet link is created later by the scheduler", async () => {
    const t = makeDeps();
    const c = await setupContact(t);
    const a = sampleAppt(c.id, { status: "confirmed", confirmed_at: "2026-11-30T04:10:00Z", doctor_whatsapp: "919911111111", meet_link: null });
    t.repo.appts.push(a);
    t.repo.missingMeet = async () => [a];
    t.deps.meet = {
      createMeeting: async () => ({ eventId: "ev1", meetLink: "https://meet.google.com/new-meet-xyz" }),
      getMeetLink: async () => "https://meet.google.com/new-meet-xyz",
      moveMeeting: async () => {},
      cancelMeeting: async () => {},
    };

    const res = await runScheduler(t.deps);
    expect(res.meetLinks).toBe(1);
    const docAlert = t.wa.sent.find((m) => m.kind === "template" && m.name === "clinic_alert" && m.to === "919911111111");
    expect(docAlert).toBeDefined();
    expect(JSON.stringify(docAlert)).toContain("Meet link ready");
    expect(JSON.stringify(docAlert)).toContain("A1099");
    expect(JSON.stringify(docAlert)).toContain("Geetha R");
    expect(JSON.stringify(docAlert)).toContain("https://meet.google.com/new-meet-xyz");
  });

  it("does not fail main actions when doctor alert template send throws", async () => {
    const t = makeDeps();
    const c = await setupContact(t);
    const a = sampleAppt(c.id, { status: "confirmed", confirmed_at: "2026-11-30T04:10:00Z", doctor_whatsapp: "919911111111", meet_link: "https://meet.google.com/abc-defg-hij" });
    t.wa.template = async () => { throw new Error("WA template failed"); };

    await expect(sendCancelled(t.deps, a, null)).resolves.toBeUndefined();
    await expect(sendRescheduled(t.deps, a)).resolves.toBeUndefined();
    await expect(sendMeetLinkReady(t.deps, a, "https://meet.google.com/abc-defg-hij")).resolves.toBeUndefined();
  });

  it("still alerts doctor and rethrows patient error in cancel, reschedule, and meet ready", async () => {
    const t = makeDeps();
    const c = await setupContact(t);
    const a = sampleAppt(c.id, { status: "confirmed", confirmed_at: "2026-11-30T04:10:00Z", doctor_whatsapp: "919911111111", meet_link: "https://meet.google.com/abc-defg-hij" });

    t.wa.failNextWith = "patient text failed";
    await expect(sendCancelled(t.deps, a, null)).rejects.toThrow("patient text failed");
    expect(t.wa.sent.filter((m) => m.kind === "template" && m.name === "clinic_alert" && m.to === "919911111111")).toHaveLength(1);

    t.wa.clear();
    t.wa.failNextWith = "patient cta failed";
    await expect(sendRescheduled(t.deps, a)).rejects.toThrow("patient cta failed");
    expect(t.wa.sent.filter((m) => m.kind === "template" && m.name === "clinic_alert" && m.to === "919911111111")).toHaveLength(1);

    t.wa.clear();
    t.wa.failNextWith = "patient meet failed";
    await expect(sendMeetLinkReady(t.deps, a, "https://meet.google.com/abc-defg-hij")).rejects.toThrow("patient meet failed");
    expect(t.wa.sent.filter((m) => m.kind === "template" && m.name === "clinic_alert" && m.to === "919911111111")).toHaveLength(1);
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
