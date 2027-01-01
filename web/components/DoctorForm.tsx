import { SubmitButton } from "./client";

type Spec = { id: string; name_en: string; active: boolean };
type Doctor = {
  id?: string; full_name?: string; qualifications?: string; registration_no?: string | null; bio?: string | null; fee_inr?: number;
  slot_minutes?: number; google_email?: string | null; whatsapp_number?: string | null; active?: boolean; accepting_bookings?: boolean;
};

export function DoctorForm({ action, specs, doctor, selected, withLogin, submit }:
  { action: (fd: FormData) => Promise<void>; specs: Spec[]; doctor?: Doctor; selected?: string[]; withLogin?: boolean; submit: string }) {
  const d = doctor ?? {};
  return (
    <form action={action}>
      {d.id && <input type="hidden" name="id" value={d.id} />}
      <div className="form-grid">
        <div><label className="f">Full name</label><input name="full_name" defaultValue={d.full_name} required minLength={3} maxLength={80} placeholder="Dr. Ananya Rao" /></div>
        <div><label className="f">Qualifications</label><input name="qualifications" defaultValue={d.qualifications} required maxLength={120} placeholder="BAMS, MD (Ayu)" /></div>
        <div><label className="f">Registration no.</label><input name="registration_no" defaultValue={d.registration_no ?? ""} maxLength={60} /></div>
        <div><label className="f">Consultation fee (₹)</label><input name="fee_inr" type="number" min={1} max={100000} defaultValue={d.fee_inr ?? 300} required /></div>
        <div><label className="f">Slot length</label>
          <select name="slot_minutes" defaultValue={d.slot_minutes ?? 15}>{[10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></div>
        <div><label className="f">Google account email (for Meet)</label><input name="google_email" type="email" defaultValue={d.google_email ?? ""} placeholder="Lets the doctor join without waiting" /></div>
        <div><label className="f">WhatsApp number (booking alerts)</label><input name="whatsapp_number" defaultValue={d.whatsapp_number ?? ""} placeholder="919876543210" /></div>
      </div>
      <label className="f">Specialisations</label>
      <div className="chiplist">
        {specs.map((s) => (
          <label key={s.id} className="chip check">
            <input type="checkbox" name="specialisation_id" value={s.id} defaultChecked={selected?.includes(s.id)} />{s.name_en}{!s.active && " (inactive)"}
          </label>
        ))}
      </div>
      <label className="f">Short bio (optional)</label><textarea name="bio" defaultValue={d.bio ?? ""} maxLength={500} />
      {d.id && (
        <>
          <label className="check"><input type="checkbox" name="active" value="1" defaultChecked={d.active} /> Listed in WhatsApp directory</label>
          <label className="check"><input type="checkbox" name="accepting_bookings" value="1" defaultChecked={d.accepting_bookings} /> Accepting new bookings (online)</label>
        </>
      )}
      {withLogin && (
        <><label className="f">Login email (optional — sends an invite to the Doctor Panel)</label><input name="login_email" type="email" placeholder="doctor@example.com" /></>
      )}
      <div className="actions"><SubmitButton>{submit}</SubmitButton></div>
    </form>
  );
}
