import Link from "next/link";
import { POLICIES } from "@/lib/policies";
import { Logo } from "./ui";

export function PolicyPage({ which }: { which: keyof typeof POLICIES }) {
  const p = POLICIES[which];
  const draft = JSON.stringify(p).includes("[");
  return (
    <div className="public">
      <div className="topbar"><Link href="/" className="brand" style={{ padding: 0, textDecoration: "none", color: "inherit" }}><Logo /><div><b>Dr. Trimurthy Family Doctor</b><span>{p.title}</span></div></Link></div>
      <div className="card prose">
        {draft && <div className="notice">Draft — the clinic will finalise this text.</div>}
        <h1>{p.title}</h1>
        <p className="muted small">Last updated: {p.updated}</p>
        {p.sections.map((s) => (
          <section key={s.h}><h2>{s.h}</h2>{s.p.map((x, i) => <p key={i}>{x}</p>)}</section>
        ))}
      </div>
      <footer className="footer">
        <Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/refund">Cancellation &amp; refund</Link><Link href="/contact">Contact</Link>
      </footer>
    </div>
  );
}
