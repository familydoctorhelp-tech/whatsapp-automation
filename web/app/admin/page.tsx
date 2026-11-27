import Link from "next/link";
import { Empty, Flash, PageHead, Pill } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { addDays, dayStartIso, fmt, localDay } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { sp, type SearchParams } from "@/lib/util";

export default async function Overview({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("admin", "staff");
  const q = await sp(searchParams);
  const sb = await createClient();
  const today = localDay();
  const start = dayStartIso(today);
  const end = dayStartIso(addDays(today, 1));

  const [appts, held, openReq, paid, offline, reqs] = await Promise.all([
    sb.from("appointments").select("id, code, slot_start, status, meet_link, patients(full_name), doctors(full_name)")
      .gte("slot_start", start).lt("slot_start", end).in("status", ["confirmed", "completed", "no_show"]).order("slot_start"),
    sb.from("appointments").select("id", { count: "exact", head: true }).eq("status", "held").gt("hold_expires_at", new Date().toISOString()),
    sb.from("requests").select("id", { count: "exact", head: true }).neq("status", "resolved"),
    sb.from("payments").select("amount_inr").eq("status", "paid").gte("paid_at", start).lt("paid_at", end),
    sb.from("doctors").select("id, full_name").eq("active", true).eq("accepting_bookings", false),
    sb.from("requests").select("id, code, type, created_at, message, patients(full_name)").neq("status", "resolved").order("created_at").limit(6),
  ]);
  type A = { id: string; code: string; slot_start: string; status: string; meet_link: string | null; patients: { full_name: string } | null; doctors: { full_name: string } | null };
  const list = (appts.data ?? []) as unknown as A[];
  const revenue = (paid.data ?? []).reduce((s, p) => s + (p.amount_inr ?? 0), 0);
  type R = { id: string; code: string; type: string; created_at: string; message: string | null; patients: { full_name: string } | null };

  return (
    <>
      <PageHead title="Today" sub={fmt.date(new Date())} />
      <Flash ok={q("ok")} err={q("err")} />
      <div className="kpis">
        <div className="kpi"><div className="l">Consultations today</div><div className="v">{list.length}</div></div>
        <div className="kpi"><div className="l">Completed</div><div className="v">{list.filter((a) => a.status === "completed").length}</div></div>
        <div className="kpi"><div className="l">Awaiting payment now</div><div className="v">{held.count ?? 0}</div></div>
        <div className="kpi"><div className="l">Collected today</div><div className="v">{fmt.inr(revenue)}</div></div>
        <div className="kpi"><div className="l">Open requests</div><div className="v">{openReq.count ?? 0}</div></div>
      </div>
      {(offline.data ?? []).length > 0 && (
        <div className="notice">Offline (not taking bookings): {(offline.data ?? []).map((d) => d.full_name).join(", ")}</div>
      )}
      <div className="grid2">
        <div className="card">
          <div className="row between"><h2>Today&apos;s schedule</h2><Link href="/admin/appointments" className="small">All appointments →</Link></div>
          {list.length === 0 ? <Empty>No consultations today.</Empty> : (
            <div className="tbl"><table>
              <thead><tr><th>Time</th><th>Patient</th><th>Doctor</th><th>Status</th></tr></thead>
              <tbody>{list.map((a) => (
                <tr key={a.id}>
                  <td className="nowrap"><Link href={`/admin/appointments/${a.id}`}><b>{fmt.time(a.slot_start)}</b></Link><div className="small muted">{a.code}</div></td>
                  <td>{a.patients?.full_name}</td>
                  <td>{a.doctors?.full_name}</td>
                  <td><Pill s={a.status} />{a.status === "confirmed" && !a.meet_link && <div className="small" style={{ color: "var(--red)" }}>No Meet link</div>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
        <div className="card">
          <div className="row between"><h2>Waiting for a reply</h2><Link href="/admin/requests" className="small">All →</Link></div>
          {(reqs.data ?? []).length === 0 ? <Empty>Nothing waiting. 🎉</Empty> : (
            <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none" }}>
              {((reqs.data ?? []) as unknown as R[]).map((r) => (
                <li key={r.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                  <div className="row between"><Link href={`/admin/requests#${r.code}`}><b>{r.code}</b></Link><Pill s={r.type} /></div>
                  <div className="small">{r.patients?.full_name ?? "—"} · <span className="muted">{fmt.dateTime(r.created_at)}</span></div>
                  {r.message && <div className="small muted">{r.message.slice(0, 120)}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
