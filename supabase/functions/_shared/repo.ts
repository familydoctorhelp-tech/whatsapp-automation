// Supabase-backed implementation of Repo (service role: bypasses RLS, so every query scopes itself).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { randomToken, type Lang } from "./util.ts";
import type {
  AppointmentView, Contact, DoctorCard, HoldResult, NewPatient, Patient, Repo, RequestView,
  RxNotifyView, RxSummary, Session, SessionData, Settings, Slot, Specialisation,
} from "./types.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

const APPT_SELECT =
  "id, code, contact_id, patient_id, doctor_id, slot_start, slot_end, status, hold_expires_at, confirmed_at, fee_inr, " +
  "meet_link, calendar_event_id, reminders_sent, payment_failed_notified_at, patients(full_name, code), doctors(full_name, google_email, whatsapp_number), " +
  "contacts(wa_id, lang, last_inbound_at)";

function toView(r: Any): AppointmentView {
  return {
    id: r.id, code: r.code, contact_id: r.contact_id, patient_id: r.patient_id, doctor_id: r.doctor_id,
    slot_start: r.slot_start, slot_end: r.slot_end, status: r.status, hold_expires_at: r.hold_expires_at,
    confirmed_at: r.confirmed_at, fee_inr: r.fee_inr, meet_link: r.meet_link, calendar_event_id: r.calendar_event_id,
    reminders_sent: r.reminders_sent ?? [],
    payment_failed_notified_at: r.payment_failed_notified_at ?? null,
    patient_name: r.patients?.full_name ?? "", patient_code: r.patients?.code ?? "",
    doctor_name: r.doctors?.full_name ?? "", doctor_google_email: r.doctors?.google_email ?? null,
    doctor_whatsapp: r.doctors?.whatsapp_number ?? null,
    wa_id: r.contacts?.wa_id ?? "", lang: (r.contacts?.lang ?? "kn") as Lang, last_inbound_at: r.contacts?.last_inbound_at ?? null,
  };
}

function check<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

export class SupabaseRepo implements Repo {
  private cachedSettings: Settings | null = null;

  constructor(private sb: SupabaseClient, private now: () => Date = () => new Date()) {}

  async settings(): Promise<Settings> {
    if (!this.cachedSettings) this.cachedSettings = check(await this.sb.from("settings").select("*").single(), "settings") as Settings;
    return this.cachedSettings;
  }

  // ---------------------------------------------------------------- contacts & sessions
  async upsertContact(waId: string, profileName?: string): Promise<Contact> {
    const row: Any = { wa_id: waId, last_inbound_at: this.now().toISOString() };
    if (profileName) row.profile_name = profileName;
    return check(await this.sb.from("contacts").upsert(row, { onConflict: "wa_id" })
      .select("id, wa_id, profile_name, lang, consent_at, last_inbound_at").single(), "upsertContact") as Contact;
  }

  async setContact(id: string, patch: { lang?: Lang; consent_at?: string }) {
    check(await this.sb.from("contacts").update(patch).eq("id", id), "setContact");
  }

  async getSession(contactId: string): Promise<Session | null> {
    return check(await this.sb.from("bot_sessions").select("state, data, updated_at").eq("contact_id", contactId).maybeSingle(), "getSession") as Session | null;
  }

  async saveSession(contactId: string, state: string, data: SessionData) {
    check(await this.sb.from("bot_sessions").upsert({ contact_id: contactId, state, data, updated_at: this.now().toISOString() }), "saveSession");
  }

  // ---------------------------------------------------------------- family
  async patients(contactId: string): Promise<Patient[]> {
    return check(await this.sb.from("patients").select("id, code, full_name, age, gender, relation")
      .eq("contact_id", contactId).eq("active", true).order("created_at"), "patients") as Patient[];
  }

  async createPatient(contactId: string, p: NewPatient): Promise<Patient> {
    return check(await this.sb.from("patients").insert({ contact_id: contactId, ...p })
      .select("id, code, full_name, age, gender, relation").single(), "createPatient") as Patient;
  }

