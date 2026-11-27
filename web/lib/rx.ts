import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RxData } from "@/components/PrescriptionView";

const RX_SELECT =
  "id, code, issued_at, diagnosis, advice, follow_up_on, appointment_id, patient_id, access_token, token_expires_at, " +
  "doctors(full_name, qualifications, registration_no), patients(full_name, code, age, gender, contact_id), " +
  "prescription_items(position, medicine, dose, frequency, duration, instructions)";

// deno-lint-ignore no-explicit-any
type Any = any;

export type RxRow = RxData & { id: string; appointment_id: string; patient_id: string; access_token: string | null; token_expires_at: string | null };

export function toRx(r: Any): RxRow {
  return {
    id: r.id, code: r.code, issued_at: r.issued_at, diagnosis: r.diagnosis, advice: r.advice, follow_up_on: r.follow_up_on,
    appointment_id: r.appointment_id, patient_id: r.patient_id, access_token: r.access_token, token_expires_at: r.token_expires_at,
    doctor: r.doctors ?? { full_name: "", qualifications: "", registration_no: null },
    patient: r.patients ?? { full_name: "", code: "", age: null, gender: null },
    items: [...(r.prescription_items ?? [])].sort((a: Any, b: Any) => a.position - b.position),
  };
}

export async function rxQuery(sb: SupabaseClient, filter: { column: "id" | "appointment_id" | "access_token" | "patient_id"; value: string }) {
  const { data, error } = await sb.from("prescriptions").select(RX_SELECT).eq(filter.column, filter.value).order("issued_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map(toRx);
}
