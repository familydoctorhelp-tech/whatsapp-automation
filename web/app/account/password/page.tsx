import type { Metadata } from "next";
import { PasswordForm } from "@/components/AuthForms";
import { Logo } from "@/components/ui";

export const metadata: Metadata = { title: "Set password" };

export default function PasswordPage() {
  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <div className="brand" style={{ padding: "0 0 14px" }}>
          <Logo />
          <div><b>Set your password</b><span>At least 10 characters</span></div>
        </div>
        <PasswordForm />
      </div>
    </div>
  );
}
