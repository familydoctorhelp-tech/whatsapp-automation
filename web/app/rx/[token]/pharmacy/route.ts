// "Send to GVK Herbals Pharmacy" (SOW 3.10): log the handoff, then open WhatsApp with the
// prescription details pre-filled. The PATIENT reviews and sends it from their own WhatsApp;
// the pharmacy quotes, collects payment and dispatches manually.
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { rxByToken } from "@/lib/rxPublic";
import { adminClient } from "@/lib/supabase/admin";

export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const rx = await rxByToken(token);
  const admin = adminClient();
  const { data: s } = await admin.from("settings").select("pharmacy_name, pharmacy_whatsapp").single();
  if (!rx || !s?.pharmacy_whatsapp) return NextResponse.redirect(new URL(`/rx/${token}`, request.nextUrl.origin));

  await admin.from("pharmacy_handoffs").insert({ prescription_id: rx.id });

  const items = rx.items.slice(0, 12).map((m, i) => `${i + 1}. ${m.medicine}${[m.dose, m.frequency, m.duration].some(Boolean) ? ` — ${[m.dose, m.frequency, m.duration].filter(Boolean).join(", ")}` : ""}`);
  const text = [
    `ನಮಸ್ಕಾರ ${s.pharmacy_name} 🙏`,
    `I'd like a price quote and delivery for this prescription.`,
    ``,
    `Prescription: ${rx.code}`,
    `Patient: ${rx.patient.full_name} (${rx.patient.code})`,
    `Doctor: ${rx.doctor.full_name}`,
    ``,
    `Medicines:`,
    ...items,
    ...(rx.items.length > 12 ? [`…and ${rx.items.length - 12} more (see link)`] : []),
    ``,
    `View prescription: ${env.siteUrl()}/rx/${token}`,
    ``,
    `Delivery address: `,
  ].join("\n");

  const res = NextResponse.redirect(`https://wa.me/${s.pharmacy_whatsapp}?text=${encodeURIComponent(text)}`, 302);
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("Cache-Control", "no-store");
  return res;
}
