import { SubmitButton } from "@/components/client";
import { Empty } from "@/components/ui";
import { uploadDocument } from "@/lib/actions/documents";
import { fmt } from "@/lib/format";

type Doc = { id: string; file_name: string | null; mime_type: string; source: string; created_at: string; size_bytes: number | null };

export function DocumentList({ docs, patientId, appointmentId, returnTo }:
  { docs: Doc[]; patientId: string; appointmentId?: string; returnTo: string }) {
  return (
    <div className="card">
      <h2>Reports &amp; documents</h2>
      {docs.length === 0 ? <Empty>No documents yet.</Empty> : (
        <div className="tbl"><table><tbody>
          {docs.map((d) => (
            <tr key={d.id}>
              <td><a href={`/documents/${d.id}`} target="_blank" rel="noopener">{d.file_name || (d.mime_type === "application/pdf" ? "Report.pdf" : "Photo")}</a></td>
              <td className="muted small">{d.source === "whatsapp" ? "From patient (WhatsApp)" : `Uploaded by ${d.source}`}</td>
              <td className="muted small nowrap">{fmt.dateTime(d.created_at)}</td>
            </tr>
          ))}
        </tbody></table></div>
      )}
      <details style={{ marginTop: 10 }}>
        <summary>Upload a file</summary>
        <form action={uploadDocument} style={{ marginTop: 8 }}>
          <input type="hidden" name="patient_id" value={patientId} />
          {appointmentId && <input type="hidden" name="appointment_id" value={appointmentId} />}
          <input type="hidden" name="return_to" value={returnTo} />
          <input type="file" name="file" accept="application/pdf,image/jpeg,image/png" required />
          <p className="small muted">PDF, JPG or PNG, up to 4 MB.</p>
          <SubmitButton className="btn sm primary">Upload</SubmitButton>
        </form>
      </details>
    </div>
  );
}
