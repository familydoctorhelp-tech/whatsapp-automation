import { revalidatePath } from "next/cache";
import { SubmitButton } from "@/components/client";
import { Flash, PageHead } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { back, num, sp, str, type SearchParams } from "@/lib/util";

const PAGE = "/admin/settings";

async function saveSettings(fd: FormData) {
  "use server";
  await requireRole("admin");
  const int = (k: string, min: number, max: number, dflt: number) => {
    const v = num(fd, k);
    return v === null ? dflt : Math.min(max, Math.max(min, Math.round(v)));
  };
  const reminders = str(fd, "reminder_minutes").split(/[ ,]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 1440);
  const normalizeWa = (raw: string) => {
    const digits = raw.replace(/\D/g, "");
    return digits.length === 10 ? `91${digits}` : digits;
  };
  const pharmacy = normalizeWa(str(fd, "pharmacy_whatsapp"));
  if (pharmacy && !/^[0-9]{10,15}$/.test(pharmacy)) back(PAGE, { err: "Pharmacy WhatsApp number: digits with country code, e.g. 919876543210." });
  const alertWa = normalizeWa(str(fd, "clinic_alert_whatsapp"));
  if (alertWa && !/^[0-9]{10,15}$/.test(alertWa)) back(PAGE, { err: "Clinic alert WhatsApp number: digits with country code, e.g. 919876543210." });
  const sb = await createClient();
  const { error } = await sb.from("settings").update({
    pharmacy_name: str(fd, "pharmacy_name").slice(0, 60) || "GVK Herbals Pharmacy",
    pharmacy_whatsapp: pharmacy || null,
    clinic_alert_whatsapp: alertWa || null,
    booking_days_ahead: int("booking_days_ahead", 1, 60, 7),
    booking_cutoff_minutes: int("booking_cutoff_minutes", 0, 1440, 30),
    hold_minutes: int("hold_minutes", 16, 60, 16),
    reminder_minutes: reminders.length ? [...new Set(reminders)].sort((a, b) => b - a) : [60, 15],
    feedback_delay_minutes: int("feedback_delay_minutes", 0, 1440, 60),
    min_ratings_to_show: int("min_ratings_to_show", 1, 100, 5),
    max_upload_mb: int("max_upload_mb", 1, 16, 5),
    max_files_per_booking: int("max_files_per_booking", 0, 20, 5),
    rx_link_days: int("rx_link_days", 1, 365, 30),
    updated_at: new Date().toISOString(),
  }).eq("id", true);
  if (error) back(PAGE, { err: error.message });
  revalidatePath(PAGE);
  back(PAGE, { ok: "Settings saved." });
}

export default async function Settings({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("admin");
  const q = await sp(searchParams);
  const sb = await createClient();
  const { data: s } = await sb.from("settings").select("*").single();
  if (!s) return null;

  return (
    <>
      <PageHead title="Settings" sub="Clinic-wide rules for booking, reminders and the pharmacy handoff." />
      <Flash ok={q("ok")} err={q("err")} />
      <form action={saveSettings} className="stack">
        <div className="card">
          <h2>Pharmacy handoff & alerts</h2>
          <div className="form-grid">
            <div><label className="f">Pharmacy name (shown to patients)</label><input name="pharmacy_name" defaultValue={s.pharmacy_name} /></div>
            <div><label className="f">Pharmacy WhatsApp number</label><input name="pharmacy_whatsapp" defaultValue={s.pharmacy_whatsapp ?? ""} placeholder="919876543210" /></div>
            <div><label className="f">Clinic alert WhatsApp number (new bookings & requests, no health details)</label><input name="clinic_alert_whatsapp" defaultValue={s.clinic_alert_whatsapp ?? ""} placeholder="919876543210" /></div>
          </div>
        </div>
        <div className="card">
          <h2>Booking</h2>
          <div className="form-grid">
            <div><label className="f">Patients can book up to (days ahead)</label><input name="booking_days_ahead" type="number" min={1} max={60} defaultValue={s.booking_days_ahead} /></div>
            <div><label className="f">Same-day cut-off (minutes before slot)</label><input name="booking_cutoff_minutes" type="number" min={0} max={1440} defaultValue={s.booking_cutoff_minutes} /></div>
            <div><label className="f">Hold a slot while paying (minutes, min 16)</label><input name="hold_minutes" type="number" min={16} max={60} defaultValue={s.hold_minutes} /></div>
            <div><label className="f">Max report files per booking</label><input name="max_files_per_booking" type="number" min={0} max={20} defaultValue={s.max_files_per_booking} /></div>
            <div><label className="f">Max file size from WhatsApp (MB)</label><input name="max_upload_mb" type="number" min={1} max={16} defaultValue={s.max_upload_mb} /></div>
          </div>
        </div>
        <div className="card">
          <h2>Messages</h2>
          <div className="form-grid">
            <div><label className="f">Reminders (minutes before, comma-separated)</label><input name="reminder_minutes" defaultValue={(s.reminder_minutes as number[]).join(", ")} /></div>
            <div><label className="f">Ask for feedback (minutes after the slot)</label><input name="feedback_delay_minutes" type="number" min={0} max={1440} defaultValue={s.feedback_delay_minutes} /></div>
            <div><label className="f">Show a doctor&apos;s rating after (ratings)</label><input name="min_ratings_to_show" type="number" min={1} max={100} defaultValue={s.min_ratings_to_show} /></div>
            <div><label className="f">Prescription links valid for (days)</label><input name="rx_link_days" type="number" min={1} max={365} defaultValue={s.rx_link_days} /></div>
          </div>
        </div>
        <div><SubmitButton>Save settings</SubmitButton></div>
      </form>
    </>
  );
}
