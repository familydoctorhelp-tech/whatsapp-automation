import type { Me } from "@/lib/auth";
import { NavLinks } from "./client";
import { Logo } from "./ui";

export function Shell({ me, nav, children }: { me: Me; nav: { href: string; label: string }[]; children: React.ReactNode }) {
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <Logo />
          <div><b>Family Doctor</b><span>{me.role === "doctor" ? "Doctor panel" : "Admin panel"}</span></div>
        </div>
        <NavLinks items={nav} />
        <div className="who">
          <div><b>{me.fullName}</b></div>
          <div className="muted">{me.email}</div>
          <div className="row" style={{ marginTop: 8 }}>
            <a href="/account/password" className="small">Change password</a>
            <form action="/auth/signout" method="post"><button className="linkbtn small">Sign out</button></form>
          </div>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
