import type { Metadata } from "next";
import { Logo } from "@/components/ui";

export const metadata: Metadata = { title: "Payment received", robots: { index: false } };

// PhonePe sends the patient here after paying. We never trust these query parameters:
// the booking is confirmed only by the authenticated PhonePe webhook.
export default function Paid() {
  return (
    <div className="auth-wrap">
      <div className="card auth-card" style={{ textAlign: "center" }}>
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}><Logo size={48} /></div>
        <h1>ಧನ್ಯವಾದಗಳು · Thank you</h1>
        <p style={{ marginTop: 10 }}>ನಿಮ್ಮ ಪಾವತಿ ಸ್ವೀಕರಿಸಲಾಗುತ್ತಿದೆ. ದೃಢೀಕರಣ ಮತ್ತು Google Meet ಲಿಂಕ್ WhatsApp ನಲ್ಲಿ ಬರುತ್ತದೆ.</p>
        <p className="muted">Your payment is being confirmed. The confirmation and your Google Meet link will arrive on WhatsApp in a moment.</p>
        <p className="small muted">You can close this page and go back to WhatsApp.</p>
      </div>
    </div>
  );
}
