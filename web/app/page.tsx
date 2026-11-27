import Link from "next/link";
import { Logo } from "@/components/ui";
import { env } from "@/lib/env";

export default function Home() {
  const wa = env.whatsappNumber();
  const chat = wa ? `https://wa.me/${wa}?text=${encodeURIComponent("Hi")}` : null;
  return (
    <div className="public">
      <div className="topbar">
        <div className="brand" style={{ padding: 0 }}><Logo /><div><b>Dr. Trimurthy Family Doctor</b><span>ಡಾ. ತ್ರಿಮೂರ್ತಿ ಫ್ಯಾಮಿಲಿ ಡಾಕ್ಟರ್</span></div></div>
        <Link href="/login" className="btn sm">Doctor / staff sign in</Link>
      </div>
      <section className="hero">
        <h1>Dr. Trimurthy Family Doctor</h1>
        <div className="tag">ನಿಮ್ಮ ಕುಟುಂಬದ ವೈದ್ಯರು, ಈಗ WhatsApp ನಲ್ಲಿ</div>
        <div className="tag" style={{ fontSize: 15 }}>Your family doctor, now on WhatsApp</div>
        {chat && <a className="btn" href={chat}>Book on WhatsApp</a>}
      </section>
      <div className="steps">
        <div className="card"><b>1. Say hi on WhatsApp</b><span className="muted">Kannada or English. No app to install.</span></div>
        <div className="card"><b>2. Choose a doctor &amp; time</b><span className="muted">Book for yourself or any family member.</span></div>
        <div className="card"><b>3. Pay securely</b><span className="muted">UPI, cards or net banking via Razorpay.</span></div>
        <div className="card"><b>4. Consult on Google Meet</b><span className="muted">Video, or camera off for audio only.</span></div>
        <div className="card"><b>5. Get your prescription</b><span className="muted">On WhatsApp — send it to GVK Herbals Pharmacy in one tap.</span></div>
      </div>
      <div className="card">
        <h2>Your privacy</h2>
        <p className="muted">Doctors never see your phone number. Your reports and prescriptions are kept private and shared only with the doctors treating you.</p>
      </div>
      <footer className="footer">
        <Link href="/privacy">Privacy policy</Link><Link href="/terms">Terms of service</Link>
        <Link href="/refund">Cancellation &amp; refund</Link><Link href="/contact">Contact</Link>
        <span className="muted">In an emergency, call 108 or visit the nearest hospital. Online consultations are not for emergencies.</span>
      </footer>
    </div>
  );
}
