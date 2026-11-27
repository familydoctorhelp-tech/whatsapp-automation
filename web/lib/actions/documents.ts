"use server";
// Upload a report / old prescription from the dashboards (SOW 3.9). Patients upload through WhatsApp instead.
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { back, str } from "@/lib/util";

const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
const WEB_MAX_MB = 4;   // hosting request-size limit; WhatsApp uploads allow up to settings.max_upload_mb

export async function uploadDocument(fd: FormData) {
  const me = await requireRole("admin", "staff", "doctor");
  const patientId = str(fd, "patient_id");
  const appointmentId = str(fd, "appointment_id") || null;
  const returnTo = str(fd, "return_to") || "/";
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) back(returnTo, { err: "Choose a file to upload." });
  const ext = TYPES[file.type];
  if (!ext) back(returnTo, { err: "Only PDF, JPG or PNG files are allowed." });
  if (file.size > WEB_MAX_MB * 1024 * 1024) back(returnTo, { err: `Files must be ${WEB_MAX_MB} MB or smaller.` });

  // Permission check through RLS: can this user see this patient?
  const sb = await createClient();
  const { data: patient } = await sb.from("patients").select("id").eq("id", patientId).maybeSingle();
  if (!patient) back(returnTo, { err: "Patient not found." });

  const path = `patients/${patientId}/${crypto.randomUUID()}.${ext}`;
  const { error: upErr } = await adminClient().storage.from("documents").upload(path, await file.arrayBuffer(), { contentType: file.type });
  if (upErr) back(returnTo, { err: upErr.message });
  const { error } = await sb.from("documents").insert({
    patient_id: patientId, appointment_id: appointmentId, source: me.role === "doctor" ? "doctor" : "admin",
    storage_path: path, file_name: file.name.slice(0, 120), mime_type: file.type, size_bytes: file.size, uploaded_by: me.userId,
  });
  if (error) {
    await adminClient().storage.from("documents").remove([path]);
    back(returnTo, { err: error.message });
  }
  revalidatePath(returnTo.split("?")[0]);
  back(returnTo, { ok: "File uploaded." });
}
