import Link from "next/link";
import { notFound } from "next/navigation";
import { SubmitButton } from "@/components/client";
import { DocumentList } from "@/components/Documents";
import { PrescriptionForm } from "@/components/PrescriptionForm";
import { PrescriptionView } from "@/components/PrescriptionView";
import { Empty, Flash, PageHead, Pill } from "@/components/ui";
import { requireDoctor } from "@/lib/auth";
import { fmt } from "@/lib/format";
import { rxQuery } from "@/lib/rx";
import { createClient } from "@/lib/supabase/server";
import { sp, type SearchParams } from "@/lib/util";
import { savePrescription, setStatus } from "../../actions";

export default async function DoctorAppointment({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const me = await requireDoctor();
  const { id } = await params;
  const q = await sp(searchParams);
  const sb = await createClient();

  const { data: a } = await sb.from("appointments")
    .select("id, code, slot_start, slot_end, status, meet_link, specialisation_name, patient_id, patients(full_name, code, age, gender, relation)")
    .eq("id", id).eq("doctor_id", me.doctorId).maybeSingle();
  if (!a) notFound();
  const patient = a.patients as unknown as { full_name: string; code: string; age: number | null; gender: string | null; relation: string } | null;

  const [allRx, { data: docs }, { data: history }] = await Promise.all([
    rxQuery(sb, { column: "patient_id", value: a.patient_id }),
    sb.from("documents").select("id, file_name, mime_type, source, created_at, size_bytes").eq("patient_id", a.patient_id).order("created_at", { ascending: false }),
    sb.from("appointments").select("id, code, slot_start, status").eq("patient_id", a.patient_id).eq("doctor_id", me.doctorId).neq("id", id)
      .in("status", ["confirmed", "completed", "no_show"]).order("slot_start", { ascending: false }).limit(10),
  ]);
  const current = allRx.find((r) => r.appointment_id === id);
  const others = allRx.filter((r) => r.appointment_id !== id);
  const canPrescribe = ["confirmed", "completed"].includes(a.status);

  return (
    <>
      <PageHead title={patient?.full_name ?? "Patient"} sub={`${a.code} · ${fmt.dateTime(a.slot_start)} · ${a.specialisation_name ?? ""}`}>
        <Pill s={a.status} />
        {a.meet_link && a.status === "confirmed" && <a className="btn primary" href={a.meet_link} target="_blank" rel="noopener">Join consultation</a>}
      </PageHead>
      <Flash ok={q("ok")} err={q("err")} />
      <div className="grid2">
        <div className="stack">
          <div className="card">
            <h2>{current ? `Prescription ${current.code}` : "Write prescription"}</h2>
            {canPrescribe ? (
              <PrescriptionForm
                action={savePrescription}
                appointmentId={a.id}
                sentBefore={!!current}
                initial={{
                  diagnosis: current?.diagnosis ?? "", advice: current?.advice ?? "", follow_up_on: current?.follow_up_on ?? "",
                  items: (current?.items ?? []).map((i) => ({ medicine: i.medicine, dose: i.dose ?? "", frequency: i.frequency ?? "1-0-1", duration: i.duration ?? "", instructions: i.instructions ?? "" })),
                }}
              />
            ) : <Empty>This appointment is {a.status.replace("_", "-")}; prescriptions can&apos;t be added.</Empty>}
          </div>
          {others.length > 0 && (
            <div className="card">
              <h2>Previous prescriptions</h2>
              {others.map((r) => (
                <details key={r.id} style={{ marginBottom: 10 }}>
                  <summary>{r.code} · {fmt.date(r.issued_at)} · {r.doctor.full_name}</summary>
                  <div style={{ marginTop: 8 }}><PrescriptionView rx={r} /></div>
                </details>
              ))}
            </div>
          )}
        </div>
        <div className="stack">
          <div className="card">
            <h2>Patient</h2>
            <dl className="kv">
              <dt>Name</dt><dd>{patient?.full_name}</dd>
              <dt>Age</dt><dd>{patient?.age ?? "—"}</dd>
              <dt>Gender</dt><dd style={{ textTransform: "capitalize" }}>{patient?.gender ?? "—"}</dd>
              <dt>Patient ID</dt><dd>{patient?.code}</dd>
              <dt>Phone</dt><dd className="muted">Hidden for privacy</dd>
            </dl>
            {a.status === "confirmed" && (
              <div className="actions">
                <form action={setStatus}><input type="hidden" name="appointment_id" value={a.id} /><input type="hidden" name="status" value="completed" /><SubmitButton className="btn sm">Mark completed</SubmitButton></form>
                <form action={setStatus}><input type="hidden" name="appointment_id" value={a.id} /><input type="hidden" name="status" value="no_show" /><SubmitButton className="btn sm danger" confirm="Mark this patient as a no-show?">No-show</SubmitButton></form>
              </div>
            )}
          </div>
          <DocumentList docs={docs ?? []} patientId={a.patient_id} appointmentId={a.id} returnTo={`/doctor/appointments/${a.id}`} />
          <div className="card">
            <h2>Earlier visits with you</h2>
            {(history ?? []).length === 0 ? <Empty>First visit.</Empty> : (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {(history ?? []).map((h) => <li key={h.id}><Link href={`/doctor/appointments/${h.id}`}>{h.code}</Link> · {fmt.date(h.slot_start)} · <Pill s={h.status} /></li>)}
              </ul>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
