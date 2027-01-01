// Outbound notifications (SOW 3.13). Inside WhatsApp's 24-hour customer-service window we send
// rich interactive messages; outside it we must use pre-approved templates (see docs/whatsapp-templates.md).
import { t } from "./i18n.ts";
import { fmtDate, fmtDateTime, fmtTime, inServiceWindow } from "./time.ts";
import type { Lang } from "./util.ts";
import type { ListSection, TemplateButton } from "./whatsapp.ts";
import type { AppointmentView, Deps } from "./types.ts";

/** Template names as registered in WhatsApp Manager (each in `kn` and `en`). */
export const TEMPLATES = {
  confirmed: "appointment_confirmed",   // {{1}} code {{2}} patient {{3}} doctor {{4}} date & time · URL button: meet.google.com/{{1}}
  reminder: "appointment_reminder",     // {{1}} patient {{2}} doctor {{3}} time {{4}} minutes · URL button: meet.google.com/{{1}}
  rx: "prescription_ready",             // {{1}} patient {{2}} doctor · URL button: <site>/rx/{{1}}
  update: "clinic_update",              // {{1}} reference {{2}} message
  feedback: "feedback_request",         // {{1}} patient {{2}} doctor · quick reply button (payload set at send time)
  clinicAlert: "clinic_alert",          // {{1}} event {{2}} summary (no health details)
} as const;

const tplLang = (lang: Lang) => lang;   // template language codes: "kn", "en"

/** Template parameters may not contain new lines, tabs or 4+ consecutive spaces. */
export function oneLine(s: string, max = 900): string {
  return s.replace(/[\r\n\t]+/g, " · ").replace(/ {4,}/g, "   ").trim().slice(0, max);
}

