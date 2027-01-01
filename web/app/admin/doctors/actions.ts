"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { inviteLogin, sendPasswordReset } from "@/lib/invite";
import { createClient } from "@/lib/supabase/server";
import { back, num, str } from "@/lib/util";

const SLOT_MINUTES = [10, 15, 20, 30, 45, 60];

function normalizeWa(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

function doctorFields(fd: FormData) {
  const fee = num(fd, "fee_inr");
  const slot = num(fd, "slot_minutes");
  const wa = normalizeWa(str(fd, "whatsapp_number"));
  return {
    full_name: str(fd, "full_name").slice(0, 80),
    qualifications: str(fd, "qualifications").slice(0, 120),
    registration_no: str(fd, "registration_no").slice(0, 60) || null,
    bio: str(fd, "bio").slice(0, 500) || null,
    fee_inr: fee !== null && fee >= 1 && fee <= 100000 ? Math.round(fee) : null,
    slot_minutes: slot !== null && SLOT_MINUTES.includes(slot) ? slot : 15,
    google_email: str(fd, "google_email").toLowerCase() || null,
    whatsapp_number: wa || null,
  };
}

function validateWa(wa: string | null): string | null {
  if (wa && !/^[0-9]{10,15}$/.test(wa)) return "WhatsApp number: digits with country code, e.g. 919876543210.";
  return null;
}

async function setSpecialisations(doctorId: string, ids: string[]) {
  const sb = await createClient();
  await sb.from("doctor_specialisations").delete().eq("doctor_id", doctorId);
  if (ids.length) {
    const { error } = await sb.from("doctor_specialisations").insert(ids.map((specialisation_id) => ({ doctor_id: doctorId, specialisation_id })));
    if (error) throw new Error(error.message);
  }
}

export async function createDoctor(fd: FormData) {
  await requireRole("admin");
  const f = doctorFields(fd);
  if (f.full_name.length < 3 || !f.qualifications) back("/admin/doctors", { err: "Name and qualifications are required." });
  if (f.fee_inr === null) back("/admin/doctors", { err: "Enter a consultation fee of at least ₹1." });
  const waErr = validateWa(f.whatsapp_number);
  if (waErr) back("/admin/doctors", { err: waErr });
  const sb = await createClient();
  const { data, error } = await sb.from("doctors").insert(f).select("id").single();
  if (error || !data) back("/admin/doctors", { err: error?.message ?? "Could not add doctor." });
  await setSpecialisations(data.id, fd.getAll("specialisation_id").map(String));
  const email = str(fd, "login_email");
  let note = "Doctor added. Now add their working hours below.";
  if (email) {
    const err = await inviteLogin(email, f.full_name, "doctor", data.id);
    note = err ? `Doctor added, but the login invite failed: ${err}` : "Doctor added and invited by email. Now add their working hours below.";
  }
  revalidatePath("/admin/doctors");
  redirect(`/admin/doctors/${data.id}?ok=${encodeURIComponent(note)}`);
}

export async function updateDoctor(fd: FormData) {
  await requireRole("admin");
  const id = str(fd, "id");
  const to = `/admin/doctors/${id}`;
  const f = doctorFields(fd);
  if (f.full_name.length < 3 || !f.qualifications || f.fee_inr === null) back(to, { err: "Name, qualifications and a fee of at least ₹1 are required." });
  const waErr = validateWa(f.whatsapp_number);
  if (waErr) back(to, { err: waErr });
  const sb = await createClient();
  const { error } = await sb.from("doctors").update({
    ...f, active: str(fd, "active") === "1", accepting_bookings: str(fd, "accepting_bookings") === "1",
  }).eq("id", id);
  if (error) back(to, { err: error.message });
  await setSpecialisations(id, fd.getAll("specialisation_id").map(String));
  revalidatePath(to);
  back(to, { ok: "Saved. Changes are live in WhatsApp." });
}

export async function inviteDoctor(fd: FormData) {
  await requireRole("admin");
  const id = str(fd, "id");
  const to = `/admin/doctors/${id}`;
  const err = await inviteLogin(str(fd, "email"), str(fd, "full_name"), "doctor", id);
  if (err) back(to, { err });
  revalidatePath(to);
  back(to, { ok: "Invite sent. The doctor sets a password from the email link." });
}

export async function resetLogin(fd: FormData) {
  await requireRole("admin");
  const to = str(fd, "return_to");
  const err = await sendPasswordReset(str(fd, "email"));
  if (err) back(to, { err });
  back(to, { ok: "Password reset link sent." });
}

export async function setLoginActive(fd: FormData) {
  const me = await requireRole("admin");
  const to = str(fd, "return_to");
  const userId = str(fd, "user_id");
  if (userId === me.userId) back(to, { err: "You can't deactivate your own login." });
  const sb = await createClient();
  const { error } = await sb.from("staff").update({ active: str(fd, "active") === "1" }).eq("user_id", userId);
  if (error) back(to, { err: error.message });
  revalidatePath(to.split("?")[0]);
  back(to, { ok: str(fd, "active") === "1" ? "Login re-activated." : "Login deactivated. They can no longer sign in." });
}
