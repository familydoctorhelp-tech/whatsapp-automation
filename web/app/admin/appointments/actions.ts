"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { notify } from "@/lib/notify";
import { createClient } from "@/lib/supabase/server";
import { back, dbMessage, str } from "@/lib/util";

const page = (id: string) => `/admin/appointments/${id}`;

export async function cancelAppointment(fd: FormData) {
  await requireRole("admin", "staff");
  const id = str(fd, "id");
  const reason = str(fd, "reason").slice(0, 300);
  const sb = await createClient();
  const { data, error } = await sb.from("appointments").update({ status: "cancelled", cancel_reason: reason || null })
    .eq("id", id).in("status", ["held", "confirmed"]).select("id, status").maybeSingle();
  if (error) back(page(id), { err: dbMessage(error) });
  if (!data) back(page(id), { err: "Only held or confirmed appointments can be cancelled." });
  revalidatePath(page(id));
  if (str(fd, "tell_patient") === "1") {
    const err = await notify({ kind: "appointment_cancelled", appointment_id: id, reason });
    if (err) back(page(id), { err: `Cancelled, but the WhatsApp message failed: ${err}` });
  }
  back(page(id), { ok: "Appointment cancelled. If it was paid, refund it in the Razorpay dashboard, then mark the payment refunded below." });
}

export async function rescheduleAppointment(fd: FormData) {
  await requireRole("admin", "staff");
  const id = str(fd, "id");
  const slot = str(fd, "slot_start");
  if (!slot) back(page(id), { err: "Choose a new time." });
  const sb = await createClient();
  const { error } = await sb.rpc("reschedule_appointment", { p_appointment: id, p_new_start: slot });
  if (error) back(page(id), { err: dbMessage(error) });
  revalidatePath(page(id));
  const err = await notify({ kind: "appointment_rescheduled", appointment_id: id });
  if (err) back(page(id), { err: `Rescheduled, but the WhatsApp/Meet update failed: ${err}` });
  back(page(id), { ok: "Rescheduled. The patient has been told on WhatsApp and the Meet invite was moved." });
}

export async function markRefunded(fd: FormData) {
  await requireRole("admin", "staff");
  const id = str(fd, "appointment_id");
  const sb = await createClient();
  const { error } = await sb.from("payments").update({ status: "refunded" }).eq("id", str(fd, "payment_id")).eq("status", "paid");
  if (error) back(page(id), { err: dbMessage(error) });
  revalidatePath(page(id));
  back(page(id), { ok: "Payment marked as refunded." });
}

export async function retryMeet(fd: FormData) {
  await requireRole("admin", "staff");
  const id = str(fd, "id");
  const err = await notify({ kind: "meet_retry", appointment_id: id });
  revalidatePath(page(id));
  if (err) back(page(id), { err: `Could not create the Meet link: ${err}` });
  back(page(id), { ok: "Meet link ready and sent to the patient." });
}
