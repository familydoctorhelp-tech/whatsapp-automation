import Link from "next/link";
import { SubmitButton } from "@/components/client";
import { Empty, Flash, PageHead, Pill, Tabs } from "@/components/ui";
import { requireDoctor } from "@/lib/auth";
import { addDays, dayStartIso, fmt, localDay } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { sp, type SearchParams } from "@/lib/util";
import { setAccepting } from "./actions";

export default async function DoctorHome({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireDoctor();
  const q = await sp(searchParams);
  const view = ["today", "upcoming", "past"].includes(q("view")) ? q("view") : "today";
  const sb = await createClient();
  const today = localDay();
  const start = dayStartIso(today);
  const end = dayStartIso(addDays(today, 1));

  let query = sb.from("appointments")
    .select("id, code, slot_start, slot_end, status, meet_link, patients(full_name, code, age, gender), prescriptions(id)")
    .eq("doctor_id", me.doctorId).in("status", ["confirmed", "completed", "no_show"]);
  if (view === "today") query = query.gte("slot_start", start).lt("slot_start", end).order("slot_start");
  else if (view === "upcoming") query = query.gte("slot_start", end).order("slot_start").limit(100);
  else query = query.lt("slot_start", start).order("slot_start", { ascending: false }).limit(100);

  const [{ data: rows }, { data: doc }] = await Promise.all([
    query,
    sb.from("doctors").select("full_name, accepting_bookings").eq("id", me.doctorId).single(),
  ]);
  type Row = { id: string; code: string; slot_start: string; status: string; meet_link: string | null;
    patients: { full_name: string; code: string; age: number | null; gender: string | null } | null; prescriptions: { id: string }[] | { id: string } | null };
  const list = (rows ?? []) as unknown as Row[];
  const hasRx = (r: Row) => (Array.isArray(r.prescriptions) ? r.prescriptions.length > 0 : !!r.prescriptions);

  return (
    <>
      <PageHead title={`Good day, ${doc?.full_name ?? me.fullName}`} sub="Your consultations. Patients' phone numbers are never shown here.">
        <form action={setAccepting}>
          <input type="hidden" name="accepting" value={doc?.accepting_bookings ? "0" : "1"} />
          <span className={`pill ${doc?.accepting_bookings ? "green" : "red"}`} style={{ marginRight: 8 }}>
            {doc?.accepting_bookings ? "Online · accepting bookings" : "Offline · bookings paused"}
          </span>
          <SubmitButton className="btn sm" confirm={doc?.accepting_bookings ? "Go offline? New bookings stop immediately." : undefined}>
            {doc?.accepting_bookings ? "Go offline" : "Go online"}
          </SubmitButton>
        </form>
      </PageHead>
      <Flash ok={q("ok")} err={q("err")} />
      <Tabs current={view} items={[
        { key: "today", href: "/doctor?view=today", label: "Today" },
        { key: "upcoming", href: "/doctor?view=upcoming", label: "Upcoming" },
        { key: "past", href: "/doctor?view=past", label: "Past" },
      ]} />
      <div className="card">
        {list.length === 0 ? <Empty>No consultations here.</Empty> : (
          <div className="tbl"><table>
            <thead><tr><th>When</th><th>Patient</th><th>Status</th><th>Prescription</th><th /></tr></thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id}>
                  <td className="nowrap"><b>{fmt.time(a.slot_start)}</b><div className="small muted">{fmt.shortDate(a.slot_start)} · {a.code}</div></td>
                  <td><b>{a.patients?.full_name}</b><div className="small muted">{[a.patients?.age != null ? `${a.patients.age} yrs` : null, a.patients?.gender, a.patients?.code].filter(Boolean).join(" · ")}</div></td>
                  <td><Pill s={a.status} /></td>
                  <td>{hasRx(a) ? <span className="pill green">Issued</span> : <span className="muted small">—</span>}</td>
                  <td className="nowrap" style={{ textAlign: "right" }}>
                    {a.meet_link && a.status === "confirmed" && <a className="btn sm primary" href={a.meet_link} target="_blank" rel="noopener">Join</a>}{" "}
                    <Link className="btn sm" href={`/doctor/appointments/${a.id}`}>Open</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
