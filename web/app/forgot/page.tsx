import type { Metadata } from "next";
import { ForgotForm } from "@/components/AuthForms";
import { Logo } from "@/components/ui";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPage() {
  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <div className="brand" style={{ padding: "0 0 14px" }}>
          <Logo />
          <div><b>Reset password</b><span>We&apos;ll email you a link</span></div>
        </div>
        <ForgotForm />
      </div>
    </div>
  );
}
