"use client";
// Doctor's prescription editor (SOW 3.8). Rows are dynamic; submitted as parallel arrays.
import { useState } from "react";
import { SubmitButton } from "./client";

export type RxItem = { medicine: string; dose: string; frequency: string; duration: string; instructions: string };
type Initial = { diagnosis: string; advice: string; follow_up_on: string; items: RxItem[] };

const FREQ = ["1-0-1", "1-1-1", "1-0-0", "0-0-1", "0-1-0", "1-1-1-1", "SOS"];
const MEDS = [
  "Triphala Churna", "Avipattikar Churna", "Ashwagandha Churna", "Kamadudha Rasa", "Sutashekhara Rasa", "Yogaraja Guggulu",
  "Kaishore Guggulu", "Dashamoola Kashaya", "Brahmi Vati", "Arogyavardhini Vati", "Mahasudarshan Ghan Vati", "Sitopaladi Churna",
  "Chyawanprash", "Pathyadi Kashaya", "Gandharvahastadi Kashaya", "Mahanarayana Taila (external)", "Shatavari Churna",
];
const blank = (): RxItem => ({ medicine: "", dose: "", frequency: "1-0-1", duration: "7 days", instructions: "After food" });

export function PrescriptionForm({ action, appointmentId, initial, sentBefore }:
  { action: (fd: FormData) => Promise<void>; appointmentId: string; initial: Initial; sentBefore: boolean }) {
  const [items, setItems] = useState<RxItem[]>(initial.items.length ? initial.items : [blank()]);
  const set = (i: number, k: keyof RxItem, v: string) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  return (
    <form action={action}>
      <input type="hidden" name="appointment_id" value={appointmentId} />
      <label className="f" htmlFor="diagnosis">Diagnosis / chief complaint</label>
      <input id="diagnosis" name="diagnosis" defaultValue={initial.diagnosis} maxLength={300} placeholder="e.g. Amlapitta (hyperacidity)" />

      <label className="f">Medicines</label>
      <div className="rx-head"><span>Medicine</span><span>Dose</span><span>Frequency</span><span>Duration</span><span>Instructions</span><span /></div>
      {items.map((it, i) => (
        <div className="rx-row" key={i}>
          <input name="medicine" list="meds" value={it.medicine} onChange={(e) => set(i, "medicine", e.target.value)} placeholder="Medicine" aria-label="Medicine" />
          <input name="dose" value={it.dose} onChange={(e) => set(i, "dose", e.target.value)} placeholder="Dose" aria-label="Dose" />
          <select name="frequency" value={it.frequency} onChange={(e) => set(i, "frequency", e.target.value)} aria-label="Frequency">
            {[...new Set([...FREQ, it.frequency])].map((f) => <option key={f}>{f}</option>)}
          </select>
          <input name="duration" value={it.duration} onChange={(e) => set(i, "duration", e.target.value)} placeholder="Duration" aria-label="Duration" />
          <input name="instructions" value={it.instructions} onChange={(e) => set(i, "instructions", e.target.value)} placeholder="Instructions" aria-label="Instructions" />
          <button type="button" onClick={() => setItems((xs) => (xs.length > 1 ? xs.filter((_, j) => j !== i) : [blank()]))} aria-label="Remove row">✕</button>
        </div>
      ))}
      <datalist id="meds">{MEDS.map((m) => <option key={m} value={m} />)}</datalist>
      <button type="button" className="btn sm" onClick={() => setItems((xs) => [...xs, blank()])}>+ Add medicine</button>

      <label className="f" htmlFor="advice">Advice — diet &amp; lifestyle</label>
      <textarea id="advice" name="advice" defaultValue={initial.advice} maxLength={2000} />
      <div className="form-grid">
        <div><label className="f" htmlFor="follow_up_on">Follow-up date</label><input id="follow_up_on" type="date" name="follow_up_on" defaultValue={initial.follow_up_on} /></div>
      </div>
      <label className="check" style={{ marginTop: 12 }}>
        <input type="checkbox" name="send" value="1" defaultChecked={!sentBefore} />
        {sentBefore ? "Send the updated prescription to the patient on WhatsApp again" : "Send to the patient on WhatsApp now"}
      </label>
      <div className="actions"><SubmitButton>{sentBefore ? "Save changes" : "Submit prescription"}</SubmitButton></div>
    </form>
  );
}
