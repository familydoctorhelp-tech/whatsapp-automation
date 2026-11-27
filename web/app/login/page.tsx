import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/AuthForms";
import { Flash, Logo } from "@/components/ui";
import { getMe, homeFor } from "@/lib/auth";
import { sp, type SearchParams } from "@/lib/util";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await getMe();
  if (me) redirect(homeFor(me.role));
  const q = await sp(searchParams);
  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <div className="brand" style={{ padding: "0 0 14px" }}>
          <Logo />
          <div><b>Family Doctor</b><span>Doctor &amp; admin sign in</span></div>
        </div>
        <Flash err={q("err")} />
        <LoginForm />
      </div>
    </div>
  );
}
