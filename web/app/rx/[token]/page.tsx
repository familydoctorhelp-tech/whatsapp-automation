import type { Metadata } from "next";
import { PrintButton } from "@/components/client";
import { PrescriptionView } from "@/components/PrescriptionView";
import { Logo } from "@/components/ui";
import { rxByToken } from "@/lib/rxPublic";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Prescription", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function PublicPrescription({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Both lookups at once: one round trip to the database instead of two for patients opening a link.
  const [rx, { data: s }] = await Promise.all([
    rxByToken(token),
    adminClient().from("settings").select("pharmacy_name, pharmacy_whatsapp").single(),
  ]);
  if (!rx) {
    return (
      <div className="auth-wrap">
        <div className="card auth-card" style={{ textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}><Logo size={48} /></div>
          <h2>ಲಿಂಕ್ ಅವಧಿ ಮುಗಿದಿದೆ · Link expired</h2>
          <p className="muted" style={{ marginTop: 8 }}>
            WhatsApp ನಲ್ಲಿ <b>menu → ನನ್ನ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್</b> ಆಯ್ಕೆಮಾಡಿ ಹೊಸ ಲಿಂಕ್ ಪಡೆಯಿರಿ.<br />
            On WhatsApp, type <b>menu</b> and choose <b>My prescriptions</b> for a fresh link.
          </p>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="rx"><PrescriptionView rx={rx} /></div>
      <div className="rx-bar">
        <div className="inner">
          {s?.pharmacy_whatsapp && (
            <a className="cta" href={`/rx/${token}/pharmacy`} rel="noreferrer">
              💊 {s.pharmacy_name} ಗೆ ಕಳುಹಿಸಿ · Send to {s.pharmacy_name}
            </a>
          )}
          <PrintButton label="Print / PDF" />
        </div>
      </div>
    </>
  );
}
