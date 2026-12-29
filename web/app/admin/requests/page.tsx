import Link from "next/link";
import { SubmitButton } from "@/components/client";
import { Empty, Flash, PageHead, Pill, Tabs } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { fmt } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { sp, type SearchParams } from "@/lib/util";
import { replyToRequest, setRequestStatus } from "./actions";

export default async function Requests({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("admin", "staff");
  const q = await sp(searchParams);
  const tab = ["open", "in_progress", "resolved"].includes(q("status")) ? q("status") : "open";
  const sb = await createClient();
  const { data } = await sb.from("requests")
    .select("id, code, type, status, message, media_path, media_mime, created_at, resolved_at, resolution_note, patient_id, appointment_id, " +
      "contacts(wa_id, profile_name, last_inbound_at), patients(full_name, code), appointments(code, slot_start, doctors(full_name)), " +
      "request_replies(body, created_at)")
    .eq("status", tab).order("created_at", { ascending: tab !== "resolved" }).limit(100);
  type R = {
    id: string; code: string; type: string; status: string; message: string | null; media_path: string | null; media_mime: string | null; created_at: string; resolution_note: string | null;
    patient_id: string | null; appointment_id: string | null;
    contacts: { wa_id: string; profile_name: string | null; last_inbound_at: string | null } | null;
    patients: { full_name: string; code: string } | null;
    appointments: { code: string; slot_start: string; doctors: { full_name: string } | null } | null;
    request_replies: { body: string; created_at: string }[];
  };
  const rows = (data ?? []) as unknown as R[];
  const windowOpen = (iso: string | null) => !!iso && Date.now() - new Date(iso).getTime() < 24 * 3600_000 - 10 * 60_000;

  return (
    <>
      <PageHead title="Follow-ups & help" sub="Requests patients send from the WhatsApp menu. Replies are delivered on WhatsApp." />
      <Flash ok={q("ok")} err={q("err")} />
      <Tabs current={tab} items={[
        { key: "open", href: "/admin/requests?status=open", label: "Open" },
        { key: "in_progress", href: "/admin/requests?status=in_progress", label: "In progress" },
        { key: "resolved", href: "/admin/requests?status=resolved", label: "Resolved" },
      ]} />
      {rows.length === 0 ? <div className="card"><Empty>Nothing here.</Empty></div> : (
        <div className="stack">
          {rows.map((r) => (
            <div className="card" key={r.id} id={r.code}>
              <div className="row between">
                <div className="row"><b>{r.code}</b><Pill s={r.type} /><span className="small muted">{fmt.dateTime(r.created_at)}</span></div>
                <span className="small">{r.contacts ? fmt.phone(r.contacts.wa_id) : ""}{r.contacts?.profile_name ? ` · ${r.contacts.profile_name}` : ""}</span>
              </div>
              <div className="small" style={{ margin: "6px 0" }}>
                {r.patient_id ? <Link href={`/admin/patients/${r.patient_id}`}>{r.patients?.full_name} ({r.patients?.code})</Link> : "No patient selected"}
                {r.appointment_id && r.appointments && <> · <Link href={`/admin/appointments/${r.appointment_id}`}>{r.appointments.code}</Link> with {r.appointments.doctors?.full_name}, {fmt.shortDate(r.appointments.slot_start)}</>}
              </div>
              {r.message && <p style={{ whiteSpace: "pre-wrap", background: "var(--bg)", padding: 10, borderRadius: 10 }}>{r.message}</p>}
              {r.media_path && (
                <div style={{ margin: "8px 0" }}>
                  <audio controls preload="none" src={`/admin/requests/${r.id}/audio`} style={{ width: "100%", maxWidth: 420 }} />
                </div>
              )}
              {r.request_replies.length > 0 && (
                <div className="small" style={{ margin: "8px 0" }}>
                  {[...r.request_replies].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((x, i) => (
                    <div key={i} style={{ padding: "6px 10px", borderLeft: "3px solid var(--brand)", marginBottom: 6 }}>
                      <span className="muted">{fmt.dateTime(x.created_at)} · clinic replied:</span> {x.body}
                    </div>
                  ))}
                </div>
              )}
              {r.status !== "resolved" ? (
                <>
                  <form action={replyToRequest}>
                    <input type="hidden" name="request_id" value={r.id} /><input type="hidden" name="tab" value={tab} />
                    <textarea name="body" maxLength={1000} placeholder="Reply to the patient (sent on WhatsApp)" required />
                    {!windowOpen(r.contacts?.last_inbound_at ?? null) && (
                      <p className="small muted">The patient last messaged over 24 hours ago, so this goes as the approved &quot;clinic_update&quot; template.</p>
                    )}
                    <div className="actions"><SubmitButton className="btn sm primary">Send reply</SubmitButton></div>
                  </form>
                  <form action={setRequestStatus} className="row" style={{ marginTop: 8 }}>
                    <input type="hidden" name="request_id" value={r.id} /><input type="hidden" name="tab" value={tab} /><input type="hidden" name="status" value="resolved" />
                    <input name="note" placeholder="Internal note (optional)" style={{ maxWidth: 320 }} />
                    <SubmitButton className="btn sm">Mark resolved</SubmitButton>
                  </form>
                </>
              ) : (
                <form action={setRequestStatus} className="row">
                  {r.resolution_note && <span className="small muted">Note: {r.resolution_note}</span>}
                  <input type="hidden" name="request_id" value={r.id} /><input type="hidden" name="tab" value={tab} /><input type="hidden" name="status" value="open" />
                  <SubmitButton className="btn sm">Reopen</SubmitButton>
                </form>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
