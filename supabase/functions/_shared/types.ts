// Domain types + the data-access interface used by the bot, notifications and scheduler.
// The real implementation (SupabaseRepo) lives in repo.ts; tests use an in-memory fake.
import type { Lang } from "./util.ts";
import type { Messenger } from "./whatsapp.ts";
import type { PaymentGateway, PhonePeOrderStatus } from "./phonepe.ts";
import type { MeetProvider } from "./google.ts";

export type Settings = {
  clinic_name: string;
  short_name: string;
  pharmacy_name: string;
  pharmacy_whatsapp: string | null;
  clinic_alert_whatsapp: string | null;
  booking_days_ahead: number;
  booking_cutoff_minutes: number;
  hold_minutes: number;
  reminder_minutes: number[];
  feedback_delay_minutes: number;
  min_ratings_to_show: number;
  max_upload_mb: number;
  max_files_per_booking: number;
  rx_link_days: number;
  timezone: string;
};

export type Contact = {
  id: string;
  wa_id: string;
  profile_name: string | null;
  lang: Lang;
  consent_at: string | null;
  last_inbound_at: string | null;
};

export type Patient = { id: string; code: string; full_name: string; age: number | null; gender: string | null; relation: string };
export type NewPatient = { full_name: string; age: number; gender: string; relation: string };

export type Specialisation = { id: string; name_en: string; name_kn: string; doctors: number };

export type DoctorCard = {
  id: string;
  full_name: string;
  qualifications: string;
  fee_inr: number;
  slot_minutes: number;
  avg_rating: number | null;
  ratings: number;
};

export type Slot = { slot_start: string; slot_end: string };

export type AppointmentStatus = "held" | "confirmed" | "completed" | "cancelled" | "expired" | "no_show";

export type AppointmentView = {
  id: string;
  code: string;
  contact_id: string;
  patient_id: string;
  doctor_id: string;
  slot_start: string;
  slot_end: string;
  status: AppointmentStatus;
  hold_expires_at: string | null;
  confirmed_at: string | null;
  fee_inr: number;
  meet_link: string | null;
  calendar_event_id: string | null;
  reminders_sent: number[];
  payment_failed_notified_at?: string | null;
  patient_name: string;
  patient_code: string;
  doctor_name: string;
  doctor_google_email: string | null;
  doctor_whatsapp: string | null;
  wa_id: string;
  lang: Lang;
  last_inbound_at: string | null;
};

export type RxSummary = { id: string; code: string; patient_name: string; doctor_name: string; issued_at: string };

export type RxNotifyView = RxSummary & { contact_id: string; wa_id: string; lang: Lang; last_inbound_at: string | null };

export type RequestView = {
  id: string; code: string; type: string; contact_id: string;
  wa_id: string; lang: Lang; last_inbound_at: string | null;
};

export type HoldResult = { ok: true; appointment_id: string } | { ok: false; reason: string };

export type SessionData = {
  flow?: "book" | "followup";
  draft?: { patientId?: string; specId?: string; doctorId?: string; day?: string; apptId?: string };
  np?: { name?: string; age?: number; gender?: string };
  fu?: { patientId?: string | null; appointmentId?: string | null };
  fb?: { appointmentId: string };
};
export type Session = { state: string; data: SessionData; updated_at: string };

export interface Repo {
  settings(): Promise<Settings>;

  // contacts & conversation
  upsertContact(waId: string, profileName?: string): Promise<Contact>;
  setContact(id: string, patch: { lang?: Lang; consent_at?: string }): Promise<void>;
  getSession(contactId: string): Promise<Session | null>;
  saveSession(contactId: string, state: string, data: SessionData): Promise<void>;

  // family profiles
  patients(contactId: string): Promise<Patient[]>;
  createPatient(contactId: string, p: NewPatient): Promise<Patient>;