/** Path part of a Meet link, used as the dynamic suffix of the template URL button. */
export function meetSuffix(link: string): string {
  try { return new URL(link).pathname.replace(/^\//, ""); } catch { return link; }
}

type Target = { wa_id: string; lang: Lang; last_inbound_at: string | null };

/**
 * Send a free-form message inside the service window, otherwise a template.
 * If WhatsApp says the window has closed (error 131047), fall back to the template.
 */
async function smart(d: Deps, to: Target, freeForm: () => Promise<unknown>, template: (() => Promise<unknown>) | null): Promise<boolean> {
  if (inServiceWindow(to.last_inbound_at, d.now())) {
    try { await freeForm(); return true; } catch (e) {
      if (!template || !String((e as Error).message).includes("131047")) throw e;
    }
  }
  if (!template) { d.log?.("no template for out-of-window message", { to: to.wa_id }); return false; }
  await template();
  return true;
}

function apptVars(a: AppointmentView, lang: Lang) {
  return { code: a.code, patient: a.patient_name, doctor: a.doctor_name, date: fmtDate(a.slot_start, lang), time: fmtTime(a.slot_start, lang) };
}

/** Create (or recover) the Google Meet link for a confirmed appointment. */
export async function ensureMeet(d: Deps, a: AppointmentView): Promise<string | null> {
  if (a.meet_link) return a.meet_link;
  if (!d.meet) return null;
  if (a.calendar_event_id) {
    const link = await d.meet.getMeetLink(a.calendar_event_id);
    if (link) await d.repo.setMeet(a.id, link, a.calendar_event_id);
    return link;
  }
  const { eventId, meetLink } = await d.meet.createMeeting({
    requestId: a.id,
    summary: `${a.code} · ${a.patient_name} — ${a.doctor_name}`,
    description: `Family Doctor online consultation\nAppointment: ${a.code}\nPatient ID: ${a.patient_code}`,
    start: new Date(a.slot_start),
    end: new Date(a.slot_end),
    attendees: a.doctor_google_email ? [a.doctor_google_email] : [],
  });
  await d.repo.setMeet(a.id, meetLink, eventId);
  return meetLink;
}

/** Send a clinic_alert template to a specific WhatsApp number (clinic owner or doctor). */
async function sendAlert(d: Deps, to: string | null, label: string, event: string, summary: string): Promise<boolean> {
  if (!to) return false;
  try {
    await d.wa.template(to, TEMPLATES.clinicAlert, "en", [oneLine(event, 80), oneLine(summary, 500)]);
    return true;
  } catch (e) {
    d.log?.(`${label} alert failed`, (e as Error).message);
    return false;
  }
}

/** Alert the clinic's WhatsApp number using the dedicated clinic_alert template (no health details). */
export async function notifyClinic(d: Deps, event: string, summary: string): Promise<boolean> {
  try {
    const s = await d.repo.settings();
    return await sendAlert(d, s.clinic_alert_whatsapp, "clinic", event, summary);
  } catch (e) {
    d.log?.("clinic alert failed", (e as Error).message);
    return false;
  }
}

/** Alert the respective doctor's WhatsApp number using the clinic_alert template (no health details). */
export async function notifyDoctor(d: Deps, to: string | null, event: string, summary: string): Promise<boolean> {
  return sendAlert(d, to, "doctor", event, summary);
}

/** After a verified payment: create the Meet link, tell the patient, and alert the clinic owner & doctor. */
export async function onPaymentConfirmed(d: Deps, appointmentId: string): Promise<void> {
  const a = await d.repo.appointment(appointmentId);
  if (!a) return;
  let link: string | null = null;
  try { link = await ensureMeet(d, a); } catch (e) { d.log?.("meet creation failed, scheduler will retry", (e as Error).message); }
  await sendConfirmation(d, a, link);
  await d.repo.saveSession(a.contact_id, "menu", {});
  const when = fmtDateTime(a.slot_start, "en");
  const s = await d.repo.settings();
  const meetNote = link ? ` · ${link}` : "";
  if (a.doctor_whatsapp && a.doctor_whatsapp === s.clinic_alert_whatsapp) {
    await notifyClinic(d, "New booking", `${a.code} · ${a.doctor_name} · ${a.patient_name} (${a.patient_code}) · ${when} · ₹${a.fee_inr}${meetNote}`);
  } else {
    await notifyClinic(d, "New booking", `${a.code} · ${a.doctor_name} · ${when} · ₹${a.fee_inr}`);
    await notifyDoctor(d, a.doctor_whatsapp, "New booking", `${a.code} · ${a.patient_name} (${a.patient_code}) · ${when}${meetNote}`);
  }
}

export async function sendConfirmation(d: Deps, a: AppointmentView, link: string | null) {
  const L = a.lang;
  const body = t(L, "confirmed", apptVars(a, L));
  await smart(d, a,
    () => link ? d.wa.cta(a.wa_id, body, t(L, "joinBtn"), link) : d.wa.text(a.wa_id, body + t(L, "confirmedNoLink")),
    link
      ? () => d.wa.template(a.wa_id, TEMPLATES.confirmed, tplLang(L),
          [a.code, oneLine(a.patient_name), oneLine(a.doctor_name), fmtDateTime(a.slot_start, L)],
          [{ type: "url", index: 0, text: meetSuffix(link) }])
      : () => d.wa.template(a.wa_id, TEMPLATES.update, tplLang(L),
          [a.code, oneLine(body + t(L, "confirmedNoLink"))]));
}

export async function sendMeetLinkReady(d: Deps, a: AppointmentView, link: string) {
  const L = a.lang;
  try {
    await smart(d, a,
      () => d.wa.cta(a.wa_id, t(L, "meetLinkReady", apptVars(a, L)), t(L, "joinBtn"), link),
      () => d.wa.template(a.wa_id, TEMPLATES.confirmed, tplLang(L),
        [a.code, oneLine(a.patient_name), oneLine(a.doctor_name), fmtDateTime(a.slot_start, L)],
        [{ type: "url", index: 0, text: meetSuffix(link) }]));
  } finally {
    await notifyDoctor(d, a.doctor_whatsapp, "Meet link ready", `${a.code} · ${a.patient_name} · ${fmtDateTime(a.slot_start, "en")} · ${link}`);
  }
}

export async function sendReminder(d: Deps, a: AppointmentView, minutesLeft: number) {
  const L = a.lang;
  const body = t(L, "reminder", { ...apptVars(a, L), mins: minutesLeft });
  const link = a.meet_link;
  await smart(d, a,
    () => link ? d.wa.cta(a.wa_id, body, t(L, "joinBtn"), link) : d.wa.text(a.wa_id, body),
    link
      ? () => d.wa.template(a.wa_id, TEMPLATES.reminder, tplLang(L),
          [oneLine(a.patient_name), oneLine(a.doctor_name), fmtTime(a.slot_start, L), String(minutesLeft)],
          [{ type: "url", index: 0, text: meetSuffix(link) }])
      : () => d.wa.template(a.wa_id, TEMPLATES.update, tplLang(L),
          [a.code, oneLine(body + t(L, "confirmedNoLink"))]));
}

export async function sendPrescriptionReady(d: Deps, prescriptionId: string): Promise<boolean> {
  const rx = await d.repo.rxForNotify(prescriptionId);
  if (!rx) return false;
  const s = await d.repo.settings();
  const token = await d.repo.ensureRxToken(rx.id, s.rx_link_days);
  const L = rx.lang;
  return smart(d, rx,
    () => d.wa.cta(rx.wa_id, t(L, "rxNew", { patient: rx.patient_name, doctor: rx.doctor_name }), t(L, "viewRxBtn"), `${d.siteUrl}/rx/${token}`),
    () => d.wa.template(rx.wa_id, TEMPLATES.rx, tplLang(L), [oneLine(rx.patient_name), oneLine(rx.doctor_name)],
      [{ type: "url", index: 0, text: token }]));
}

export async function sendRequestReply(d: Deps, requestId: string, body: string): Promise<boolean> {
  const r = await d.repo.request(requestId);
  if (!r) return false;
  return smart(d, r,
    () => d.wa.text(r.wa_id, t(r.lang, "requestReply", { code: r.code, body })),
    () => d.wa.template(r.wa_id, TEMPLATES.update, tplLang(r.lang), [r.code, oneLine(body)]));
}

export async function sendCancelled(d: Deps, a: AppointmentView, reason: string | null) {
  const L = a.lang;
  const extra = [reason, a.confirmed_at ? t(L, "cancelRefundNote") : null].filter(Boolean).join("\n");
  const text = t(L, "cancelled", { ...apptVars(a, L), reason: extra ? `\n${extra}` : "" });
  try {
    await smart(d, a, () => d.wa.text(a.wa_id, text), () => d.wa.template(a.wa_id, TEMPLATES.update, tplLang(L), [a.code, oneLine(text)]));
  } finally {
    if (a.confirmed_at) {
      await notifyDoctor(d, a.doctor_whatsapp, "Appointment cancelled", `${a.code} · ${a.patient_name} · ${fmtDateTime(a.slot_start, "en")}`);
    }
  }
}

export async function sendRescheduled(d: Deps, a: AppointmentView) {
  const L = a.lang;
  const text = t(L, "rescheduled", apptVars(a, L));
  try {
    await smart(d, a,
      () => a.meet_link ? d.wa.cta(a.wa_id, text, t(L, "joinBtn"), a.meet_link) : d.wa.text(a.wa_id, text),
      () => d.wa.template(a.wa_id, TEMPLATES.update, tplLang(L), [a.code, oneLine(text + (a.meet_link ? ` ${a.meet_link}` : ""))]));
  } finally {
    const meetNote = a.meet_link ? ` · ${a.meet_link}` : "";
    await notifyDoctor(d, a.doctor_whatsapp, "Appointment rescheduled", `${a.code} · ${a.patient_name} · ${fmtDateTime(a.slot_start, "en")}${meetNote}`);
  }
}

export async function sendPaymentIssue(d: Deps, a: AppointmentView, requestCode: string) {
  const text = t(a.lang, "paymentIssue", { code: requestCode });
  await smart(d, a, () => d.wa.text(a.wa_id, text), () => d.wa.template(a.wa_id, TEMPLATES.update, tplLang(a.lang), [a.code, oneLine(text)]));
}

/** Sent at most once per appointment when a payment fails. Never doubles up with sendHoldExpired or a newer booking. */
export async function sendPaymentFailed(d: Deps, a: AppointmentView) {
  if (!(await d.repo.claimPaymentFailedNotify(a.id))) return;
  if (await d.repo.hasNewerActiveAppointment(a.contact_id, a.id)) return;
  const L = a.lang;
  const stillHeld = a.status === "held" && !!a.hold_expires_at && new Date(a.hold_expires_at) > d.now();
  const body = t(L, stillHeld ? "paymentFailedRetry" : "paymentFailedExpired", { code: a.code });
  await smart(d, a,
    () => d.wa.buttons(a.wa_id, body, [
      stillHeld
        ? { id: `pay:${a.id}`, title: t(L, "tryPayBtn") }
        : { id: "menu:book", title: t(L, "bookAgainBtn") },
      { id: "menu", title: t(L, "menuBtn") },
    ]),
    () => d.wa.template(a.wa_id, TEMPLATES.update, tplLang(L), [a.code, oneLine(body)]));
}

/** Only sent inside the window, once per appointment, and suppressed if the contact has a newer held/confirmed appointment. */
export async function sendHoldExpired(d: Deps, a: AppointmentView) {
  if (!inServiceWindow(a.last_inbound_at, d.now())) return;
  if (!(await d.repo.claimPaymentFailedNotify(a.id))) return;
  if (await d.repo.hasNewerActiveAppointment(a.contact_id, a.id)) return;
  await d.wa.text(a.wa_id, t(a.lang, "holdExpired", { time: fmtDateTime(a.slot_start, a.lang) }));
}

export function feedbackList(lang: Lang, appointmentId: string): ListSection[] {
  return [{ rows: ([5, 4, 3, 2, 1] as const).map((n) => ({ id: `fb:${appointmentId}:${n}`, title: t(lang, `fb${n}`) })) }];
}

export async function sendFeedbackRequest(d: Deps, a: AppointmentView) {
  const L = a.lang;
  const quick: TemplateButton = { type: "quick_reply", index: 0, payload: `fbs:${a.id}` };
  await smart(d, a,
    () => d.wa.list(a.wa_id, t(L, "feedbackAsk", { patient: a.patient_name, doctor: a.doctor_name }), t(L, "feedbackBtn"), feedbackList(L, a.id)),
    () => d.wa.template(a.wa_id, TEMPLATES.feedback, tplLang(L), [oneLine(a.patient_name), oneLine(a.doctor_name)], [quick]));
}
