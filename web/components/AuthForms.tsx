"use client";
import Link from "next/link";
import { useActionState } from "react";
import { sendReset, setPassword, signIn, type FormState } from "@/app/login/actions";

function Message({ state }: { state: FormState }) {
  if (state?.error) return <div className="flash err" role="alert">{state.error}</div>;
  if (state?.ok) return <div className="flash ok" role="status">{state.ok}</div>;
  return null;
}

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, undefined);
  return (
    <form action={action}>
      <Message state={state} />
      <label className="f" htmlFor="email">Email</label>
      <input id="email" name="email" type="email" autoComplete="email" required defaultValue={state?.email} key={state?.email} />
      <label className="f" htmlFor="password">Password</label>
      <input id="password" name="password" type="password" autoComplete="current-password" required />
      <div className="actions">
        <button className="btn primary" disabled={pending} style={{ flex: 1 }}>{pending ? "Signing in…" : "Sign in"}</button>
      </div>
      <p className="small" style={{ marginTop: 12 }}><Link href="/forgot">Forgot password?</Link></p>
    </form>
  );
}

export function ForgotForm() {
  const [state, action, pending] = useActionState(sendReset, undefined);
  return (
    <form action={action}>
      <Message state={state} />
      <label className="f" htmlFor="email">Email</label>
      <input id="email" name="email" type="email" autoComplete="email" required defaultValue={state?.email} key={state?.email} />
      <div className="actions"><button className="btn primary" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</button></div>
      <p className="small" style={{ marginTop: 12 }}><Link href="/login">Back to sign in</Link></p>
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(setPassword, undefined);
  return (
    <form action={action}>
      <Message state={state} />
      <label className="f" htmlFor="password">New password</label>
      <input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      <label className="f" htmlFor="confirm">Repeat password</label>
      <input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={10} required />
      <div className="actions"><button className="btn primary" disabled={pending}>{pending ? "Saving…" : "Save password"}</button></div>
    </form>
  );
}