  // directory & slots
  specialisations(): Promise<Specialisation[]>;
  doctors(specialisationId: string): Promise<DoctorCard[]>;
  doctor(id: string): Promise<DoctorCard | null>;
  slotCounts(doctorId: string, fromDay: string, days: number): Promise<{ day: string; free: number }[]>;
  slots(doctorId: string, day: string): Promise<Slot[]>;
  holdSlot(contactId: string, patientId: string, doctorId: string, specialisationId: string | null, slotStart: string): Promise<HoldResult>;

  // appointments & payments
  appointment(id: string): Promise<AppointmentView | null>;
  extendHold(appointmentId: string, until: Date): Promise<void>;
  openPayment(appointmentId: string): Promise<{ link_url: string } | null>;
  createPayment(appointmentId: string, linkId: string, url: string, amountInr: number): Promise<void>;
  upcoming(contactId: string, now: Date): Promise<AppointmentView[]>;
  recent(contactId: string, patientId: string): Promise<AppointmentView[]>;
  setMeet(appointmentId: string, link: string | null, eventId: string | null): Promise<void>;

  // documents
  countDocuments(appointmentId: string): Promise<number>;
  upload(path: string, bytes: Uint8Array, mime: string): Promise<void>;
  saveDocument(d: { patient_id: string; appointment_id: string | null; storage_path: string; file_name: string | null; mime_type: string; size_bytes: number }): Promise<void>;

  // prescriptions
  prescriptions(contactId: string): Promise<RxSummary[]>;
  rxForNotify(id: string): Promise<RxNotifyView | null>;
  ensureRxToken(prescriptionId: string, days: number): Promise<string>;

  // requests, feedback
  createRequest(r: {
    type: string; contact_id: string; patient_id?: string | null; appointment_id?: string | null;
    message?: string | null; media_path?: string | null; media_mime?: string | null;
  }): Promise<{ code: string }>;
  request(id: string): Promise<RequestView | null>;
  feedbackTarget(appointmentId: string, contactId: string): Promise<{ patient_name: string; doctor_name: string; already: boolean } | null>;
  saveFeedback(appointmentId: string, rating: number): Promise<void>;
  saveFeedbackComment(appointmentId: string, comment: string): Promise<void>;

  // scheduler & payments
  expireHolds(): Promise<string[]>;
  pendingPayments(olderThanMinutes: number, maxAgeHours: number, limit: number): Promise<{ link_id: string; appointment_id: string }[]>;
  confirmPayment(linkId: string, paymentId: string, amountInr: number, raw: unknown): Promise<{ result: string; appointment_id?: string; reason?: string }>;
  markPaymentLink(linkId: string, status: "expired" | "cancelled"): Promise<void>;
  claimPaymentFailedNotify(appointmentId: string): Promise<boolean>;
  hasNewerActiveAppointment(contactId: string, appointmentId: string): Promise<boolean>;
  dueReminders(now: Date, withinMinutes: number): Promise<AppointmentView[]>;
  markReminders(appointmentId: string, minutes: number[]): Promise<void>;
  missingMeet(now: Date): Promise<AppointmentView[]>;
  dueFeedback(now: Date, delayMinutes: number): Promise<AppointmentView[]>;
  markFeedbackRequested(appointmentId: string): Promise<void>;
}

export interface MediaFetcher {
  downloadMedia(mediaId: string): Promise<{ bytes: Uint8Array; mime: string; size: number }>;
}

export interface PaymentStatusChecker {
  isConfigured?(): boolean;
  getOrderStatus?(merchantOrderId: string): Promise<PhonePeOrderStatus>;
}

/** Everything the bot / notifications need. Injected so tests can swap in fakes. */
export type Deps = {
  repo: Repo;
  wa: Messenger;
  pay: PaymentGateway & PaymentStatusChecker;
  media: MediaFetcher;
  meet: MeetProvider | null;
  siteUrl: string;       // public site, e.g. https://drtrimurthy.in
  now: () => Date;
  newId: () => string;
  log?: (msg: string, extra?: unknown) => void;
};
