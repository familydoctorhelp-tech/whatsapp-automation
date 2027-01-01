// In-memory fakes for Repo / Messenger / PaymentGateway, used by the unit tests.
import type { Button, ListSection, Messenger, TemplateButton } from "../../functions/_shared/whatsapp.ts";
import type { PaymentGateway, PaymentLinkInput } from "../../functions/_shared/phonepe.ts";
import type {
  AppointmentView, Contact, Deps, DoctorCard, HoldResult, NewPatient, Patient, Repo, RequestView, RxNotifyView,
  RxSummary, Session, SessionData, Settings, Slot, Specialisation,
} from "../../functions/_shared/types.ts";

export type Sent =
  | { kind: "text"; to: string; body: string }
  | { kind: "buttons"; to: string; body: string; buttons: Button[] }
  | { kind: "list"; to: string; body: string; label: string; sections: ListSection[] }
  | { kind: "cta"; to: string; body: string; text: string; url: string }
  | { kind: "template"; to: string; name: string; lang: string; params: string[]; buttons?: TemplateButton[] };

export class FakeWA implements Messenger {
  sent: Sent[] = [];
  failNextWith: string | null = null;
  private maybeFail() {
    if (this.failNextWith) { const m = this.failNextWith; this.failNextWith = null; throw new Error(m); }
  }
  async text(to: string, body: string) { this.maybeFail(); this.sent.push({ kind: "text", to, body }); return "m"; }
  async buttons(to: string, body: string, buttons: Button[]) { this.maybeFail(); this.sent.push({ kind: "buttons", to, body, buttons }); return "m"; }
  async list(to: string, body: string, label: string, sections: ListSection[]) { this.maybeFail(); this.sent.push({ kind: "list", to, body, label, sections }); return "m"; }
  async cta(to: string, body: string, text: string, url: string) { this.maybeFail(); this.sent.push({ kind: "cta", to, body, text, url }); return "m"; }
  async template(to: string, name: string, lang: string, params: string[], buttons?: TemplateButton[]) {
    this.sent.push({ kind: "template", to, name, lang, params, buttons }); return "m";
  }
  last() { return this.sent[this.sent.length - 1]; }
  clear() { this.sent = []; }
  rowIds(s: Sent | undefined = this.last()) { return s?.kind === "list" ? s.sections.flatMap((x) => x.rows.map((r) => r.id)) : []; }
}

export class FakePay implements PaymentGateway {
  links: PaymentLinkInput[] = [];
  configured = true;
  statuses = new Map<string, { orderId?: string; state?: string; amount?: number; paymentDetails?: { transactionId?: string; state?: string; amount?: number }[] }>();
  isConfigured() { return this.configured; }
  async getOrderStatus(id: string) { return this.statuses.get(id) ?? { state: "PENDING" }; }
  async createLink(i: PaymentLinkInput) { this.links.push(i); return { id: `order_${this.links.length}`, url: `https://mercury-uat.phonepe.com/test${this.links.length}` }; }
}

export const SPEC_ID = "11111111-1111-4111-8111-111111111111";
export const DOC_ID = "22222222-2222-4222-8222-222222222222";
const DAY = "2026-12-01";
export const SLOT_A = "2026-12-01T04:30:00.000Z"; // 10:00 IST
export const SLOT_B = "2026-12-01T04:45:00.000Z"; // 10:15 IST

let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

export class FakeRepo implements Repo {
  contacts = new Map<string, Contact>();
  sessions = new Map<string, Session>();
  people: (Patient & { contact_id: string })[] = [];
  appts: AppointmentView[] = [];
  payments: { appointment_id: string; link_id: string; link_url: string; amount: number }[] = [];
  docs: { patient_id: string; appointment_id: string | null; storage_path: string; mime_type: string }[] = [];
  uploads: string[] = [];
  requests: { code: string; type: string; contact_id: string; patient_id?: string | null; appointment_id?: string | null; message?: string | null; media_path?: string | null; media_mime?: string | null }[] = [];
  failedNotified = new Set<string>();
  confirmResult: { result: string; appointment_id?: string; reason?: string } | null = null;
  pending: { link_id: string; appointment_id: string }[] = [];
  markedLinks: { link_id: string; status: string }[] = [];
  feedback = new Map<string, { rating: number; comment?: string }>();
  rx: (RxSummary & { contact_id: string; token?: string })[] = [];
  taken = new Set<string>();
  s: Settings = {
    clinic_name: "Dr. Trimurthy Family Doctor", short_name: "Family Doctor", pharmacy_name: "GVK Herbals Pharmacy", pharmacy_whatsapp: "919876543210", clinic_alert_whatsapp: null,
    booking_days_ahead: 7, booking_cutoff_minutes: 30, hold_minutes: 16, reminder_minutes: [60, 15], feedback_delay_minutes: 60,
    min_ratings_to_show: 5, max_upload_mb: 5, max_files_per_booking: 2, rx_link_days: 30, timezone: "Asia/Kolkata",
  };
  doctorCard: DoctorCard = { id: DOC_ID, full_name: "Dr. Ananya Rao", qualifications: "BAMS", fee_inr: 300, slot_minutes: 15, avg_rating: 4.8, ratings: 12 };