  // ---------------------------------------------------------------- directory
  async specialisations(): Promise<Specialisation[]> {
    const rows = check(await this.sb.from("specialisations")
      .select("id, name_en, name_kn, doctor_specialisations(doctors(active, accepting_bookings))")
      .eq("active", true).order("sort_order").order("name_en"), "specialisations") as Any[];
    return rows.map((s) => ({
      id: s.id, name_en: s.name_en, name_kn: s.name_kn,
      doctors: (s.doctor_specialisations ?? []).filter((x: Any) => x.doctors?.active && x.doctors?.accepting_bookings).length,
    }));
  }

  private async withRatings(docs: Any[]): Promise<DoctorCard[]> {
    if (!docs.length) return [];
    const ratings = check(await this.sb.from("doctor_ratings").select("doctor_id, avg_rating, ratings")
      .in("doctor_id", docs.map((d) => d.id)), "ratings") as Any[];
    const byId = new Map(ratings.map((r) => [r.doctor_id, r]));
    return docs.map((d) => ({
      id: d.id, full_name: d.full_name, qualifications: d.qualifications, fee_inr: d.fee_inr, slot_minutes: d.slot_minutes,
      avg_rating: byId.get(d.id)?.avg_rating != null ? Number(byId.get(d.id).avg_rating) : null,
      ratings: byId.get(d.id)?.ratings ?? 0,
    }));
  }

  async doctors(specialisationId: string): Promise<DoctorCard[]> {
    const rows = check(await this.sb.from("doctor_specialisations")
      .select("doctors(id, full_name, qualifications, fee_inr, slot_minutes, active, accepting_bookings)")
      .eq("specialisation_id", specialisationId), "doctors") as Any[];
    const docs = rows.map((r) => r.doctors).filter((d) => d?.active && d?.accepting_bookings)
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
    return this.withRatings(docs);
  }

  async doctor(id: string): Promise<DoctorCard | null> {
    const d = check(await this.sb.from("doctors").select("id, full_name, qualifications, fee_inr, slot_minutes")
      .eq("id", id).eq("active", true).eq("accepting_bookings", true).maybeSingle(), "doctor");
    return d ? (await this.withRatings([d]))[0] : null;
  }

  async slotCounts(doctorId: string, fromDay: string, days: number) {
    const rows = check(await this.sb.rpc("slot_counts", { p_doctor: doctorId, p_from: fromDay, p_days: days }), "slotCounts") as Any[];
    return rows.map((r) => ({ day: String(r.day).slice(0, 10), free: Number(r.free) }));
  }

  async slots(doctorId: string, day: string): Promise<Slot[]> {
    return check(await this.sb.rpc("available_slots", { p_doctor: doctorId, p_day: day }), "slots") as Slot[];
  }

  async holdSlot(contactId: string, patientId: string, doctorId: string, specialisationId: string | null, slotStart: string): Promise<HoldResult> {
    const { data, error } = await this.sb.rpc("hold_slot", {
      p_contact: contactId, p_patient: patientId, p_doctor: doctorId, p_specialisation: specialisationId, p_slot_start: slotStart,
    });
    if (error) {
      const reason = /SLOT_UNAVAILABLE|PATIENT_NOT_FOUND|DOCTOR_NOT_FOUND/.exec(error.message)?.[0];
      if (reason) return { ok: false, reason };
      throw new Error(`holdSlot: ${error.message}`);
    }
    return { ok: true, appointment_id: (data as Any).id };
  }

  // ---------------------------------------------------------------- appointments & payments
  async appointment(id: string): Promise<AppointmentView | null> {
    const r = check(await this.sb.from("appointments").select(APPT_SELECT).eq("id", id).maybeSingle(), "appointment");
    return r ? toView(r) : null;
  }

  async extendHold(appointmentId: string, until: Date) {
    check(await this.sb.from("appointments").update({ hold_expires_at: until.toISOString() })
      .eq("id", appointmentId).eq("status", "held"), "extendHold");
  }

