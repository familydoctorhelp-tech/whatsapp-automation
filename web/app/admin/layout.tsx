import { Shell } from "@/components/Shell";
import { requireRole } from "@/lib/auth";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await requireRole("admin", "staff");
  const nav = [
    { href: "/admin", label: "Overview" },
    { href: "/admin/appointments", label: "Appointments" },
    { href: "/admin/requests", label: "Follow-ups & help" },
    { href: "/admin/patients", label: "Patients" },
    { href: "/admin/doctors", label: "Doctors" },
    { href: "/admin/specialisations", label: "Specialisations" },
    { href: "/admin/pharmacy", label: "Pharmacy handoffs" },
    { href: "/admin/feedback", label: "Feedback" },
    ...(me.role === "admin" ? [{ href: "/admin/staff", label: "Staff logins" }, { href: "/admin/settings", label: "Settings" }] : []),
  ];
  return <Shell me={me} nav={nav}>{children}</Shell>;
}
