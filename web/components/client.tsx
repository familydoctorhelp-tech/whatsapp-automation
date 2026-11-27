"use client";
// Small interactive pieces.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useFormStatus } from "react-dom";

export function SubmitButton({ children, className = "btn primary", confirm, name, value }:
  { children: React.ReactNode; className?: string; confirm?: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} name={name} value={value}
      onClick={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      {pending ? "Saving…" : children}
    </button>
  );
}

export function NavLinks({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <nav className="nav">
      {items.map((i) => {
        const on = i.href === path || (i.href !== "/admin" && i.href !== "/doctor" && path.startsWith(i.href));
        return <Link key={i.href} href={i.href} className={on ? "on" : ""}>{i.label}</Link>;
      })}
    </nav>
  );
}

export function PrintButton({ label }: { label: string }) {
  return <button type="button" className="btn" onClick={() => window.print()}>{label}</button>;
}