  async openPayment(appointmentId: string) {
    return check(await this.sb.from("payments").select("link_url").eq("appointment_id", appointmentId).eq("status", "created")
      .not("link_url", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle(), "openPayment") as { link_url: string } | null;
  }

  async createPayment(appointmentId: string, linkId: string, url: string, amountInr: number) {
    check(await this.sb.from("payments").insert({ appointment_id: appointmentId, link_id: linkId, link_url: url, amount_inr: amountInr }), "createPayment");
  }

  async upcoming(contactId: string, now: Date): Promise<AppointmentView[]> {
    const rows = check(await this.sb.from("appointments").select(APPT_SELECT).eq("contact_id", contactId).eq("status", "confirmed")
      .gt("slot_end", now.toISOString()).order("slot_start").limit(10), "upcoming") as Any[];
    return rows.map(toView);
  }

  async recent(contactId: string, patientId: string): Promise<AppointmentView[]> {
    const rows = check(await this.sb.from("appointments").select(APPT_SELECT).eq("contact_id", contactId).eq("patient_id", patientId)
      .in("status", ["confirmed", "completed", "no_show"]).order("slot_start", { ascending: false }).limit(9), "recent") as Any[];
    return rows.map(toView);
  }

  async setMeet(appointmentId: string, link: string | null, eventId: string | null) {
    check(await this.sb.from("appointments").update({ meet_link: link, calendar_event_id: eventId }).eq("id", appointmentId), "setMeet");
  }

  // ---------------------------------------------------------------- documents
  async countDocuments(appointmentId: string): Promise<number> {
    const { count, error } = await this.sb.from("documents").select("id", { count: "exact", head: true }).eq("appointment_id", appointmentId);
    if (error) throw new Error(`countDocuments: ${error.message}`);
    return count ?? 0;
  }

  async upload(path: string, bytes: Uint8Array, mime: string) {
    const { error } = await this.sb.storage.from("documents").upload(path, bytes, { contentType: mime, upsert: false });
    if (error) throw new Error(`upload: ${error.message}`);
  }

  async saveDocument(d: { patient_id: string; appointment_id: string | null; storage_path: string; file_name: string | null; mime_type: string; size_bytes: number }) {
    check(await this.sb.from("documents").insert({ ...d, source: "whatsapp" }), "saveDocument");
  }

  // ---------------------------------------------------------------- prescriptions
  async prescriptions(contactId: string): Promise<RxSummary[]> {
    const rows = check(await this.sb.from("prescriptions")
      .select("id, code, issued_at, patients!inner(full_name, contact_id), doctors(full_name)")
      .eq("patients.contact_id", contactId).order("issued_at", { ascending: false }).limit(10), "prescriptions") as Any[];
    return rows.map((r) => ({ id: r.id, code: r.code, issued_at: r.issued_at, patient_name: r.patients.full_name, doctor_name: r.doctors?.full_name ?? "" }));
  }

  async rxForNotify(id: string): Promise<RxNotifyView | null> {
    const r = check(await this.sb.from("prescriptions")
      .select("id, code, issued_at, patients(full_name, contact_id, contacts(wa_id, lang, last_inbound_at)), doctors(full_name)")
      .eq("id", id).maybeSingle(), "rxForNotify") as Any;
    if (!r) return null;
    const c = r.patients?.contacts ?? {};
    return {
      id: r.id, code: r.code, issued_at: r.issued_at, patient_name: r.patients?.full_name ?? "", doctor_name: r.doctors?.full_name ?? "",
      contact_id: r.patients?.contact_id, wa_id: c.wa_id, lang: (c.lang ?? "kn") as Lang, last_inbound_at: c.last_inbound_at ?? null,
    };
  }

  async ensureRxToken(prescriptionId: string, days: number): Promise<string> {
    const r = check(await this.sb.from("prescriptions").select("access_token, token_expires_at").eq("id", prescriptionId).single(), "rxToken") as Any;
    const now = this.now();
    if (r.access_token && r.token_expires_at && new Date(r.token_expires_at).getTime() > now.getTime() + 24 * 3600_000) return r.access_token;
    const token = randomToken(24);
    check(await this.sb.from("prescriptions").update({
      access_token: token, token_expires_at: new Date(now.getTime() + days * 86400_000).toISOString(),
    }).eq("id", prescriptionId), "rxTokenIssue");
    return token;
  }

  // ---------------------------------------------------------------- requests & feedback
  async createRequest(r: {
    type: string; contact_id: string; patient_id?: string | null; appointment_id?: string | null;
    message?: string | null; media_path?: string | null; media_mime?: string | null;
  }) {
    return check(await this.sb.from("requests").insert(r).select("code").single(), "createRequest") as { code: string };
  }

  async request(id: string): Promise<RequestView | null> {
    const r = check(await this.sb.from("requests").select("id, code, type, contact_id, contacts(wa_id, lang, last_inbound_at)")
      .eq("id", id).maybeSingle(), "request") as Any;
    if (!r) return null;
    return { id: r.id, code: r.code, type: r.type, contact_id: r.contact_id, wa_id: r.contacts.wa_id, lang: r.contacts.lang, last_inbound_at: r.contacts.last_inbound_at };
  }

  async feedbackTarget(appointmentId: string, contactId: string) {
    const a = check(await this.sb.from("appointments").select("id, patients(full_name), doctors(full_name), feedback(id)")
      .eq("id", appointmentId).eq("contact_id", contactId).in("status", ["confirmed", "completed"]).maybeSingle(), "feedbackTarget") as Any;
    if (!a) return null;
    const fb = Array.isArray(a.feedback) ? a.feedback.length > 0 : !!a.feedback;
    return { patient_name: a.patients?.full_name ?? "", doctor_name: a.doctors?.full_name ?? "", already: fb };
  }

  async saveFeedback(appointmentId: string, rating: number) {
    check(await this.sb.from("feedback").upsert({ appointment_id: appointmentId, rating }, { onConflict: "appointment_id", ignoreDuplicates: true }), "saveFeedback");
  }

  async saveFeedbackComment(appointmentId: string, comment: string) {
    check(await this.sb.from("feedback").update({ comment }).eq("appointment_id", appointmentId).is("comment", null), "saveFeedbackComment");
  }

  // ---------------------------------------------------------------- scheduler
  async pendingPayments(olderThanMinutes: number, maxAgeHours: number, limit: number) {
    const now = this.now().getTime();
    const olderThan = new Date(now - olderThanMinutes * 60_000).toISOString();
    const newerThan = new Date(now - maxAgeHours * 3600_000).toISOString();
    return check(
      await this.sb.from("payments")
        .select("link_id, appointment_id")
        .eq("status", "created")
        .not("link_id", "is", null)
        .lte("created_at", olderThan)
        .gte("created_at", newerThan)
        .order("created_at", { ascending: true })
        .limit(limit),
      "pendingPayments",
    ) as { link_id: string; appointment_id: string }[];
  }

  /** Atomically mark that a payment-failed/expired message was sent so we only send it once per appointment. */
  async claimPaymentFailedNotify(appointmentId: string): Promise<boolean> {
    const rows = check(
      await this.sb.from("appointments")
        .update({ payment_failed_notified_at: this.now().toISOString() })
        .eq("id", appointmentId)
        .is("payment_failed_notified_at", null)
        .select("id"),
      "claimPaymentFailedNotify",
    ) as { id: string }[];
    return rows.length > 0;
  }

  async hasNewerActiveAppointment(contactId: string, appointmentId: string): Promise<boolean> {
    const cur = check(
      await this.sb.from("appointments").select("created_at").eq("id", appointmentId).maybeSingle(),
      "appointmentCreatedAt",
    ) as { created_at: string } | null;
    if (!cur?.created_at) return false;
    const { count, error } = await this.sb.from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("contact_id", contactId)
      .neq("id", appointmentId)
      .in("status", ["held", "confirmed"])
      .gt("created_at", cur.created_at);
    if (error) throw new Error(`hasNewerActiveAppointment: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async expireHolds(): Promise<string[]> {
    const rows = check(await this.sb.rpc("expire_holds"), "expireHolds") as Any[];
    return rows.map((r) => r.appointment_id);
  }

  async dueReminders(now: Date, withinMinutes: number): Promise<AppointmentView[]> {
    const rows = check(await this.sb.from("appointments").select(APPT_SELECT).eq("status", "confirmed")
      .gt("slot_start", now.toISOString()).lte("slot_start", new Date(now.getTime() + withinMinutes * 60_000).toISOString())
      .limit(200), "dueReminders") as Any[];
    return rows.map(toView);
  }

  async markReminders(appointmentId: string, minutes: number[]) {
    const r = check(await this.sb.from("appointments").select("reminders_sent").eq("id", appointmentId).single(), "markReminders") as Any;
    const merged = Array.from(new Set([...(r.reminders_sent ?? []), ...minutes]));
    check(await this.sb.from("appointments").update({ reminders_sent: merged }).eq("id", appointmentId), "markReminders");
  }

  async missingMeet(now: Date): Promise<AppointmentView[]> {
    const rows = check(await this.sb.from("appointments").select(APPT_SELECT).eq("status", "confirmed").is("meet_link", null)
      .gt("slot_end", now.toISOString()).limit(50), "missingMeet") as Any[];
    return rows.map(toView);
  }

  async dueFeedback(now: Date, delayMinutes: number): Promise<AppointmentView[]> {
    const cutoff = new Date(now.getTime() - delayMinutes * 60_000).toISOString();
    const oldest = new Date(now.getTime() - 2 * 86400_000).toISOString();
    const rows = check(await this.sb.from("appointments").select(APPT_SELECT).in("status", ["confirmed", "completed"])
      .is("feedback_requested_at", null).lte("slot_end", cutoff).gt("slot_end", oldest).limit(100), "dueFeedback") as Any[];
    return rows.map(toView);
  }

  async markFeedbackRequested(appointmentId: string) {
    check(await this.sb.from("appointments").update({ feedback_requested_at: this.now().toISOString() }).eq("id", appointmentId), "markFeedbackRequested");
  }

  // ---------------------------------------------------------------- webhook bookkeeping (not part of Repo)
  /** Records an inbound message id; returns false if we've already processed it (Meta retries webhooks). */
  async claimInbound(waMessageId: string, waId: string, kind: string, body: unknown): Promise<boolean> {
    const { error } = await this.sb.from("message_log").insert({ wa_message_id: waMessageId, direction: "in", kind, body: { from: waId, ...(body as object) } });
    if (!error) return true;
    if (error.code === "23505") return false;   // unique violation → duplicate delivery
    throw new Error(`claimInbound: ${error.message}`);
  }

  async logOutbound(e: { to: string; kind: string; payload: unknown; messageId: string | null; error?: string }) {
    await this.sb.from("message_log").insert({
      wa_message_id: e.messageId, direction: "out", kind: e.kind, body: e.payload, status: e.error ? "failed" : "sent", error: e.error ?? null,
    });
  }

  async updateStatus(waMessageId: string, status: string, error?: string) {
    await this.sb.from("message_log").update({ status, ...(error ? { error } : {}) }).eq("wa_message_id", waMessageId);
  }

  async confirmPayment(linkId: string, paymentId: string, amountInr: number, raw: unknown) {
    return check(await this.sb.rpc("confirm_payment", { p_link_id: linkId, p_payment_id: paymentId, p_amount_inr: amountInr, p_raw: raw }), "confirmPayment") as
      { result: string; appointment_id?: string; reason?: string };
  }

  async markPaymentLink(linkId: string, status: "expired" | "cancelled") {
    await this.sb.from("payments").update({ status }).eq("link_id", linkId).eq("status", "created");
  }

  /** Validates a dashboard user's access token (sent by the web app) and returns the user id. */
  async userIdFromJwt(jwt: string): Promise<string | null> {
    const { data, error } = await this.sb.auth.getUser(jwt);
    return error || !data.user ? null : data.user.id;
  }

  async staff(userId: string) {
    return check(await this.sb.from("staff").select("user_id, role, doctor_id, active").eq("user_id", userId).maybeSingle(), "staff") as
      { user_id: string; role: "admin" | "staff" | "doctor"; doctor_id: string | null; active: boolean } | null;
  }

  async prescriptionDoctor(id: string): Promise<string | null> {
    const r = check(await this.sb.from("prescriptions").select("doctor_id").eq("id", id).maybeSingle(), "prescriptionDoctor") as Any;
    return r?.doctor_id ?? null;
  }
}
