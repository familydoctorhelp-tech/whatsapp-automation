// WhatsApp conversation engine (SOW 3.1–3.3, 3.9–3.11, 3.14).
// Stateless per message: state lives in bot_sessions. Interactive reply ids carry their own data
// ("dr:<uuid>", "sl:<epoch-ms>") and are always re-validated against the patient's own records.
import { isEmergency, LANG_WORDS, MENU_WORDS, RELATIONS, relationLabel, t } from "../i18n.ts";
import { feedbackList, notifyClinic } from "../notifier.ts";
import { addDays, fmtDate, fmtDay, fmtTime, localDay } from "../time.ts";
import { clip, firstName, isUuid, type Lang } from "../util.ts";
import type { Inbound, ListRow } from "../whatsapp.ts";
import type { AppointmentView, Contact, Deps, Patient, SessionData } from "../types.ts";

const PAGE = 9;                    // rows per page; the 10th row is "More ▸"
const ALLOWED_MIME: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
const ALLOWED_AUDIO_MIME: Record<string, string> = {
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/amr": "amr", "audio/wav": "wav", "audio/x-m4a": "m4a",
};
const NAME_RE = /^[\p{L}\p{M} .'-]{2,80}$/u;

const BOOKING_STATES = new Set([
  "pick.patient", "np.gender", "np.relation", "book.spec", "book.doctor", "book.date", "book.slot", "book.docs", "book.pay",
]);

function baseMime(mime: string): string {
  return (mime ?? "").split(";")[0].trim().toLowerCase();
}

type Ctx = { d: Deps; c: Contact; lang: Lang; to: string; state: string; data: SessionData };

export async function handleInbound(d: Deps, msg: Inbound): Promise<void> {
  const c = await d.repo.upsertContact(msg.waId, msg.profileName);
  const sess = await d.repo.getSession(c.id);
  const fresh = sess && d.now().getTime() - new Date(sess.updated_at).getTime() < 24 * 3600_000;
  const ctx: Ctx = { d, c, lang: c.lang, to: c.wa_id, state: fresh ? sess!.state : "menu", data: fresh ? sess!.data ?? {} : {} };
  await route(ctx, msg);
}

async function save(ctx: Ctx, state: string, data: SessionData = ctx.data) {
  ctx.state = state;
  ctx.data = data;
  await ctx.d.repo.saveSession(ctx.c.id, state, data);
}

// ---------------------------------------------------------------- routing

async function route(ctx: Ctx, msg: Inbound) {
  const id = msg.reply?.id ?? "";
  const text = (msg.text ?? "").trim();

  // Emergency check runs first without resetting state or dropping text (so help.note / fu.note still save).
  if (msg.type === "text" && text && isEmergency(text)) {
    const emergencyText = ctx.c.consent_at ? t(ctx.lang, "emergency") : `${t("kn", "emergency")}\n\n${t("en", "emergency")}`;
    await ctx.d.wa.text(ctx.to, emergencyText);
    await notifyClinic(ctx.d, "Emergency keyword", `Patient contact ${ctx.to} triggered emergency guidance`);
    if (ctx.state !== "help.note" && ctx.state !== "fu.note") return;
  }

  if (id.startsWith("lang:")) return chooseLanguage(ctx, id === "lang:en" ? "en" : "kn");

  if (!ctx.c.consent_at) {
    if (id === "consent:yes") {
      const at = ctx.d.now().toISOString();
      await ctx.d.repo.setContact(ctx.c.id, { consent_at: at });
      ctx.c.consent_at = at;
      return menu(ctx);
    }
    if (ctx.state === "consent") return askConsent(ctx, true);
    return welcome(ctx);
  }

  if (id === "menu" || MENU_WORDS.test(text)) return menu(ctx);
  if (id === "menu:lang" || (!id && LANG_WORDS.test(text))) return askLanguage(ctx);
  if (id) return onReply(ctx, id);
  if (msg.type === "media" && msg.media) return onMedia(ctx, msg.media);
  if (msg.type === "text" && text) return onText(ctx, text);
  return repromptCurrentStep(ctx);
}

async function onReply(ctx: Ctx, id: string) {
  const [k, a = "", b = "", c = ""] = id.split(":");
  switch (k) {
    case "menu":
      if (a === "book") return startBooking(ctx);
      if (a === "appts") return showUpcoming(ctx);
      if (a === "rx") return pickPrescription(ctx, "rx");
      if (a === "pharmacy") return pickPrescription(ctx, "ph");
      if (a === "followup") return startFollowUp(ctx);
      if (a === "help") return askHelp(ctx);
      return menu(ctx);
    case "pt": return a === "new" ? startNewPatient(ctx) : selectPatient(ctx, a);
    case "gen": return onGender(ctx, a);
    case "rel": return onRelation(ctx, a);
    case "sp": return onSpecialisation(ctx, a);
    case "dr": return onDoctor(ctx, a);
    case "dt": return showSlots(ctx, a, 0);
    case "sl": return onSlot(ctx, Number(a));
    case "more":
      if (a === "sp") return showSpecialisations(ctx, Number(b) || 0);
      if (a === "dr") return showDoctors(ctx, b, Number(c) || 0);
      if (a === "sl") return showSlots(ctx, b, Number(c) || 0);
      return menu(ctx, true);
    case "docs": return sendPayment(ctx, ctx.data.draft?.apptId);
    case "pay": return sendPayment(ctx, a);
    case "ap": return showAppointment(ctx, a);
    case "apc": return requestChange(ctx, a, "cancel");
    case "apr": return requestChange(ctx, a, "reschedule");
    case "rx": return sendPrescriptionLink(ctx, a);
    case "ph": return sendPharmacyLink(ctx, a);
    case "fa": return onFollowAppointment(ctx, a);
    case "fbs": return askRating(ctx, a);
    case "fb": return onRating(ctx, a, Number(b));
    default: return menu(ctx, true);
  }
}

async function onText(ctx: Ctx, text: string) {
  switch (ctx.state) {
    case "np.name": return onName(ctx, text);
    case "np.age": return onAge(ctx, text);
    case "fu.note": return saveFollowUp(ctx, text);
    case "help.note": return saveHelp(ctx, text);
    case "fb.comment": return saveFeedbackComment(ctx, text);
    case "book.docs": return askDocs(ctx);
    default:
      if (BOOKING_STATES.has(ctx.state) || ctx.state === "fu.appt") {
        return ctx.d.wa.text(ctx.to, t(ctx.lang, "tapOptionPrompt"));
      }
      return menu(ctx, true);
  }
}

async function repromptCurrentStep(ctx: Ctx) {
  if (BOOKING_STATES.has(ctx.state) || ["np.name", "np.age", "fu.appt", "fu.note", "help.note", "fb.comment"].includes(ctx.state)) {
    return ctx.d.wa.text(ctx.to, t(ctx.lang, "voiceNotSupportedStep"));
  }
  return menu(ctx, true);
}

// ---------------------------------------------------------------- welcome, language, consent, menu

async function welcome(ctx: Ctx) {
  await ctx.d.wa.buttons(ctx.to,
    `${t("kn", "welcome")}\n\n${t("en", "welcome")}\n\n${t("kn", "chooseLanguage")}`,
    [{ id: "lang:kn", title: "ಕನ್ನಡ" }, { id: "lang:en", title: "English" }]);
  await save(ctx, "lang", {});
}

async function askLanguage(ctx: Ctx) {
  await ctx.d.wa.buttons(ctx.to, t("kn", "chooseLanguage"), [{ id: "lang:kn", title: "ಕನ್ನಡ" }, { id: "lang:en", title: "English" }]);
  await save(ctx, "lang", {});
}

async function chooseLanguage(ctx: Ctx, lang: Lang) {
  await ctx.d.repo.setContact(ctx.c.id, { lang });
  ctx.lang = lang;
  ctx.c.lang = lang;
  if (!ctx.c.consent_at) return askConsent(ctx, false);
  return menu(ctx);
}

async function askConsent(ctx: Ctx, again: boolean) {
  const body = (again ? t(ctx.lang, "consentNeeded") + "\n\n" : "") + t(ctx.lang, "consent", { url: `${ctx.d.siteUrl}/privacy` });
  await ctx.d.wa.buttons(ctx.to, body, [{ id: "consent:yes", title: t(ctx.lang, "consentBtn") }]);
  await save(ctx, "consent", {});
}

async function menu(ctx: Ctx, notUnderstood = false) {
  const L = ctx.lang;
  const row = (id: string, title: Parameters<typeof t>[1], desc: Parameters<typeof t>[1]): ListRow =>
    ({ id, title: t(L, title), description: t(L, desc) });
  await ctx.d.wa.list(ctx.to,
    (notUnderstood ? t(L, "notUnderstood") + "\n\n" : "") + t(L, "menuBody"),
    t(L, "menuButton"),
    [{
      rows: [
        row("menu:book", "mBook", "mBookD"),
        row("menu:appts", "mAppts", "mApptsD"),
        row("menu:rx", "mRx", "mRxD"),
        row("menu:followup", "mFollow", "mFollowD"),
        row("menu:pharmacy", "mPharmacy", "mPharmacyD"),
        row("menu:help", "mHelp", "mHelpD"),
        row("menu:lang", "mLang", "mLangD"),
      ],
    }],
    { header: t(L, "menuHeader"), footer: t(L, "tagline") });
  await save(ctx, "menu", {});
}

async function expired(ctx: Ctx) {
  await ctx.d.wa.text(ctx.to, t(ctx.lang, "expiredChoice"));
  return menu(ctx);
}

/** Show at most 10 rows; beyond that, 9 per page plus a "More ▸" row. */
function paginate(rows: ListRow[], page: number, moreId: (next: number) => string, lang: Lang): ListRow[] {
  if (rows.length <= 10) return rows;
  const slice = rows.slice(page * PAGE, page * PAGE + PAGE);
  if ((page + 1) * PAGE < rows.length) slice.push({ id: moreId(page + 1), title: t(lang, "more") });
  return slice;
}

// ---------------------------------------------------------------- choose / add family member

async function startBooking(ctx: Ctx) {
  await save(ctx, "pick.patient", { flow: "book", draft: {} });
  return askPatient(ctx);
}

async function startFollowUp(ctx: Ctx) {
  await save(ctx, "pick.patient", { flow: "followup", fu: {} });
  const people = await ctx.d.repo.patients(ctx.c.id);
  if (!people.length) {
    await save(ctx, "fu.note", { flow: "followup", fu: { patientId: null, appointmentId: null } });
    return ctx.d.wa.text(ctx.to, t(ctx.lang, "askFollowNote"));
  }
  return askPatient(ctx, people);
}

async function askPatient(ctx: Ctx, known?: Patient[]) {
  const L = ctx.lang;
  const people = known ?? await ctx.d.repo.patients(ctx.c.id);
  if (!people.length) return startNewPatient(ctx);
  const rows: ListRow[] = people.slice(0, 9).map((p) => ({
    id: `pt:${p.id}`,
    title: p.full_name,
    description: t(L, "personD", { relation: relationLabel(L, p.relation), age: p.age ?? "–", code: p.code }),
  }));
  rows.push({ id: "pt:new", title: t(L, "addPerson"), description: t(L, "addPersonD") });
  await ctx.d.wa.list(ctx.to, t(L, ctx.data.flow === "followup" ? "whoForFollow" : "whoFor"), t(L, "choosePerson"), [{ rows }]);
}

async function startNewPatient(ctx: Ctx) {
  if (!ctx.data.flow) ctx.data.flow = "book";
  await save(ctx, "np.name", { ...ctx.data, np: {} });
  await ctx.d.wa.text(ctx.to, t(ctx.lang, "askName"));
}

async function onName(ctx: Ctx, text: string) {
  const name = text.replace(/\s+/g, " ").trim();
  if (!NAME_RE.test(name)) return ctx.d.wa.text(ctx.to, t(ctx.lang, "badName"));
  await save(ctx, "np.age", { ...ctx.data, np: { name } });
  await ctx.d.wa.text(ctx.to, t(ctx.lang, "askAge"));
}

const KN_DIGITS = "೦೧೨೩೪೫೬೭೮೯";
function parseAge(text: string): number | null {
  const ascii = text.replace(/[೦-೯]/g, (ch) => String(KN_DIGITS.indexOf(ch)));
  const m = ascii.match(/^\s*(\d{1,3})\s*(y|yr|yrs|year|years|ವರ್ಷ)?\.?\s*$/i);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 0 && n <= 120 ? n : null;
}

async function onAge(ctx: Ctx, text: string) {
  const age = parseAge(text);
  if (age === null) return ctx.d.wa.text(ctx.to, t(ctx.lang, "badAge"));
  await save(ctx, "np.gender", { ...ctx.data, np: { ...ctx.data.np, age } });
  const L = ctx.lang;
  await ctx.d.wa.buttons(ctx.to, t(L, "askGender"), [
    { id: "gen:female", title: t(L, "gFemale") }, { id: "gen:male", title: t(L, "gMale") }, { id: "gen:other", title: t(L, "gOther") },
  ]);
}

async function onGender(ctx: Ctx, g: string) {
  if (ctx.state !== "np.gender" || !["female", "male", "other"].includes(g)) return expired(ctx);
  await save(ctx, "np.relation", { ...ctx.data, np: { ...ctx.data.np, gender: g } });
  const L = ctx.lang;
  await ctx.d.wa.list(ctx.to, t(L, "askRelation"), t(L, "relationBtn"),
    [{ rows: RELATIONS.map((r) => ({ id: `rel:${r}`, title: relationLabel(L, r) })) }]);
}

async function onRelation(ctx: Ctx, r: string) {
  const np = ctx.data.np;
  if (ctx.state !== "np.relation" || !np?.name || np.age === undefined || !np.gender || !(RELATIONS as readonly string[]).includes(r)) {
    return expired(ctx);
  }
  const p = await ctx.d.repo.createPatient(ctx.c.id, { full_name: np.name, age: np.age, gender: np.gender, relation: r });
  await ctx.d.wa.text(ctx.to, t(ctx.lang, "personAdded", { name: p.full_name, code: p.code }));
  return afterPatient(ctx, p.id);
}

async function selectPatient(ctx: Ctx, patientId: string) {
  const people = await ctx.d.repo.patients(ctx.c.id);
  if (!people.some((p) => p.id === patientId)) return expired(ctx);
  return afterPatient(ctx, patientId);
}

async function afterPatient(ctx: Ctx, patientId: string) {
  const { np: _drop, ...rest } = ctx.data;
  if (ctx.data.flow === "followup") {
    await save(ctx, "fu.appt", { ...rest, fu: { patientId } });
    return showFollowAppointments(ctx, patientId);
  }
  await save(ctx, "book.spec", { ...rest, flow: "book", draft: { patientId } });
  return showSpecialisations(ctx, 0);
}

// ---------------------------------------------------------------- speciality → doctor → date → slot

async function showSpecialisations(ctx: Ctx, page: number) {
  const L = ctx.lang;
  if (!ctx.data.draft?.patientId) return startBooking(ctx);
  const specs = (await ctx.d.repo.specialisations()).filter((s) => s.doctors > 0);
  if (!specs.length) {
    await ctx.d.wa.text(ctx.to, t(L, "noSpecs"));
    return menu(ctx);
  }
  const rows = specs.map((s) => ({ id: `sp:${s.id}`, title: L === "kn" ? s.name_kn : s.name_en, description: t(L, "specD", { n: s.doctors }) }));
  await ctx.d.wa.list(ctx.to, t(L, "chooseSpec"), t(L, "specBtn"), [{ rows: paginate(rows, page, (n) => `more:sp:${n}`, L) }]);
  await save(ctx, "book.spec");
}

async function onSpecialisation(ctx: Ctx, specId: string) {
  if (!ctx.data.draft?.patientId || !isUuid(specId)) return expired(ctx);
  ctx.data.draft = { patientId: ctx.data.draft.patientId, specId };
  return showDoctors(ctx, specId, 0);
}

function ratingShort(d: { avg_rating: number | null; ratings: number }, min: number, L: Lang): string {
  return d.ratings >= min && d.avg_rating !== null ? `⭐${d.avg_rating}` : t(L, "newDoctor");
}

async function showDoctors(ctx: Ctx, specId: string, page: number) {
  const L = ctx.lang;
  if (!ctx.data.draft?.patientId) return expired(ctx);
  const [docs, specs, s] = await Promise.all([ctx.d.repo.doctors(specId), ctx.d.repo.specialisations(), ctx.d.repo.settings()]);
  const spec = specs.find((x) => x.id === specId);
  if (!spec) return expired(ctx);
  if (!docs.length) {
    await ctx.d.wa.text(ctx.to, t(L, "noDoctors"));
    return showSpecialisations(ctx, 0);
  }
  const rows = docs.map((d) => ({
    id: `dr:${d.id}`,
    title: d.full_name,
    description: t(L, "doctorD", { qual: clip(d.qualifications, 30), fee: d.fee_inr, rating: ratingShort(d, s.min_ratings_to_show, L) }),
  }));
  await ctx.d.wa.list(ctx.to, t(L, "chooseDoctor", { spec: L === "kn" ? spec.name_kn : spec.name_en }), t(L, "doctorBtn"),
    [{ rows: paginate(rows, page, (n) => `more:dr:${specId}:${n}`, L) }]);
  await save(ctx, "book.doctor", { ...ctx.data, draft: { ...ctx.data.draft, specId } });
}

async function onDoctor(ctx: Ctx, doctorId: string) {
  const L = ctx.lang;
  const draft = ctx.data.draft;
  if (!draft?.patientId || !isUuid(doctorId)) return expired(ctx);
  const [doc, s] = await Promise.all([ctx.d.repo.doctor(doctorId), ctx.d.repo.settings()]);
  if (!doc) return expired(ctx);
  const today = localDay(ctx.d.now(), s.timezone);
  const counts = (await ctx.d.repo.slotCounts(doctorId, today, s.booking_days_ahead + 1)).filter((x) => x.free > 0).slice(0, 10);
  const rating = doc.ratings >= s.min_ratings_to_show && doc.avg_rating !== null
    ? t(L, "ratingLine", { avg: doc.avg_rating, n: doc.ratings }) : t(L, "ratingNew");
  await save(ctx, "book.date", { ...ctx.data, draft: { ...draft, doctorId, day: undefined, apptId: undefined } });
  if (!counts.length) {
    return ctx.d.wa.buttons(ctx.to, t(L, "noDates", { name: doc.full_name, days: s.booking_days_ahead + 1 }), [
      { id: draft.specId ? `sp:${draft.specId}` : "menu:book", title: t(L, "otherDoctor") },
      { id: "menu", title: t(L, "menuBtn") },
    ]);
  }
  await ctx.d.wa.list(ctx.to,
    t(L, "doctorCard", { name: doc.full_name, qual: doc.qualifications, fee: doc.fee_inr, mins: doc.slot_minutes, rating }),
    t(L, "dateBtn"),
    [{ rows: counts.map((x) => ({ id: `dt:${x.day}`, title: fmtDay(x.day, L), description: t(L, "dateD", { n: x.free }) })) }]);
}

async function showSlots(ctx: Ctx, day: string, page: number) {
  const L = ctx.lang;
  const draft = ctx.data.draft;
  if (!draft?.patientId || !draft.doctorId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return expired(ctx);
  const [slots, doc] = await Promise.all([ctx.d.repo.slots(draft.doctorId, day), ctx.d.repo.doctor(draft.doctorId)]);
  if (!doc) return expired(ctx);
  if (!slots.length) {
    await ctx.d.wa.text(ctx.to, t(L, "noSlots"));
    return onDoctor(ctx, draft.doctorId);
  }
  const rows = slots.map((s) => ({
    id: `sl:${Date.parse(s.slot_start)}`,
    title: fmtTime(s.slot_start, L),
    description: t(L, "slotD", { mins: doc.slot_minutes }),
  }));
  await ctx.d.wa.list(ctx.to, t(L, "chooseSlot", { day: fmtDay(day, L), name: doc.full_name }), t(L, "slotBtn"),
    [{ rows: paginate(rows, page, (n) => `more:sl:${day}:${n}`, L) }]);
  await save(ctx, "book.slot", { ...ctx.data, draft: { ...draft, day } });
}

async function onSlot(ctx: Ctx, epochMs: number) {
  const draft = ctx.data.draft;
  if (!draft?.patientId || !draft.doctorId || !Number.isFinite(epochMs)) return expired(ctx);
  const slotStart = new Date(epochMs).toISOString();
  const res = await ctx.d.repo.holdSlot(ctx.c.id, draft.patientId, draft.doctorId, draft.specId ?? null, slotStart);
  if (!res.ok) {
    await ctx.d.wa.text(ctx.to, t(ctx.lang, "slotTaken"));
    const s = await ctx.d.repo.settings();
    return showSlots(ctx, draft.day ?? localDay(new Date(epochMs), s.timezone), 0);
  }
  await save(ctx, "book.docs", { ...ctx.data, draft: { ...draft, apptId: res.appointment_id } });
  return askDocs(ctx);
}

// ---------------------------------------------------------------- documents (SOW 3.9)

async function askDocs(ctx: Ctx) {
  await ctx.d.wa.buttons(ctx.to, t(ctx.lang, "askDocs"), [{ id: "docs:done", title: t(ctx.lang, "continue") }]);
}

async function onMedia(ctx: Ctx, media: NonNullable<Inbound["media"]>) {
  const L = ctx.lang;

  // Voice notes / audio: save only in Help or Follow-up; during booking keep the patient on their current step.
  if (media.kind === "audio") {
    if (ctx.state === "help.note" || ctx.state === "fu.note") return saveVoiceRequest(ctx, media);
    return ctx.d.wa.text(ctx.to, t(L, "voiceNotSupportedStep"));
  }

  const apptId = ctx.state === "book.docs" ? ctx.data.draft?.apptId : undefined;
  if (apptId && ctx.data.draft?.patientId) {
    const n = await storeUpload(ctx, apptId, ctx.data.draft.patientId, media);
    if (n === null) return;
    return ctx.d.wa.buttons(ctx.to, t(L, "docSaved", { n }), [{ id: "docs:done", title: t(L, "continue") }]);
  }
  // Outside a booking: attach to the next upcoming appointment, if there is one.
  const next = (await ctx.d.repo.upcoming(ctx.c.id, ctx.d.now()))[0];
  if (!next) {
    await ctx.d.wa.text(ctx.to, t(L, "docNoAppt"));
    return menu(ctx);
  }
  const n = await storeUpload(ctx, next.id, next.patient_id, media);
  if (n !== null) await ctx.d.wa.text(ctx.to, t(L, "docAttached", { code: next.code, name: next.patient_name }));
}

async function saveVoiceRequest(ctx: Ctx, media: NonNullable<Inbound["media"]>) {
  const L = ctx.lang;
  const s = await ctx.d.repo.settings();
  const declared = baseMime(media.mime);
  if (!ALLOWED_AUDIO_MIME[declared]) {
    return ctx.d.wa.text(ctx.to, t(L, "voiceTooBigOrBad", { mb: s.max_upload_mb }));
  }
  const file = await ctx.d.media.downloadMedia(media.id);
  const mime = baseMime(file.mime);
  if (!ALLOWED_AUDIO_MIME[mime] || file.size > s.max_upload_mb * 1024 * 1024) {
    return ctx.d.wa.text(ctx.to, t(L, "voiceTooBigOrBad", { mb: s.max_upload_mb }));
  }
  const path = `requests/${ctx.d.newId()}.${ALLOWED_AUDIO_MIME[mime]}`;
  await ctx.d.repo.upload(path, file.bytes, mime);
  const isFollowUp = ctx.state === "fu.note";
  const fu = ctx.data.fu ?? {};
  const r = await ctx.d.repo.createRequest({
    type: isFollowUp ? "follow_up" : "support",
    contact_id: ctx.c.id,
    patient_id: isFollowUp ? (fu.patientId ?? null) : null,
    appointment_id: isFollowUp ? (fu.appointmentId ?? null) : null,
    message: "[Voice note]",
    media_path: path,
    media_mime: mime,
  });
  await ctx.d.wa.text(ctx.to, t(L, isFollowUp ? "followSaved" : "helpSaved", { code: r.code }));
  await notifyClinic(ctx.d, isFollowUp ? "New follow-up" : "New help request", `Request ${r.code} (voice note)`);
  await save(ctx, "menu", {});
}

/** Validates, downloads and stores one file. Returns the new file count, or null if rejected. */
async function storeUpload(ctx: Ctx, apptId: string, patientId: string, media: NonNullable<Inbound["media"]>): Promise<number | null> {
  const L = ctx.lang;
  const s = await ctx.d.repo.settings();
  const count = await ctx.d.repo.countDocuments(apptId);
  if (count >= s.max_files_per_booking) {
    await ctx.d.wa.text(ctx.to, t(L, "docTooMany", { n: s.max_files_per_booking }));
    return null;
  }
  const declared = media.mime.split(";")[0].trim().toLowerCase();
  if (!ALLOWED_MIME[declared]) {
    await ctx.d.wa.text(ctx.to, t(L, "docBadType", { mb: s.max_upload_mb }));
    return null;
  }
  const file = await ctx.d.media.downloadMedia(media.id);
  const mime = file.mime.split(";")[0].trim().toLowerCase();
  if (!ALLOWED_MIME[mime] || file.size > s.max_upload_mb * 1024 * 1024) {
    await ctx.d.wa.text(ctx.to, t(L, "docBadType", { mb: s.max_upload_mb }));
    return null;
  }
  const path = `patients/${patientId}/${ctx.d.newId()}.${ALLOWED_MIME[mime]}`;
  await ctx.d.repo.upload(path, file.bytes, mime);
  await ctx.d.repo.saveDocument({
    patient_id: patientId, appointment_id: apptId, storage_path: path,
    file_name: media.filename ?? null, mime_type: mime, size_bytes: file.size,
  });
  return count + 1;
}

// ---------------------------------------------------------------- payment (SOW 3.12)

async function sendPayment(ctx: Ctx, apptId?: string) {
  const L = ctx.lang;
  const a = apptId && isUuid(apptId) ? await ctx.d.repo.appointment(apptId) : null;
  const now = ctx.d.now();
  if (!a || a.contact_id !== ctx.c.id || a.status !== "held" || !a.hold_expires_at || new Date(a.hold_expires_at) <= now) {
    await ctx.d.wa.text(ctx.to, t(L, "holdGone"));
    return menu(ctx);
  }

  let url = (await ctx.d.repo.openPayment(a.id))?.link_url ?? null;
  let holdUntil = new Date(a.hold_expires_at);
  if (!url) {
    // PhonePe v2 orders expire in 5–60 min: extend the hold if the patient spent time uploading.
    const minEnd = new Date(now.getTime() + 16 * 60_000);
    if (holdUntil < minEnd) {
      holdUntil = minEnd;
      await ctx.d.repo.extendHold(a.id, holdUntil);
    }
    const link = await ctx.d.pay.createLink({
      amountInr: a.fee_inr,
      referenceId: `${a.code}-${now.getTime().toString(36)}`,
      description: `Consultation ${a.code} · ${a.doctor_name}`,
      customerName: a.patient_name,
      customerContact: `+${ctx.c.wa_id}`,
      expireBy: holdUntil,
      notes: { appointment_id: a.id, appointment_code: a.code },
      callbackUrl: `${ctx.d.siteUrl}/paid`,
    });
    await ctx.d.repo.createPayment(a.id, link.id, link.url, a.fee_inr);
    url = link.url;
  }
  const mins = Math.max(1, Math.round((holdUntil.getTime() - now.getTime()) / 60_000));
  await ctx.d.wa.cta(ctx.to,
    t(L, "summary", { patient: a.patient_name, doctor: a.doctor_name, date: fmtDate(a.slot_start, L), time: fmtTime(a.slot_start, L), fee: a.fee_inr, mins }),
    t(L, "payBtn", { fee: a.fee_inr }), url);
  await save(ctx, "book.pay");
}

// ---------------------------------------------------------------- my appointments

async function ownAppointment(ctx: Ctx, id: string): Promise<AppointmentView | null> {
  if (!isUuid(id)) return null;
  const a = await ctx.d.repo.appointment(id);
  return a && a.contact_id === ctx.c.id ? a : null;
}

async function showUpcoming(ctx: Ctx) {
  const L = ctx.lang;
  const list = await ctx.d.repo.upcoming(ctx.c.id, ctx.d.now());
  if (!list.length) {
    await ctx.d.wa.buttons(ctx.to, t(L, "noUpcoming"), [{ id: "menu:book", title: t(L, "mBook") }, { id: "menu", title: t(L, "menuBtn") }]);
    return save(ctx, "menu", {});
  }
  await ctx.d.wa.list(ctx.to, t(L, "upcoming"), t(L, "apptBtn"), [{
    rows: list.slice(0, 10).map((a) => ({
      id: `ap:${a.id}`,
      title: `${a.code} · ${firstName(a.patient_name)}`,
      description: `${a.doctor_name} · ${fmtDate(a.slot_start, L)} ${fmtTime(a.slot_start, L)}`,
    })),
  }]);
  await save(ctx, "appts", {});
}

async function showAppointment(ctx: Ctx, id: string) {
  const L = ctx.lang;
  const a = await ownAppointment(ctx, id);
  if (!a || a.status !== "confirmed") return expired(ctx);
  const body = t(L, "apptDetail", { code: a.code, patient: a.patient_name, doctor: a.doctor_name, date: fmtDate(a.slot_start, L), time: fmtTime(a.slot_start, L) });
  if (a.meet_link) await ctx.d.wa.cta(ctx.to, body, t(L, "joinBtn"), a.meet_link);
  else await ctx.d.wa.text(ctx.to, body + t(L, "confirmedNoLink"));
  await ctx.d.wa.buttons(ctx.to, t(L, "apptActions"), [
    { id: `apc:${a.id}`, title: t(L, "cancelReq") },
    { id: `apr:${a.id}`, title: t(L, "rescheduleReq") },
    { id: "menu", title: t(L, "menuBtn") },
  ]);
}

async function requestChange(ctx: Ctx, id: string, type: "cancel" | "reschedule") {
  const a = await ownAppointment(ctx, id);
  if (!a || a.status !== "confirmed") return expired(ctx);
  const r = await ctx.d.repo.createRequest({ type, contact_id: ctx.c.id, patient_id: a.patient_id, appointment_id: a.id });
  await ctx.d.wa.text(ctx.to, t(ctx.lang, "requestSent", { code: r.code }));
  await notifyClinic(ctx.d, type === "cancel" ? "Cancel request" : "Reschedule request", `Request ${r.code} for ${a.code}`);
  await save(ctx, "menu", {});
}

// ---------------------------------------------------------------- prescriptions & pharmacy (SOW 3.8, 3.10)

async function pickPrescription(ctx: Ctx, mode: "rx" | "ph") {
  const L = ctx.lang;
  const list = await ctx.d.repo.prescriptions(ctx.c.id);
  if (!list.length) {
    if (mode === "rx") {
      await ctx.d.wa.buttons(ctx.to, t(L, "noRx"), [{ id: "menu", title: t(L, "menuBtn") }]);
      return save(ctx, "menu", {});
    }
    const s = await ctx.d.repo.settings();
    if (!s.pharmacy_whatsapp) return ctx.d.wa.text(ctx.to, t(L, "pharmacyMissing"));
    await ctx.d.wa.cta(ctx.to, t(L, "pharmacyDirect", { pharmacy: s.pharmacy_name }), t(L, "pharmacyChat"), `https://wa.me/${s.pharmacy_whatsapp}`);
    return save(ctx, "menu", {});
  }
  await ctx.d.wa.list(ctx.to, t(L, mode === "rx" ? "rxList" : "pharmacyPick"), t(L, "rxBtn"), [{
    rows: list.slice(0, 10).map((r) => ({
      id: `${mode}:${r.id}`,
      title: `${r.code} · ${firstName(r.patient_name)}`,
      description: t(L, "rxRowD", { doctor: r.doctor_name, date: fmtDate(r.issued_at, L) }),
    })),
  }]);
  await save(ctx, "rx", {});
}

async function ownPrescription(ctx: Ctx, id: string) {
  if (!isUuid(id)) return null;
  return (await ctx.d.repo.prescriptions(ctx.c.id)).find((r) => r.id === id) ?? null;
}

async function sendPrescriptionLink(ctx: Ctx, id: string) {
  const L = ctx.lang;
  const rx = await ownPrescription(ctx, id);
  if (!rx) return expired(ctx);
  const s = await ctx.d.repo.settings();
  const token = await ctx.d.repo.ensureRxToken(rx.id, s.rx_link_days);
  await ctx.d.wa.cta(ctx.to,
    t(L, "rxReady", { code: rx.code, patient: rx.patient_name, doctor: rx.doctor_name, date: fmtDate(rx.issued_at, L), days: s.rx_link_days }),
    t(L, "viewRxBtn"), `${ctx.d.siteUrl}/rx/${token}`);
}

async function sendPharmacyLink(ctx: Ctx, id: string) {
  const L = ctx.lang;
  const rx = await ownPrescription(ctx, id);
  if (!rx) return expired(ctx);
  const s = await ctx.d.repo.settings();
  if (!s.pharmacy_whatsapp) return ctx.d.wa.text(ctx.to, t(L, "pharmacyMissing"));
  const token = await ctx.d.repo.ensureRxToken(rx.id, s.rx_link_days);
  // The /pharmacy route logs the handoff, then opens WhatsApp pre-filled to the pharmacy.
  await ctx.d.wa.cta(ctx.to, t(L, "pharmacySend", { code: rx.code, pharmacy: s.pharmacy_name }), t(L, "pharmacyBtn"),
    `${ctx.d.siteUrl}/rx/${token}/pharmacy`);
}

// ---------------------------------------------------------------- follow-up & help (SOW 3.11)

async function showFollowAppointments(ctx: Ctx, patientId: string) {
  const L = ctx.lang;
  const recent = await ctx.d.repo.recent(ctx.c.id, patientId);
  if (!recent.length) {
    await save(ctx, "fu.note", { ...ctx.data, fu: { patientId, appointmentId: null } });
    return ctx.d.wa.text(ctx.to, t(L, "askFollowNote"));
  }
  const rows: ListRow[] = recent.slice(0, 9).map((a) => ({
    id: `fa:${a.id}`, title: `${a.code} · ${clip(a.doctor_name, 14)}`, description: `${fmtDate(a.slot_start, L)} ${fmtTime(a.slot_start, L)}`,
  }));
  rows.push({ id: "fa:none", title: t(L, "followNone"), description: t(L, "followNoneD") });
  await ctx.d.wa.list(ctx.to, t(L, "followPickAppt"), t(L, "apptBtn"), [{ rows }]);
}

async function onFollowAppointment(ctx: Ctx, id: string) {
  const fu = ctx.data.fu;
  if (ctx.data.flow !== "followup" || !fu?.patientId) return expired(ctx);
  let appointmentId: string | null = null;
  if (id !== "none") {
    const a = await ownAppointment(ctx, id);
    if (!a || a.patient_id !== fu.patientId) return expired(ctx);
    appointmentId = a.id;
  }
  await save(ctx, "fu.note", { ...ctx.data, fu: { ...fu, appointmentId } });
  await ctx.d.wa.text(ctx.to, t(ctx.lang, "askFollowNote"));
}

async function saveFollowUp(ctx: Ctx, text: string) {
  if (text.length < 3) return ctx.d.wa.text(ctx.to, t(ctx.lang, "noteTooShort"));
  const fu = ctx.data.fu ?? {};
  const r = await ctx.d.repo.createRequest({
    type: "follow_up", contact_id: ctx.c.id, patient_id: fu.patientId ?? null, appointment_id: fu.appointmentId ?? null, message: text.slice(0, 2000),
  });
  await ctx.d.wa.text(ctx.to, t(ctx.lang, "followSaved", { code: r.code }));
  await notifyClinic(ctx.d, "New follow-up", `Request ${r.code}`);
  await save(ctx, "menu", {});
}

async function askHelp(ctx: Ctx) {
  await save(ctx, "help.note", {});
  await ctx.d.wa.text(ctx.to, t(ctx.lang, "askHelp"));
}

async function saveHelp(ctx: Ctx, text: string) {
  if (text.length < 3) return ctx.d.wa.text(ctx.to, t(ctx.lang, "noteTooShort"));
  const r = await ctx.d.repo.createRequest({ type: "support", contact_id: ctx.c.id, message: text.slice(0, 2000) });
  await ctx.d.wa.text(ctx.to, t(ctx.lang, "helpSaved", { code: r.code }));
  await notifyClinic(ctx.d, "New help request", `Request ${r.code}`);
  await save(ctx, "menu", {});
}

// ---------------------------------------------------------------- feedback (SOW 3.14: genuine only)

async function askRating(ctx: Ctx, appointmentId: string) {
  const L = ctx.lang;
  const target = isUuid(appointmentId) ? await ctx.d.repo.feedbackTarget(appointmentId, ctx.c.id) : null;
  if (!target) return expired(ctx);
  if (target.already) return ctx.d.wa.text(ctx.to, t(L, "feedbackAlready"));
  await ctx.d.wa.list(ctx.to, t(L, "feedbackAsk", { patient: target.patient_name, doctor: target.doctor_name }), t(L, "feedbackBtn"),
    feedbackList(L, appointmentId));
}

async function onRating(ctx: Ctx, appointmentId: string, rating: number) {
  const L = ctx.lang;
  if (!isUuid(appointmentId) || !Number.isInteger(rating) || rating < 1 || rating > 5) return expired(ctx);
  const target = await ctx.d.repo.feedbackTarget(appointmentId, ctx.c.id);
  if (!target) return expired(ctx);
  if (target.already) return ctx.d.wa.text(ctx.to, t(L, "feedbackAlready"));
  await ctx.d.repo.saveFeedback(appointmentId, rating);
  await ctx.d.wa.text(ctx.to, t(L, "feedbackThanks"));
  await save(ctx, "fb.comment", { fb: { appointmentId } });
}

async function saveFeedbackComment(ctx: Ctx, text: string) {
  const id = ctx.data.fb?.appointmentId;
  if (id) await ctx.d.repo.saveFeedbackComment(id, text.slice(0, 1000));
  await ctx.d.wa.text(ctx.to, t(ctx.lang, "feedbackDone"));
  await save(ctx, "menu", {});
}

// exported for tests
export const _internals = { parseAge, paginate, addDays };
