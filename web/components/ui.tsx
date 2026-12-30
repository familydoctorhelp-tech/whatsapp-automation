// Small presentational building blocks shared by the dashboards.
import Link from "next/link";

export function Logo({ size = 38 }: { size?: number }) {
  return (
    <div className="logo" style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 32 32">
        <text x="14.5" y="21.5" textAnchor="middle" fontFamily="var(--font-jakarta), Arial, sans-serif" fontSize="14" fontWeight="800" letterSpacing="-0.5" fill="#fff">FD</text>
        <path d="M25 3.5h2.4v2.6H30v2.4h-2.6v2.6H25V8.5h-2.6V6.1H25z" fill="#ffd166" />
      </svg>
    </div>
  );
}

export function Flash({ ok, err }: { ok?: string; err?: string }) {
  if (err) return <div className="flash err" role="alert">{err}</div>;
  if (ok) return <div className="flash ok" role="status">{ok}</div>;
  return null;
}

const STATUS: Record<string, [string, string]> = {
  held: ["Awaiting payment", "amber"], confirmed: ["Confirmed", "blue"], completed: ["Completed", "green"],
  cancelled: ["Cancelled", "grey"], expired: ["Expired", "grey"], no_show: ["No-show", "red"],
  created: ["Link sent", "amber"], paid: ["Paid", "green"], refunded: ["Refunded", "grey"],
  open: ["Open", "amber"], in_progress: ["In progress", "blue"], resolved: ["Resolved", "green"],
  follow_up: ["Follow-up", "teal"], support: ["Help", "blue"], cancel: ["Cancel request", "red"],
  reschedule: ["Reschedule request", "amber"], payment_issue: ["Payment issue", "red"],
};

export function Pill({ s }: { s: string }) {
  const [label, tone] = STATUS[s] ?? [s, "grey"];
  return <span className={`pill ${tone}`}>{label}</span>;
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Tabs({ items, current }: { items: { href: string; label: string; key: string }[]; current: string }) {
  return (
    <nav className="tabs">
      {items.map((i) => <Link key={i.key} href={i.href} className={i.key === current ? "on" : ""}>{i.label}</Link>)}
    </nav>
  );
}

/** Placeholder shown instantly while a dashboard page loads (used by loading.tsx). */
export function PageLoading() {
  return (
    <div role="status" aria-label="Loading">
      <div className="skel skel-title" />
      <div className="card">
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="skel skel-row" />)}
      </div>
    </div>
  );
}
