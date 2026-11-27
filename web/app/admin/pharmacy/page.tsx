import Link from "next/link";
import { Empty, PageHead } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { fmt } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export default async function PharmacyHandoffs() {
  await requireRole("admin", "staff");
  const sb = await createClient();
  const [{ data }, { data: settings }] = await Promise.all([
    sb.from("pharmacy_handoffs")
      .select("id, created_at, prescriptions(code, patient_id, patients(full_name, code), doctors(full_name))")
      .order("created_at", { ascending: false }).limit(200),
    sb.from("settings").select("pharmacy_name, pharmacy_whatsapp").single(),
  ]);
  type H = { id: string; created_at: string; prescriptions: { code: string; patient_id: string; patients: { full_name: string; code: string } | null; doctors: { full_name: string } | null } | null };
  const rows = (data ?? []) as unknown as H[];

  return (
    <>
      <PageHead title="Pharmacy handoffs"
        sub={`Each time a patient taps "Send to ${settings?.pharmacy_name ?? "pharmacy"}", WhatsApp opens with the prescription ready to send. Quotes, payment and dispatch are handled by the pharmacy team on their own WhatsApp.`} />
      {!settings?.pharmacy_whatsapp && <div className="notice">The pharmacy WhatsApp number isn&apos;t set yet — add it in Settings.</div>}
      <div className="card">
        {rows.length === 0 ? <Empty>No handoffs yet.</Empty> : (
          <div className="tbl"><table>
            <thead><tr><th>When</th><th>Prescription</th><th>Patient</th><th>Doctor</th></tr></thead>
            <tbody>{rows.map((h) => (
              <tr key={h.id}>
                <td className="nowrap">{fmt.dateTime(h.created_at)}</td>
                <td className="mono">{h.prescriptions?.code}</td>
                <td>{h.prescriptions && <Link href={`/admin/patients/${h.prescriptions.patient_id}`}>{h.prescriptions.patients?.full_name}</Link>} <span className="small muted">{h.prescriptions?.patients?.code}</span></td>
                <td>{h.prescriptions?.doctors?.full_name}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <p className="small muted" style={{ marginTop: 10 }}>A handoff means the patient opened the pre-filled chat; WhatsApp doesn&apos;t tell us whether they pressed send.</p>
      </div>
    </>
  );
}
