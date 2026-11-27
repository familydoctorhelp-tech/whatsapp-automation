"use server";
import { revalidatePath } from "next/cache";
import { requireDoctor } from "@/lib/auth";
import { notify } from "@/lib/notify";
import { createClient } from "@/lib/supabase/server";
import { back, dbMessage, str } from "@/lib/util";

/** The "offline" switch: instantly hides this doctor's slots in WhatsApp (SOW 3.4). */
export async function setAccepting(fd: FormData) {
  await requireDoctor();
  const accepting = str(fd, "accepting") === "1";
  const sb = await createClient();
  const { error } = await sb.rpc("set_accepting_bookings", { p_accepting: accepting });
  const to = str(fd, "return_to") || "/doctor";
  if (error) back(to, { err: dbMessage(error) });
  revalidatePath("/doctor");
  back(to, { ok: accepting ? "You're online — new bookings are open." : "You're offline — no new bookings until you switch back." });
}

export async function setStatus(fd: FormData) {
  await requireDoctor();
  const id = str(fd, "appointment_id");
  const status = str(fd, "status");
  const sb = await createClient();
  const { error } = await sb.rpc("doctor_set_appointment_status", { p_appointment: id, p_status: status });
  const to = `/doctor/appointments/${id}`;
  if (error) back(to, { err: dbMessage(error) });
  revalidatePath(to);
  back(to, { ok: status === "no_show" ? "Marked as no-show." : "Marked as completed." });
}

/** Create or update the prescription for one appointment, then (optionally) send it on WhatsApp. */
export async function savePrescription(fd: FormData) {
  const me = await requireDoctor();
  const appointmentId = str(fd, "appointment_id");
  const to = `/doctor/appointments/${appointmentId}`;
  const sb = await createClient();

  const { data: appt } = await sb.from("appointments").select("id, patient_id, doctor_id, status").eq("id", appointmentId).maybeSingle();
  if (!appt || appt.doctor_id !== me.doctorId) back(to, { err: "Appointment not found." });
  if (!["confirmed", "completed"].includes(appt.status)) back(to, { err: "Prescriptions can only be written for confirmed or completed appointments." });

  const col = (k: string) => fd.getAll(k).map((v) => String(v).trim());
  const meds = col("medicine");
  const items = meds.map((medicine, i) => ({
    position: i + 1, medicine: medicine.slice(0, 120), dose: col("dose")[i] || null, frequency: col("frequency")[i] || null,
    duration: col("duration")[i] || null, instructions: col("instructions")[i] || null,
  })).filter((x) => x.medicine).map((x, i) => ({ ...x, position: i + 1 }));
  if (!items.length) back(to, { err: "Add at least one medicine." });

  const fields = {
    diagnosis: str(fd, "diagnosis").slice(0, 300) || null,
    advice: str(fd, "advice").slice(0, 2000) || null,
    follow_up_on: /^\d{4}-\d{2}-\d{2}$/.test(str(fd, "follow_up_on")) ? str(fd, "follow_up_on") : null,
  };

  const { data: existing } = await sb.from("prescriptions").select("id").eq("appointment_id", appointmentId).maybeSingle();
  let rxId: string;
  if (existing) {
    rxId = existing.id;
    const { error } = await sb.from("prescriptions").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", rxId);
    if (error) back(to, { err: error.message });
    const del = await sb.from("prescription_items").delete().eq("prescription_id", rxId);
    if (del.error) back(to, { err: del.error.message });
  } else {
    const { data, error } = await sb.from("prescriptions")
      .insert({ appointment_id: appointmentId, patient_id: appt.patient_id, doctor_id: me.doctorId, ...fields }).select("id").single();
    if (error || !data) back(to, { err: error?.message ?? "Could not save." });
    rxId = data.id;
  }
  const ins = await sb.from("prescription_items").insert(items.map((x) => ({ ...x, prescription_id: rxId })));
  if (ins.error) back(to, { err: ins.error.message });

  if (appt.status === "confirmed") await sb.rpc("doctor_set_appointment_status", { p_appointment: appointmentId, p_status: "completed" });
  revalidatePath(to);

  if (str(fd, "send") === "1") {
    const err = await notify({ kind: "prescription_ready", prescription_id: rxId });
    if (err) back(to, { err: `Prescription saved, but the WhatsApp message failed: ${err}` });
    back(to, { ok: "Prescription saved and sent to the patient on WhatsApp." });
  }
  back(to, { ok: "Prescription saved." });
}
