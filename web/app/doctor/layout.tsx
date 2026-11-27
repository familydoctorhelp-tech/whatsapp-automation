import { Shell } from "@/components/Shell";
import { requireDoctor } from "@/lib/auth";

export default async function DoctorLayout({ children }: { children: React.ReactNode }) {
  const me = await requireDoctor();
  return (
    <Shell me={me} nav={[{ href: "/doctor", label: "Appointments" }, { href: "/doctor/availability", label: "Hours & leave" }]}>
      {children}
    </Shell>
  );
}
