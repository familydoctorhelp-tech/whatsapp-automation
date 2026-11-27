import Link from "next/link";
import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/client";
import { PrescriptionView } from "@/components/PrescriptionView";
import { Empty, Flash, PageHead, Pill } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { addDays, fmt, localDay } from "@/lib/format";
import { rxQuery } from "@/lib/rx";
import { createClient } from "@/lib/supabase/server";
import { sp, type SearchParams } from "@/lib/util";
import { cancelAppointment, markRefunded, rescheduleAppointment, retryMeet } from "../actions";

export default async function AppointmentDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requireRole("admin", "staff");
  const { id } = await params;
  const q = await sp(searchParams);
  const sb = await createClient();
  const { data: a } = await sb.from("appointments")
    .select("id, code, slot_start, slot_end, status, fee_inr, meet_link, cancel_reason, created_at, confirmed_at, specialisation_name, doctor_id, patient_id, " +
      "patients(full_name, code, age, gender), doctors(full_name), contacts(wa_id, profile_name), " +
      "payments(id, status, amount_inr, link_id, link_url, provider_payment_id, paid_at, created_at)")
    .eq("id", id).maybeSingle();
  if (!a) notFound();
  type P = { id: string; status: string; amount_inr: number; link_id: string | null; provider_payment_id: string | null; paid_at: string | null; created_at: string };
  const appt = a as unknown as {
    id: string; code: string; slot_start: string; slot_end: string; status: string; fee_inr: number; meet_link: string | null;
    cancel_reason: string | null; created_at: string; confirmed_at: string | null; specialisation_name: string | null; doctor_id: string; patient_id: string;
    patients: { full_name: string; code: string; age: number | null; gender: string | null } | null; doctors: { full_name: string } | null;
    contacts: { wa_id: string; profile_name: string | null } | null; payments: P[];
  };

  const day = /^\d{4}-\d{2}-\d{2}$/.test(q("day")) ? q("day") : localDay();
  const [slots, rx, reqs] = await Promise.all([
    appt.status === "confirmed" ? sb.rpc("available_slots", { p_doctor: appt.doctor_id, p_day: day }) : Promise.resolve({ data: [] }),
    rxQuery(sb, { column: "appointment_id", value: id }),
    sb.from("requests").select("id, code, type, status, created_at, message").eq("appointment_id", id).order("created_at"),
  ]);
  const freeSlots = (slots.data ?? []) as { slot_start: string }[];

  return (
    <>
      <PageHead title={`${appt.code} · ${appt.patients?.full_name ?? ""}`} sub={`${fmt.date(appt.slot_start)}, ${fmt.time(appt.slot_start)}–${fmt.time(appt.slot_end)} with ${appt.doctors?.full_name ?? ""}`}>
        <Pill s={appt.status} />
      </PageHead>
      <Flash ok={q("ok")} err={q("err")} />
      <div className="grid2">
        <div className="stack">
          <div className="card">
            <h2>Details</h2>
            <dl className="kv">
              <dt>Patient</dt><dd><Link href={`/admin/patients/${appt.patient_id}`}>{appt.patients?.full_name}</Link> · {appt.patients?.code}{appt.patients?.age != null ? ` · ${appt.patients.age} yrs` : ""}</dd>
              <dt>WhatsApp</dt><dd>{appt.contacts ? `${fmt.phone(appt.contacts.wa_id)}${appt.contacts.profile_name ? ` (${appt.contacts.profile_name})` : ""}` : "—"}</dd>
              <dt>Doctor</dt><dd>{appt.doctors?.full_name} · {appt.specialisation_name}</dd>
              <dt>Fee</dt><dd>{fmt.inr(appt.fee_inr)}</dd>
              <dt>Booked</dt><dd>{fmt.dateTime(appt.created_at)}{appt.confirmed_at ? ` · paid ${fmt.dateTime(appt.confirmed_at)}` : ""}</dd>
              <dt>Google Meet</dt><dd>{appt.meet_link ? <a href={appt.meet_link} target="_blank" rel="noopener">{appt.meet_link}</a> : <span className="muted">Not created</span>}</dd>
              {appt.cancel_reason && <><dt>Cancel reason</dt><dd>{appt.cancel_reason}</dd></>}
            </dl>
            {appt.status === "confirmed" && !appt.meet_link && (
              <form action={retryMeet} className="actions"><input type="hidden" name="id" value={appt.id} /><SubmitButton className="btn sm">Create Meet link &amp; send</SubmitButton></form>
            )}
          </div>

          <div className="card">
            <h2>Payments</h2>
            {appt.payments.length === 0 ? <Empty>No payment link yet.</Empty> : (
              <div className="tbl"><table>
                <thead><tr><th>Status</th><th>Amount</th><th>Razorpay</th><th>Paid</th><th /></tr></thead>
                <tbody>{appt.payments.map((p) => (
                  <tr key={p.id}>
                    <td><Pill s={p.status} /></td><td>{fmt.inr(p.amount_inr)}</td>
                    <td className="mono">{p.provider_payment_id ?? p.link_id}</td>
                    <td className="small">{p.paid_at ? fmt.dateTime(p.paid_at) : "—"}</td>
                    <td>{p.status === "paid" && appt.status !== "confirmed" && appt.status !== "completed" && (
                      <form action={markRefunded}><input type="hidden" name="payment_id" value={p.id} /><input type="hidden" name="appointment_id" value={appt.id} />
                        <SubmitButton className="btn sm" confirm="Only do this after refunding in the Razorpay dashboard. Continue?">Mark refunded</SubmitButton></form>
                    )}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </div>

          {rx.length > 0 && <div className="card"><h2>Prescription</h2><PrescriptionView rx={rx[0]} /></div>}
        </div>

        <div className="stack">
          {appt.status === "confirmed" && (
            <div className="card">
              <h2>Reschedule</h2>
              <form className="row" style={{ marginBottom: 10 }}>
                <input type="date" name="day" defaultValue={day} min={localDay()} max={addDays(localDay(), 60)} style={{ maxWidth: 180 }} />
                <button className="btn sm">Show free times</button>
              </form>
              {freeSlots.length === 0 ? <Empty>No free times with this doctor on {fmt.shortDate(`${day}T12:00:00+05:30`)}.</Empty> : (
                <form action={rescheduleAppointment}>
                  <input type="hidden" name="id" value={appt.id} />
                  <div className="chiplist">
                    {freeSlots.map((s) => (
                      <label key={s.slot_start} className="chip check"><input type="radio" name="slot_start" value={s.slot_start} required />{fmt.time(s.slot_start)}</label>
                    ))}
                  </div>
                  <div className="actions"><SubmitButton>Move appointment</SubmitButton></div>
                </form>
              )}
              <p className="small muted" style={{ marginTop: 8 }}>Note: the booking window and same-day cut-off in Settings apply here too.</p>
            </div>
          )}
          {(appt.status === "confirmed" || appt.status === "held") && (
            <div className="card">
              <h2>Cancel</h2>
              <form action={cancelAppointment}>
                <input type="hidden" name="id" value={appt.id} />
                <label className="f">Reason (sent to the patient)</label>
                <input name="reason" maxLength={300} placeholder="e.g. Doctor unavailable — we'll call you to rebook" />
                <label className="check"><input type="checkbox" name="tell_patient" value="1" defaultChecked /> Tell the patient on WhatsApp</label>
                <div className="actions"><SubmitButton className="btn danger" confirm="Cancel this appointment?">Cancel appointment</SubmitButton></div>
              </form>
            </div>
          )}
          <div className="card">
            <h2>Related requests</h2>
            {(reqs.data ?? []).length === 0 ? <Empty>None.</Empty> : (reqs.data ?? []).map((r) => (
              <div key={r.id} style={{ marginBottom: 8 }}>
                <Link href={`/admin/requests#${r.code}`}><b>{r.code}</b></Link> <Pill s={r.type} /> <Pill s={r.status} />
                {r.message && <div className="small muted">{r.message}</div>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
