import { Empty, PageHead } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { fmt } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export default async function Feedback() {
  await requireRole("admin", "staff");
  const sb = await createClient();
  const [{ data: ratings }, { data: doctors }, { data: recent }, { data: settings }] = await Promise.all([
    sb.from("doctor_ratings").select("doctor_id, avg_rating, ratings"),
    sb.from("doctors").select("id, full_name").order("full_name"),
    sb.from("feedback").select("id, rating, comment, created_at, appointments(code, doctors(full_name), patients(full_name))").order("created_at", { ascending: false }).limit(100),
    sb.from("settings").select("min_ratings_to_show").single(),
  ]);
  const byDoctor = new Map((ratings ?? []).map((r) => [r.doctor_id, r]));
  type F = { id: string; rating: number; comment: string | null; created_at: string; appointments: { code: string; doctors: { full_name: string } | null; patients: { full_name: string } | null } | null };
  const min = settings?.min_ratings_to_show ?? 5;

  return (
    <>
      <PageHead title="Patient feedback" sub={`Genuine ratings only. A doctor's average appears in WhatsApp once they have ${min} or more ratings.`} />
      <div className="grid2">
        <div className="card">
          <h2>Latest feedback</h2>
          {(recent ?? []).length === 0 ? <Empty>No feedback yet. Patients are asked automatically after each consultation.</Empty> : (
            <div className="tbl"><table><tbody>
              {((recent ?? []) as unknown as F[]).map((f) => (
                <tr key={f.id}>
                  <td className="nowrap">{"⭐".repeat(f.rating)}</td>
                  <td><b>{f.appointments?.doctors?.full_name}</b> · <span className="small muted">{f.appointments?.code} · {f.appointments?.patients?.full_name}</span>
                    {f.comment && <div style={{ marginTop: 4 }}>&ldquo;{f.comment}&rdquo;</div>}</td>
                  <td className="small muted nowrap">{fmt.shortDate(f.created_at)}</td>
                </tr>
              ))}
            </tbody></table></div>
          )}
        </div>
        <div className="card">
          <h2>By doctor</h2>
          <div className="tbl"><table><tbody>
            {(doctors ?? []).map((d) => {
              const r = byDoctor.get(d.id);
              return (
                <tr key={d.id}>
                  <td>{d.full_name}</td>
                  <td className="nowrap">{r ? `⭐ ${r.avg_rating}` : "—"}</td>
                  <td className="small muted nowrap">{r ? `${r.ratings} rating(s)` : "none yet"}{r && r.ratings < min ? " · not shown yet" : ""}</td>
                </tr>
              );
            })}
          </tbody></table></div>
        </div>
      </div>
    </>
  );
}
