"use server";
// Working hours & leave: used by doctors (own schedule) and admins (any doctor). RLS enforces the same rule.
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { addDays } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { back, str } from "@/lib/util";

async function guard(doctorId: string) {
  const me = await requireRole("admin", "doctor");
  if (me.role === "doctor" && me.doctorId !== doctorId) throw new Error("You can only change your own schedule.");
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function addHours(fd: FormData) {
  const doctorId = str(fd, "doctor_id");
  const returnTo = str(fd, "return_to") || "/doctor/availability";
  await guard(doctorId);
  const days = fd.getAll("weekday").map(Number).filter((d) => d >= 0 && d <= 6);
  const start = str(fd, "start_time");
  const end = str(fd, "end_time");
  if (!days.length) back(returnTo, { err: "Choose at least one day." });
  if (!TIME.test(start) || !TIME.test(end) || end <= start) back(returnTo, { err: "End time must be after start time." });
  const sb = await createClient();
  const { error } = await sb.from("doctor_hours").insert(days.map((weekday) => ({ doctor_id: doctorId, weekday, start_time: start, end_time: end })));
  if (error) back(returnTo, { err: error.message });
  revalidatePath(returnTo.split("?")[0]);
  back(returnTo, { ok: "Working hours added. New slots are live in WhatsApp." });
}

export async function deleteHours(fd: FormData) {
  const doctorId = str(fd, "doctor_id");
  const returnTo = str(fd, "return_to") || "/doctor/availability";
  await guard(doctorId);
  const sb = await createClient();
  const { error } = await sb.from("doctor_hours").delete().eq("id", str(fd, "id")).eq("doctor_id", doctorId);
  if (error) back(returnTo, { err: error.message });
  revalidatePath(returnTo.split("?")[0]);
  back(returnTo, { ok: "Removed." });
}

export async function addLeave(fd: FormData) {
  const doctorId = str(fd, "doctor_id");
  const returnTo = str(fd, "return_to") || "/doctor/availability";
  await guard(doctorId);
  const from = str(fd, "from_day");
  const to = str(fd, "to_day") || from;
  const fromTime = str(fd, "from_time");
  const toTime = str(fd, "to_time");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) back(returnTo, { err: "Check the leave dates." });
  // Whole days unless both times are given (then: from_day from_time → to_day to_time).
  const startsAt = new Date(`${from}T${TIME.test(fromTime) ? fromTime : "00:00"}:00+05:30`);
  const endsAt = TIME.test(fromTime) && TIME.test(toTime)
    ? new Date(`${to}T${toTime}:00+05:30`)
    : new Date(`${addDays(to, 1)}T00:00:00+05:30`);
  if (endsAt <= startsAt) back(returnTo, { err: "Leave must end after it starts." });
  const sb = await createClient();
  const { error } = await sb.from("doctor_leave").insert({
    doctor_id: doctorId, starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), reason: str(fd, "reason") || null,
  });
  if (error) back(returnTo, { err: error.message });
  revalidatePath(returnTo.split("?")[0]);
  back(returnTo, { ok: "Leave saved. Those slots are now hidden from WhatsApp. Existing bookings are not changed — ask the front desk to reschedule them." });
}

export async function deleteLeave(fd: FormData) {
  const doctorId = str(fd, "doctor_id");
  const returnTo = str(fd, "return_to") || "/doctor/availability";
  await guard(doctorId);
  const sb = await createClient();
  const { error } = await sb.from("doctor_leave").delete().eq("id", str(fd, "id")).eq("doctor_id", doctorId);
  if (error) back(returnTo, { err: error.message });
  revalidatePath(returnTo.split("?")[0]);
  back(returnTo, { ok: "Leave removed." });
}
