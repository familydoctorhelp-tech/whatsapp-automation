import { revalidatePath } from "next/cache";
import { SubmitButton } from "@/components/client";
import { Flash, PageHead } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { fmt } from "@/lib/format";
import { inviteLogin } from "@/lib/invite";
import { createClient } from "@/lib/supabase/server";
import { back, sp, str, type SearchParams } from "@/lib/util";
import { resetLogin, setLoginActive } from "../doctors/actions";

const PAGE = "/admin/staff";

async function inviteStaff(fd: FormData) {
  "use server";
  await requireRole("admin");
  const role = str(fd, "role") === "admin" ? "admin" : "staff";
  const name = str(fd, "full_name");
  if (name.length < 2) back(PAGE, { err: "Enter the person's name." });
  const err = await inviteLogin(str(fd, "email"), name, role, null);
  if (err) back(PAGE, { err });
  revalidatePath(PAGE);
  back(PAGE, { ok: "Invite sent." });
}

export default async function Staff({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireRole("admin");
  const q = await sp(searchParams);
  const sb = await createClient();
  const { data } = await sb.from("staff").select("user_id, role, full_name, email, active, created_at, doctors(full_name)").order("role").order("full_name");
  type S = { user_id: string; role: string; full_name: string; email: string; active: boolean; created_at: string };
  const rows = (data ?? []) as unknown as S[];

  return (
    <>
      <PageHead title="Staff logins" sub="Admins manage everything. Front-desk staff handle appointments, patients and requests but can't change doctors, fees or settings." />
      <Flash ok={q("ok")} err={q("err")} />
      <div className="grid2">
        <div className="card">
          <div className="tbl"><table>
            <thead><tr><th>Name</th><th>Role</th><th>Status</th><th /></tr></thead>
            <tbody>{rows.map((s) => (
              <tr key={s.user_id}>
                <td><b>{s.full_name}</b><div className="small muted">{s.email} · since {fmt.shortDate(s.created_at)}</div></td>
                <td style={{ textTransform: "capitalize" }}>{s.role === "staff" ? "Front desk" : s.role}</td>
                <td>{s.active ? <span className="pill green">Active</span> : <span className="pill grey">Deactivated</span>}</td>
                <td className="nowrap" style={{ textAlign: "right" }}>
                  <form action={resetLogin} style={{ display: "inline" }}><input type="hidden" name="email" value={s.email} /><input type="hidden" name="return_to" value={PAGE} /><SubmitButton className="btn sm">Reset password</SubmitButton></form>{" "}
                  {s.user_id !== me.userId && (
                    <form action={setLoginActive} style={{ display: "inline" }}>
                      <input type="hidden" name="user_id" value={s.user_id} /><input type="hidden" name="return_to" value={PAGE} /><input type="hidden" name="active" value={s.active ? "0" : "1"} />
                      <SubmitButton className={s.active ? "btn sm danger" : "btn sm"} confirm={s.active ? `Deactivate ${s.full_name}?` : undefined}>{s.active ? "Deactivate" : "Re-activate"}</SubmitButton>
                    </form>
                  )}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
          <p className="small muted">Doctor logins are created from each doctor&apos;s page.</p>
        </div>
        <div className="card">
          <h2>Invite admin or front desk</h2>
          <form action={inviteStaff}>
            <label className="f">Name</label><input name="full_name" required />
            <label className="f">Email</label><input name="email" type="email" required />
            <label className="f">Role</label>
            <select name="role" defaultValue="staff"><option value="staff">Front desk</option><option value="admin">Admin</option></select>
            <div className="actions"><SubmitButton>Send invite</SubmitButton></div>
          </form>
        </div>
      </div>
    </>
  );
}