  constructor(private now: () => Date) {}

  async settings() { return this.s; }
  async upsertContact(waId: string, profileName?: string) {
    let c = [...this.contacts.values()].find((x) => x.wa_id === waId);
    if (!c) { c = { id: uuid(), wa_id: waId, profile_name: profileName ?? null, lang: "kn", consent_at: null, last_inbound_at: null }; this.contacts.set(c.id, c); }
    c.last_inbound_at = this.now().toISOString();
    return { ...c };
  }
  async setContact(id: string, patch: Partial<Contact>) { Object.assign(this.contacts.get(id)!, patch); }
  async getSession(contactId: string) { return this.sessions.get(contactId) ?? null; }
  async saveSession(contactId: string, state: string, data: SessionData) {
    this.sessions.set(contactId, { state, data: structuredClone(data), updated_at: this.now().toISOString() });
  }
  async patients(contactId: string) { return this.people.filter((p) => p.contact_id === contactId); }
  async createPatient(contactId: string, p: NewPatient) {
    const row = { id: uuid(), code: `FD-${String(1000 + this.people.length + 1).padStart(6, "0")}`, contact_id: contactId, ...p };
    this.people.push(row);
    return row;
  }
  async specialisations(): Promise<Specialisation[]> { return [{ id: SPEC_ID, name_en: "General Ayurveda", name_kn: "ಸಾಮಾನ್ಯ ಆಯುರ್ವೇದ", doctors: 1 }]; }
  async doctors(specId: string) { return specId === SPEC_ID ? [this.doctorCard] : []; }
  async doctor(id: string) { return id === DOC_ID ? this.doctorCard : null; }
  async slotCounts(_d: string, _from: string, _days: number) { return [{ day: DAY, free: 2 }, { day: "2026-12-02", free: 0 }]; }
  async slots(_d: string, day: string): Promise<Slot[]> {
    if (day !== DAY) return [];
    return [SLOT_A, SLOT_B].filter((s) => !this.taken.has(s)).map((s) => ({ slot_start: s, slot_end: new Date(Date.parse(s) + 900_000).toISOString() }));
  }
  async holdSlot(contactId: string, patientId: string, doctorId: string, _spec: string | null, slotStart: string): Promise<HoldResult> {
    if (this.taken.has(slotStart)) return { ok: false, reason: "SLOT_UNAVAILABLE" };
    this.taken.add(slotStart);
    const p = this.people.find((x) => x.id === patientId)!;
    const c = this.contacts.get(contactId)!;
    const a: AppointmentView = {
      id: uuid(), code: `A${1000 + this.appts.length + 1}`, contact_id: contactId, patient_id: patientId, doctor_id: doctorId,
      slot_start: slotStart, slot_end: new Date(Date.parse(slotStart) + 900_000).toISOString(), status: "held",
      hold_expires_at: new Date(this.now().getTime() + 16 * 60_000).toISOString(), confirmed_at: null, fee_inr: 300,
      meet_link: null, calendar_event_id: null, reminders_sent: [], patient_name: p.full_name, patient_code: p.code,
      doctor_name: this.doctorCard.full_name, doctor_google_email: null, doctor_whatsapp: null, wa_id: c.wa_id, lang: c.lang, last_inbound_at: c.last_inbound_at,
    };
    this.appts.push(a);
    return { ok: true, appointment_id: a.id };
  }
  async appointment(id: string) { const a = this.appts.find((x) => x.id === id); return a ? { ...a } : null; }
  async extendHold(id: string, until: Date) { this.appts.find((x) => x.id === id)!.hold_expires_at = until.toISOString(); }
  async openPayment(id: string) { const p = this.payments.find((x) => x.appointment_id === id); return p ? { link_url: p.link_url } : null; }
  async createPayment(appointment_id: string, link_id: string, link_url: string, amount: number) { this.payments.push({ appointment_id, link_id, link_url, amount }); }
  async upcoming(contactId: string) { return this.appts.filter((a) => a.contact_id === contactId && a.status === "confirmed"); }
  async recent(contactId: string, patientId: string) { return this.appts.filter((a) => a.contact_id === contactId && a.patient_id === patientId && a.status !== "held"); }
  async setMeet(id: string, link: string | null, eventId: string | null) { Object.assign(this.appts.find((x) => x.id === id)!, { meet_link: link, calendar_event_id: eventId }); }
  async countDocuments(id: string) { return this.docs.filter((d) => d.appointment_id === id).length; }
  async upload(path: string) { this.uploads.push(path); }
  async saveDocument(d: { patient_id: string; appointment_id: string | null; storage_path: string; mime_type: string }) { this.docs.push(d); }
  async prescriptions(contactId: string) { return this.rx.filter((r) => r.contact_id === contactId); }
  async rxForNotify(id: string): Promise<RxNotifyView | null> {
    const r = this.rx.find((x) => x.id === id);
    if (!r) return null;
    const c = this.contacts.get(r.contact_id)!;
    return { ...r, wa_id: c.wa_id, lang: c.lang, last_inbound_at: c.last_inbound_at };
  }
  async ensureRxToken(id: string) { const r = this.rx.find((x) => x.id === id)!; r.token ??= "tok_" + "x".repeat(28); return r.token; }
  async createRequest(r: { type: string; contact_id: string; patient_id?: string | null; appointment_id?: string | null; message?: string | null; media_path?: string | null; media_mime?: string | null }) {
    const code = `R${1001 + this.requests.length}`;
    this.requests.push({ code, ...r });
    return { code };
  }
  async request(id: string): Promise<RequestView | null> { void id; return null; }
  async feedbackTarget(apptId: string, contactId: string) {
    const a = this.appts.find((x) => x.id === apptId && x.contact_id === contactId && ["confirmed", "completed"].includes(x.status));
    return a ? { patient_name: a.patient_name, doctor_name: a.doctor_name, already: this.feedback.has(apptId) } : null;
  }
  async saveFeedback(id: string, rating: number) { if (!this.feedback.has(id)) this.feedback.set(id, { rating }); }
  async saveFeedbackComment(id: string, comment: string) { this.feedback.get(id)!.comment = comment; }
  async expireHolds() { return []; }
  async pendingPayments() { return this.pending; }
  async confirmPayment(linkId: string, _paymentId: string, _amountInr: number, _raw: unknown) {
    if (this.confirmResult) return this.confirmResult;
    const p = this.payments.find((x) => x.link_id === linkId);
    if (!p) return { result: "unknown_link" };
    return { result: "confirmed", appointment_id: p.appointment_id };
  }
  async markPaymentLink(linkId: string, status: "expired" | "cancelled") { this.markedLinks.push({ link_id: linkId, status }); }
  async claimPaymentFailedNotify(appointmentId: string) {
    if (this.failedNotified.has(appointmentId)) return false;
    this.failedNotified.add(appointmentId);
    return true;
  }
  async hasNewerActiveAppointment(contactId: string, appointmentId: string) {
    const idx = this.appts.findIndex((x) => x.id === appointmentId);
    if (idx < 0) return false;
    return this.appts.slice(idx + 1).some((x) => x.contact_id === contactId && (x.status === "held" || x.status === "confirmed"));
  }
  async dueReminders() { return []; }
  async markReminders() {}
  async missingMeet() { return []; }
  async dueFeedback() { return []; }
  async markFeedbackRequested() {}
}

export function makeDeps(nowIso = "2026-11-30T05:00:00.000Z") {
  let now = new Date(nowIso);
  const clock = () => now;
  const repo = new FakeRepo(clock);
  const wa = new FakeWA();
  const pay = new FakePay();
  const deps: Deps = {
    repo, wa, pay, meet: null, siteUrl: "https://fd.example", now: clock, newId: uuid,
    media: { downloadMedia: async () => ({ bytes: new Uint8Array([1, 2, 3]), mime: "image/jpeg", size: 3 }) },
  };
  return { deps, repo, wa, pay, setNow: (iso: string) => { now = new Date(iso); } };
}
