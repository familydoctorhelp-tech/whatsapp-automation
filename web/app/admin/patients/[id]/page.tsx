import Link from "next/link";
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { SubmitButton } from "@/components/client";
import { DocumentList } from "@/components/Documents";
import { PrescriptionView } from "@/components/PrescriptionView";
import { Empty, Flash, PageHead, Pill } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { fmt } from "@/lib/format";
import { rxQuery } from "@/lib/rx";
import { createClient } from "@/lib/supabase/server";
import { back, num, sp, str, type SearchParams } from "@/lib/util";

async function updatePatient(fd: FormData) {
  "use server";
  await requireRole("admin", "staff");
  const id = str(fd, "id");
  const to = `/admin/patients/${id}`;
  const age = num(fd, "age");
  const sb = await createClient();
  const { error } = await sb.from("patients").update({
    full_name: str(fd, "full_name").slice(0, 80),
    age: age !== null && age >= 0 && age <= 120 ? Math.round(age) : null,
    gender: ["female", "male", "other"].includes(str(fd, "gender")) ? str(fd, "gender") : null,
    relation: str(fd, "relation"),
    active: str(fd, "active") === "1",
  }).eq("id", id);
  if (error) back(to, { err: error.message });
  revalidatePath(to);
  back(to, { ok: "Patient updated." });
}

export default async function PatientDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requireRole("admin", "staff");
  const { id } = await params;
  const q = await sp(searchParams);
  const sb = await createClient();
  const { data: p } = await sb.from("patients").select("id, code, full_name, age, gender, relation, active, contact_id, contacts(wa_id, profile_name, lang, consent_at)").eq("id", id).maybeSingle();
  if (!p) notFound();
  const contact = p.contacts as unknown as { wa_id: string; profile_name: string | null; lang: string; consent_at: string | null } | null;

  const [{ data: family }, { data: appts }, rx, { data: docs }] = await Promise.all([
    sb.from("patients").select("id, code, full_name, relation").eq("contact_id", p.contact_id).neq("id", id),
    sb.from("appointments").select("id, code, slot_start, status, doctors(full_name)").eq("patient_id", id).order("slot_start", { ascending: false }).limit(50),
    rxQuery(sb, { column: "patient_id", value: id }),
    sb.from("documents").select("id, file_name, mime_type, source, created_at, size_bytes").eq("patient_id", id).order("created_at", { ascending: false }),
  ]);
  type A = { id: string; code: string; slot_start: string; status: string; doctors: { full_name: string } | null };

  return (
    <>
      <PageHead title={p.full_name} sub={`${p.code} · WhatsApp ${contact ? fmt.phone(contact.wa_id) : ""}${contact?.lang === "en" ? " · English" : " · ಕನ್ನಡ"}`} />
      <Flash ok={q("ok")} err={q("err")} />
      <div className="grid2">
        <div className="stack">
          <div className="card">
            <h2>Appointments</h2>
            {(appts ?? []).length === 0 ? <Empty>No appointments yet.</Empty> : (
              <div className="tbl"><table><tbody>
                {((appts ?? []) as unknown as A[]).map((a) => (
                  <tr key={a.id}>
                    <td className="nowrap"><Link href={`/admin/appointments/${a.id}`}>{a.code}</Link></td>
                    <td>{fmt.dateTime(a.slot_start)}</td><td>{a.doctors?.full_name}</td><td><Pill s={a.status} /></td>
                  </tr>
                ))}
              </tbody></table></div>
            )}
          </div>
          <div className="card">
            <h2>Prescriptions</h2>
            {rx.length === 0 ? <Empty>No prescriptions yet.</Empty> : rx.map((r) => (
              <details key={r.id} style={{ marginBottom: 10 }}>
                <summary>{r.code} · {fmt.date(r.issued_at)} · {r.doctor.full_name}</summary>
                <div style={{ marginTop: 8 }}><PrescriptionView rx={r} /></div>
              </details>
            ))}
          </div>
          <DocumentList docs={docs ?? []} patientId={id} returnTo={`/admin/patients/${id}`} />
        </div>
        <div className="stack">
          <div className="card">
            <h2>Profile</h2>
            <form action={updatePatient}>
              <input type="hidden" name="id" value={p.id} />
              <label className="f">Full name</label><input name="full_name" defaultValue={p.full_name} required maxLength={80} />
              <div className="form-grid">
                <div><label className="f">Age</label><input name="age" type="number" min={0} max={120} defaultValue={p.age ?? ""} /></div>
                <div><label className="f">Gender</label>
                  <select name="gender" defaultValue={p.gender ?? ""}><option value="">—</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select></div>
                <div><label className="f">Relation to WhatsApp owner</label>
                  <select name="relation" defaultValue={p.relation}>{["self", "spouse", "child", "parent", "other"].map((r) => <option key={r} value={r}>{r}</option>)}</select></div>
              </div>
              <label className="check"><input type="checkbox" name="active" value="1" defaultChecked={p.active} /> Active (shown in the WhatsApp family list)</label>
              <div className="actions"><SubmitButton>Save</SubmitButton></div>
            </form>
          </div>
          <div className="card">
            <h2>Same WhatsApp number</h2>
            <p className="small muted">{contact?.profile_name ? `WhatsApp name: ${contact.profile_name}. ` : ""}{contact?.consent_at ? `Consent given ${fmt.date(contact.consent_at)}.` : "Consent not recorded."}</p>
            {(family ?? []).length === 0 ? <Empty>No other family members.</Empty> : (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {(family ?? []).map((f) => <li key={f.id}><Link href={`/admin/patients/${f.id}`}>{f.full_name}</Link> · {f.code} · {f.relation}</li>)}
              </ul>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
