import { revalidatePath } from "next/cache";
import { SubmitButton } from "@/components/client";
import { Empty, Flash, PageHead } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { back, dbMessage, num, sp, str, type SearchParams } from "@/lib/util";

const PAGE = "/admin/specialisations";

async function createSpec(fd: FormData) {
  "use server";
  await requireRole("admin");
  const sb = await createClient();
  const { error } = await sb.from("specialisations").insert({
    name_en: str(fd, "name_en").slice(0, 60), name_kn: str(fd, "name_kn").slice(0, 60), sort_order: num(fd, "sort_order") ?? 100,
  });
  if (error) back(PAGE, { err: dbMessage(error) });
  revalidatePath(PAGE);
  back(PAGE, { ok: "Specialisation added. Assign doctors to it from their profile." });
}

async function updateSpec(fd: FormData) {
  "use server";
  await requireRole("admin");
  const sb = await createClient();
  const { error } = await sb.from("specialisations").update({
    name_en: str(fd, "name_en").slice(0, 60), name_kn: str(fd, "name_kn").slice(0, 60),
    sort_order: num(fd, "sort_order") ?? 100, active: str(fd, "active") === "1",
  }).eq("id", str(fd, "id"));
  if (error) back(PAGE, { err: dbMessage(error) });
  revalidatePath(PAGE);
  back(PAGE, { ok: "Saved. Past appointments keep the name they were booked under." });
}

export default async function Specialisations({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireRole("admin", "staff");
  const q = await sp(searchParams);
  const sb = await createClient();
  const { data } = await sb.from("specialisations").select("id, name_en, name_kn, active, sort_order, doctor_specialisations(doctor_id)").order("sort_order").order("name_en");
  type S = { id: string; name_en: string; name_kn: string; active: boolean; sort_order: number; doctor_specialisations: { doctor_id: string }[] };
  const rows = (data ?? []) as unknown as S[];
  const admin = me.role === "admin";

  return (
    <>
      <PageHead title="Specialisations" sub="Shown in this order in the WhatsApp menu (Kannada name for Kannada users). Deactivate instead of deleting." />
      <Flash ok={q("ok")} err={q("err")} />
      <div className="card" style={{ marginBottom: 16 }}>
        {rows.length === 0 ? <Empty>None yet.</Empty> : (
          <div className="tbl"><table>
            <thead><tr><th>English</th><th>Kannada</th><th>Order</th><th>Doctors</th><th>Active</th>{admin && <th />}</tr></thead>
            <tbody>{rows.map((s) => admin ? (
              <tr key={s.id}>
                <td colSpan={6} style={{ padding: 6 }}>
                  <form action={updateSpec} className="row" style={{ flexWrap: "nowrap" }}>
                    <input type="hidden" name="id" value={s.id} />
                    <input name="name_en" defaultValue={s.name_en} required maxLength={60} />
                    <input name="name_kn" defaultValue={s.name_kn} required maxLength={60} />
                    <input name="sort_order" type="number" defaultValue={s.sort_order} style={{ width: 80 }} />
                    <span className="small muted nowrap" style={{ width: 70 }}>{s.doctor_specialisations.length} doctor(s)</span>
                    <label className="check nowrap"><input type="checkbox" name="active" value="1" defaultChecked={s.active} /> Active</label>
                    <SubmitButton className="btn sm">Save</SubmitButton>
                  </form>
                </td>
              </tr>
            ) : (
              <tr key={s.id}><td>{s.name_en}</td><td>{s.name_kn}</td><td>{s.sort_order}</td><td>{s.doctor_specialisations.length}</td><td>{s.active ? "Yes" : "No"}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      {admin && (
        <div className="card">
          <h2>Add specialisation</h2>
          <form action={createSpec}>
            <div className="form-grid">
              <div><label className="f">English name</label><input name="name_en" required maxLength={60} /></div>
              <div><label className="f">Kannada name</label><input name="name_kn" required maxLength={60} /></div>
              <div><label className="f">Order</label><input name="sort_order" type="number" defaultValue={100} /></div>
            </div>
            <p className="small muted">Keep names short: WhatsApp list rows show about 24 characters.</p>
            <div className="actions"><SubmitButton>Add</SubmitButton></div>
          </form>
        </div>
      )}
    </>
  );
}
