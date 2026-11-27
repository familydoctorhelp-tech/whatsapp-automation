import { notFound } from "next/navigation";
import { HoursEditor, LeaveEditor } from "@/components/Availability";
import { SubmitButton } from "@/components/client";
import { DoctorForm } from "@/components/DoctorForm";
import { Flash, PageHead } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { sp, type SearchParams } from "@/lib/util";
import { inviteDoctor, resetLogin, setLoginActive, updateDoctor } from "../actions";

export default async function DoctorDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const me = await requireRole("admin", "staff");
  const { id } = await params;
  const q = await sp(searchParams);
  const sb = await createClient();
  const { data: d } = await sb.from("doctors").select("*, doctor_specialisations(specialisation_id)").eq("id", id).maybeSingle();
  if (!d) notFound();
  const [{ data: specs }, { data: hours }, { data: leave }, { data: login }] = await Promise.all([
    sb.from("specialisations").select("id, name_en, active").order("sort_order"),
    sb.from("doctor_hours").select("id, weekday, start_time, end_time").eq("doctor_id", id),
    sb.from("doctor_leave").select("id, starts_at, ends_at, reason").eq("doctor_id", id).gt("ends_at", new Date().toISOString()).order("starts_at"),
    me.role === "admin" ? sb.from("staff").select("user_id, email, active").eq("doctor_id", id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const selected = ((d.doctor_specialisations ?? []) as { specialisation_id: string }[]).map((x) => x.specialisation_id);
  const here = `/admin/doctors/${id}`;

  return (
    <>
      <PageHead title={d.full_name} sub={`${d.qualifications}${d.registration_no ? ` · Reg. ${d.registration_no}` : ""}`} />
      <Flash ok={q("ok")} err={q("err")} />
      <div className="grid2">
        <div className="stack">
          {me.role === "admin" ? (
            <div className="card"><h2>Profile, fee &amp; listing</h2>
              <DoctorForm action={updateDoctor} specs={specs ?? []} doctor={d} selected={selected} submit="Save changes" />
            </div>
          ) : (
            <div className="card"><h2>Profile</h2><p className="muted">Only admins can change doctor profiles and fees.</p></div>
          )}
          {me.role === "admin" && (
            <div className="card">
              <h2>Doctor Panel login</h2>
              {login ? (
                <>
                  <p><b>{login.email}</b> · {login.active ? <span className="pill green">Active</span> : <span className="pill grey">Deactivated</span>}</p>
                  <div className="actions">
                    <form action={resetLogin}><input type="hidden" name="email" value={login.email} /><input type="hidden" name="return_to" value={here} /><SubmitButton className="btn sm">Send password reset</SubmitButton></form>
                    <form action={setLoginActive}>
                      <input type="hidden" name="user_id" value={login.user_id} /><input type="hidden" name="return_to" value={here} />
                      <input type="hidden" name="active" value={login.active ? "0" : "1"} />
                      <SubmitButton className={login.active ? "btn sm danger" : "btn sm"} confirm={login.active ? "Deactivate this login?" : undefined}>{login.active ? "Deactivate login" : "Re-activate login"}</SubmitButton>
                    </form>
                  </div>
                </>
              ) : (
                <form action={inviteDoctor}>
                  <input type="hidden" name="id" value={d.id} /><input type="hidden" name="full_name" value={d.full_name} />
                  <label className="f">Email</label><input name="email" type="email" required />
                  <div className="actions"><SubmitButton>Send invite</SubmitButton></div>
                </form>
              )}
            </div>
          )}
        </div>
        <div className="stack">
          {me.role === "admin" ? (
            <>
              <HoursEditor doctorId={id} hours={hours ?? []} returnTo={here} />
              <LeaveEditor doctorId={id} leave={leave ?? []} returnTo={here} />
            </>
          ) : <div className="card"><h2>Hours &amp; leave</h2><p className="muted">Managed by the doctor or an admin.</p></div>}
        </div>
      </div>
    </>
  );
}
