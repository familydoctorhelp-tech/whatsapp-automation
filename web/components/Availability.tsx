import { SubmitButton } from "@/components/client";
import { Empty } from "@/components/ui";
import { addHours, addLeave, deleteHours, deleteLeave } from "@/lib/actions/availability";
import { fmt, localDay, WEEKDAYS } from "@/lib/format";

type Hour = { id: string; weekday: number; start_time: string; end_time: string };
type Leave = { id: string; starts_at: string; ends_at: string; reason: string | null };
const hhmm = (t: string) => t.slice(0, 5);

export function HoursEditor({ doctorId, hours, returnTo }: { doctorId: string; hours: Hour[]; returnTo: string }) {
  return (
    <div className="card">
      <h2>Weekly working hours</h2>
      <p className="muted small">Patients can book any free slot inside these hours. Changes show in WhatsApp immediately.</p>
      {hours.length === 0 ? <Empty>No working hours yet — patients can&apos;t book until you add some.</Empty> : (
        <div className="tbl"><table><tbody>
          {[1, 2, 3, 4, 5, 6, 0].flatMap((wd) => hours.filter((h) => h.weekday === wd).sort((a, b) => a.start_time.localeCompare(b.start_time)).map((h) => (
            <tr key={h.id}>
              <td style={{ width: 130 }}><b>{WEEKDAYS[wd]}</b></td>
              <td>{hhmm(h.start_time)} – {hhmm(h.end_time)}</td>
              <td style={{ textAlign: "right" }}>
                <form action={deleteHours}>
                  <input type="hidden" name="id" value={h.id} /><input type="hidden" name="doctor_id" value={doctorId} />
                  <input type="hidden" name="return_to" value={returnTo} />
                  <SubmitButton className="btn sm danger" confirm="Remove these hours?">Remove</SubmitButton>
                </form>
              </td>
            </tr>
          )))}
        </tbody></table></div>
      )}
      <hr />
      <form action={addHours}>
        <input type="hidden" name="doctor_id" value={doctorId} /><input type="hidden" name="return_to" value={returnTo} />
        <label className="f">Days</label>
        <div className="row">
          {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
            <label key={wd} className="check"><input type="checkbox" name="weekday" value={wd} defaultChecked={wd >= 1 && wd <= 6} />{WEEKDAYS[wd].slice(0, 3)}</label>
          ))}
        </div>
        <div className="form-grid">
          <div><label className="f">From</label><input type="time" name="start_time" defaultValue="10:00" required /></div>
          <div><label className="f">To</label><input type="time" name="end_time" defaultValue="13:00" required /></div>
        </div>
        <div className="actions"><SubmitButton>Add hours</SubmitButton></div>
      </form>
    </div>
  );
}

export function LeaveEditor({ doctorId, leave, returnTo }: { doctorId: string; leave: Leave[]; returnTo: string }) {
  const today = localDay();
  return (
    <div className="card">
      <h2>Leave &amp; unavailable times</h2>
      <p className="muted small">Hides slots in WhatsApp. Existing bookings are not cancelled automatically.</p>
      {leave.length === 0 ? <Empty>No upcoming leave.</Empty> : (
        <div className="tbl"><table><tbody>
          {leave.map((l) => (
            <tr key={l.id}>
              <td>{fmt.dateTime(l.starts_at)} → {fmt.dateTime(l.ends_at)}</td>
              <td className="muted">{l.reason}</td>
              <td style={{ textAlign: "right" }}>
                <form action={deleteLeave}>
                  <input type="hidden" name="id" value={l.id} /><input type="hidden" name="doctor_id" value={doctorId} />
                  <input type="hidden" name="return_to" value={returnTo} />
                  <SubmitButton className="btn sm danger" confirm="Remove this leave?">Remove</SubmitButton>
                </form>
              </td>
            </tr>
          ))}
        </tbody></table></div>
      )}
      <hr />
      <form action={addLeave}>
        <input type="hidden" name="doctor_id" value={doctorId} /><input type="hidden" name="return_to" value={returnTo} />
        <div className="form-grid">
          <div><label className="f">From date</label><input type="date" name="from_day" min={today} defaultValue={today} required /></div>
          <div><label className="f">To date</label><input type="date" name="to_day" min={today} /></div>
          <div><label className="f">From time (optional)</label><input type="time" name="from_time" /></div>
          <div><label className="f">To time (optional)</label><input type="time" name="to_time" /></div>
        </div>
        <label className="f">Reason (internal)</label><input name="reason" maxLength={120} placeholder="e.g. Conference" />
        <div className="actions"><SubmitButton>Add leave</SubmitButton></div>
      </form>
    </div>
  );
}
