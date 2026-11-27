// Read-only prescription, bilingual labels (used on the public /rx page and inside the dashboards).
import { fmt } from "@/lib/format";
import { Logo } from "./ui";

export type RxData = {
  code: string; issued_at: string; diagnosis: string | null; advice: string | null; follow_up_on: string | null;
  doctor: { full_name: string; qualifications: string; registration_no: string | null };
  patient: { full_name: string; code: string; age: number | null; gender: string | null };
  items: { medicine: string; dose: string | null; frequency: string | null; duration: string | null; instructions: string | null }[];
};

const L = (kn: string, en: string) => <>{kn} <span className="muted">/ {en}</span></>;

export function PrescriptionView({ rx }: { rx: RxData }) {
  return (
    <div className="rx-paper">
      <div className="rx-top">
        <Logo size={42} />
        <div><b>Family Doctor</b><div className="small muted">ಫ್ಯಾಮಿಲಿ ಡಾಕ್ಟರ್ · Online consultation</div></div>
        <div style={{ marginLeft: "auto", textAlign: "right" }} className="small">
          <div><b>{rx.code}</b></div><div className="muted">{fmt.date(rx.issued_at)}</div>
        </div>
      </div>
      <div className="form-grid">
        <div>
          <div className="rx-sec">{L("ವೈದ್ಯರು", "Doctor")}</div>
          <div><b>{rx.doctor.full_name}</b></div>
          <div className="small muted">{rx.doctor.qualifications}{rx.doctor.registration_no ? ` · Reg. ${rx.doctor.registration_no}` : ""}</div>
        </div>
        <div>
          <div className="rx-sec">{L("ರೋಗಿ", "Patient")}</div>
          <div><b>{rx.patient.full_name}</b></div>
          <div className="small muted">{[rx.patient.age != null ? `${rx.patient.age} yrs` : null, rx.patient.gender, rx.patient.code].filter(Boolean).join(" · ")}</div>
        </div>
      </div>
      {rx.diagnosis && <><div className="rx-sec">{L("ರೋಗನಿರ್ಣಯ", "Diagnosis")}</div><div>{rx.diagnosis}</div></>}
      <div className="rx-sym" style={{ marginTop: 12 }}>℞</div>
      {rx.items.map((m, i) => (
        <div className="med" key={i}>
          <b>{i + 1}. {m.medicine}</b>
          <div className="small muted">{[m.dose, m.frequency, m.duration].filter(Boolean).join(" · ")}</div>
          {m.instructions && <div className="small">{m.instructions}</div>}
        </div>
      ))}
      {rx.advice && <><div className="rx-sec">{L("ಸಲಹೆ", "Advice")}</div><div style={{ whiteSpace: "pre-wrap" }}>{rx.advice}</div></>}
      {rx.follow_up_on && <><div className="rx-sec">{L("ಮರು ಭೇಟಿ", "Follow-up")}</div><div>{fmt.date(`${rx.follow_up_on}T12:00:00+05:30`)}</div></>}
      <p className="small muted" style={{ marginTop: 18, textAlign: "right" }}>
        Digitally issued by {rx.doctor.full_name} after an online consultation.
      </p>
    </div>
  );
}
