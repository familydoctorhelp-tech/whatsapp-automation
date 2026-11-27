import { HoursEditor, LeaveEditor } from "@/components/Availability";
import { Flash, PageHead } from "@/components/ui";
import { requireDoctor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { sp, type SearchParams } from "@/lib/util";

export default async function Availability({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireDoctor();
  const q = await sp(searchParams);
  const sb = await createClient();
  const [{ data: hours }, { data: leave }] = await Promise.all([
    sb.from("doctor_hours").select("id, weekday, start_time, end_time").eq("doctor_id", me.doctorId),
    sb.from("doctor_leave").select("id, starts_at, ends_at, reason").eq("doctor_id", me.doctorId).gt("ends_at", new Date().toISOString()).order("starts_at"),
  ]);
  return (
    <>
      <PageHead title="Hours & leave" sub="Your weekly consultation hours and time off. Fees and slot length are set by the clinic admin." />
      <Flash ok={q("ok")} err={q("err")} />
      <div className="grid2">
        <HoursEditor doctorId={me.doctorId} hours={hours ?? []} returnTo="/doctor/availability" />
        <LeaveEditor doctorId={me.doctorId} leave={leave ?? []} returnTo="/doctor/availability" />
      </div>
    </>
  );
}
