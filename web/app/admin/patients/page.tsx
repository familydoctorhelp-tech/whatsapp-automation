import Link from "next/link";
import { Empty, PageHead } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { fmt } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { sp, type SearchParams } from "@/lib/util";

export default async function Patients({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("admin", "staff");
  const q = await sp(searchParams);
  const term = q("q").trim();
  const sb = await createClient();

  let query = sb.from("patients").select("id, code, full_name, age, gender, relation, active, created_at, contacts!inner(wa_id, profile_name)")
    .order("created_at", { ascending: false }).limit(100);
  if (term) {
    const digits = term.replace(/\D/g, "");
    if (/^fd-?\d+$/i.test(term)) query = query.ilike("code", `%${digits}%`);
    else if (digits.length >= 5) query = query.like("contacts.wa_id", `%${digits}%`);
    else query = query.ilike("full_name", `%${term.replace(/[%_,()]/g, "")}%`);
  }
  const { data } = await query;
  type P = { id: string; code: string; full_name: string; age: number | null; gender: string | null; relation: string; active: boolean; created_at: string;
    contacts: { wa_id: string; profile_name: string | null } };
  const rows = (data ?? []) as unknown as P[];

  return (
    <>
      <PageHead title="Patients" sub="Each person has their own record. One WhatsApp number can book for a whole family." />
      <form className="card row" style={{ marginBottom: 16 }}>
        <input name="q" defaultValue={term} placeholder="Search by name, patient ID (FD-001001) or WhatsApp number" style={{ flex: 1, minWidth: 240 }} />
        <button className="btn primary">Search</button>
      </form>
      <div className="card">
        {rows.length === 0 ? <Empty>No patients found.</Empty> : (
          <div className="tbl"><table>
            <thead><tr><th>Patient</th><th>ID</th><th>Age / gender</th><th>Relation</th><th>WhatsApp</th><th>Added</th></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id}>
                <td><Link href={`/admin/patients/${p.id}`}><b>{p.full_name}</b></Link>{!p.active && <span className="pill grey" style={{ marginLeft: 6 }}>inactive</span>}</td>
                <td className="mono">{p.code}</td>
                <td>{p.age ?? "—"} · {p.gender ?? "—"}</td>
                <td style={{ textTransform: "capitalize" }}>{p.relation}</td>
                <td className="nowrap small">{fmt.phone(p.contacts.wa_id)}{p.contacts.profile_name ? ` · ${p.contacts.profile_name}` : ""}</td>
                <td className="small muted nowrap">{fmt.shortDate(p.created_at)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
