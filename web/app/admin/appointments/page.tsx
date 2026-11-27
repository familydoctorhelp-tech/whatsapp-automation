import Link from "next/link";
import { Empty, Flash, PageHead, Pill } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { addDays, dayStartIso, fmt, localDay } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { sp, type SearchParams } from "@/lib/util";

const STATUSES = ["confirmed", "completed", "held", "cancelled", "no_show", "expired"];

export default async function Appointments({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("admin", "staff");
  const q = await sp(searchParams);
  const today = localDay();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(q("from")) ? q("from") : today;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(q("to")) ? q("to") : addDays(today, 6);
  const status = STATUSES.includes(q("status")) ? q("status") : "";
  const doctor = q("doctor");
  const sb = await createClient();

  let query = sb.from("appointments")
    .select("id, code, slot_start, status, fee_inr, meet_link, patients(full_name, code), doctors(full_name), contacts(wa_id), payments(status)")
    .gte("slot_start", dayStartIso(from)).lt("slot_start", dayStartIso(addDays(to, 1))).order("slot_start").limit(500);
  query = status ? query.eq("status", status) : query.in("status", ["confirmed", "completed", "no_show", "held"]);
  if (doctor) query = query.eq("doctor_id", doctor);
  const [{ data }, { data: doctors }] = await Promise.all([query, sb.from("doctors").select("id, full_name").order("full_name")]);

  type Row = { id: string; code: string; slot_start: string; status: string; fee_inr: number; meet_link: string | null;
    patients: { full_name: string; code: string } | null; doctors: { full_name: string } | null; contacts: { wa_id: string } | null; payments: { status: string }[] };
  const rows = (data ?? []) as unknown as Row[];
  const payState = (r: Row) => r.payments.find((p) => p.status === "paid" || p.status === "refunded")?.status ?? r.payments[0]?.status;

  return (
    <>
      <PageHead title="Appointments" sub="Cancel or reschedule from an appointment's page. Patients are told on WhatsApp." />
      <Flash ok={q("ok")} err={q("err")} />
      <form className="card" style={{ marginBottom: 16 }}>
        <div className="form-grid">
          <div><label className="f">From</label><input type="date" name="from" defaultValue={from} /></div>
          <div><label className="f">To</label><input type="date" name="to" defaultValue={to} /></div>
          <div><label className="f">Status</label>
            <select name="status" defaultValue={status}><option value="">Active (all except cancelled/expired)</option>{STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", "-")}</option>)}</select></div>
          <div><label className="f">Doctor</label>
            <select name="doctor" defaultValue={doctor}><option value="">All doctors</option>{(doctors ?? []).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></div>
        </div>
        <div className="actions"><button className="btn primary">Filter</button><Link className="btn" href="/admin/appointments">Reset</Link></div>
      </form>
      <div className="card">
        {rows.length === 0 ? <Empty>No appointments match.</Empty> : (
          <div className="tbl"><table>
            <thead><tr><th>When</th><th>Patient</th><th>WhatsApp</th><th>Doctor</th><th>Status</th><th>Payment</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td className="nowrap"><Link href={`/admin/appointments/${r.id}`}><b>{fmt.dateTime(r.slot_start)}</b></Link><div className="small muted">{r.code}</div></td>
                <td>{r.patients?.full_name}<div className="small muted">{r.patients?.code}</div></td>
                <td className="nowrap small">{r.contacts ? fmt.phone(r.contacts.wa_id) : ""}</td>
                <td>{r.doctors?.full_name}</td>
                <td><Pill s={r.status} /></td>
                <td>{payState(r) ? <Pill s={payState(r)!} /> : <span className="muted small">—</span>} <span className="small muted">{fmt.inr(r.fee_inr)}</span></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
