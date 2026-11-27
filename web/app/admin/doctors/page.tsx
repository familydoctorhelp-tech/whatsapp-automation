import Link from "next/link";
import { DoctorForm } from "@/components/DoctorForm";
import { Empty, Flash, PageHead } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { fmt } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { sp, type SearchParams } from "@/lib/util";
import { createDoctor } from "./actions";

export default async function Doctors({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireRole("admin", "staff");
  const q = await sp(searchParams);
  const sb = await createClient();
  const [{ data }, { data: specs }, { data: ratings }, { data: logins }] = await Promise.all([
    sb.from("doctors").select("id, full_name, qualifications, fee_inr, slot_minutes, active, accepting_bookings, doctor_specialisations(specialisations(name_en)), doctor_hours(id)").order("full_name"),
    sb.from("specialisations").select("id, name_en, active").order("sort_order"),
    sb.from("doctor_ratings").select("doctor_id, avg_rating, ratings"),
    me.role === "admin" ? sb.from("staff").select("doctor_id, active").not("doctor_id", "is", null) : Promise.resolve({ data: [] as { doctor_id: string; active: boolean }[] }),
  ]);
  type D = { id: string; full_name: string; qualifications: string; fee_inr: number; slot_minutes: number; active: boolean; accepting_bookings: boolean;
    doctor_specialisations: { specialisations: { name_en: string } | null }[]; doctor_hours: { id: string }[] };
  const rows = (data ?? []) as unknown as D[];
  const rating = new Map((ratings ?? []).map((r) => [r.doctor_id, r]));
  const login = new Map((logins ?? []).map((l) => [l.doctor_id, l.active]));

  return (
    <>
      <PageHead title="Doctors" sub="The WhatsApp directory shows listed doctors who are online, with their fee and (once there are enough) genuine ratings." />
      <Flash ok={q("ok")} err={q("err")} />
      <div className="card" style={{ marginBottom: 16 }}>
        {rows.length === 0 ? <Empty>No doctors yet.</Empty> : (
          <div className="tbl"><table>
            <thead><tr><th>Doctor</th><th>Specialisations</th><th>Fee</th><th>Rating</th><th>Status</th>{me.role === "admin" && <th>Login</th>}</tr></thead>
            <tbody>{rows.map((d) => {
              const r = rating.get(d.id);
              return (
                <tr key={d.id}>
                  <td><Link href={`/admin/doctors/${d.id}`}><b>{d.full_name}</b></Link><div className="small muted">{d.qualifications}</div></td>
                  <td className="small">{d.doctor_specialisations.map((x) => x.specialisations?.name_en).filter(Boolean).join(", ") || <span style={{ color: "var(--red)" }}>None</span>}</td>
                  <td className="nowrap">{fmt.inr(d.fee_inr)}<div className="small muted">{d.slot_minutes} min</div></td>
                  <td className="small">{r ? `⭐ ${r.avg_rating} (${r.ratings})` : "—"}</td>
                  <td>
                    {!d.active ? <span className="pill grey">Not listed</span> : d.accepting_bookings ? <span className="pill green">Online</span> : <span className="pill red">Offline</span>}
                    {d.doctor_hours.length === 0 && <div className="small" style={{ color: "var(--red)" }}>No hours set</div>}
                  </td>
                  {me.role === "admin" && <td className="small">{login.has(d.id) ? (login.get(d.id) ? "Active" : "Deactivated") : <span className="muted">None</span>}</td>}
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </div>
      {me.role === "admin" && (
        <div className="card">
          <h2>Add a doctor</h2>
          <DoctorForm action={createDoctor} specs={specs ?? []} withLogin submit="Add doctor" />
        </div>
      )}
    </>
  );
}
