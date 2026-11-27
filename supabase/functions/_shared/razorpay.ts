// Razorpay Payment Links + webhook verification (SOW 3.12: one gateway, Razorpay).
// Docs: https://razorpay.com/docs/api/payments/payment-links/
import { hmacSha256Hex, safeEqual } from "./util.ts";

export interface RazorpayConfig { keyId: string; keySecret: string; webhookSecret: string }

export type PaymentLinkInput = {
  amountInr: number;
  referenceId: string;       // unique per link, ≤ 40 chars
  description: string;
  customerName: string;
  customerContact: string;   // +91XXXXXXXXXX
  expireBy: Date;            // Razorpay requires ≥ 15 minutes in the future
  notes: Record<string, string>;
  callbackUrl?: string;
};

export interface PaymentGateway {
  createLink(input: PaymentLinkInput): Promise<{ id: string; url: string }>;
}

export class Razorpay implements PaymentGateway {
  constructor(private cfg: RazorpayConfig, private fetchFn: typeof fetch = fetch) {}

  private get auth() { return "Basic " + btoa(`${this.cfg.keyId}:${this.cfg.keySecret}`); }

  async createLink(i: PaymentLinkInput): Promise<{ id: string; url: string }> {
    const res = await this.fetchFn("https://api.razorpay.com/v1/payment_links", {
      method: "POST",
      headers: { Authorization: this.auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: Math.round(i.amountInr * 100),   // paise
        currency: "INR",
        accept_partial: false,
        expire_by: Math.floor(i.expireBy.getTime() / 1000),
        reference_id: i.referenceId.slice(0, 40),
        description: i.description.slice(0, 2048),
        customer: { name: i.customerName.slice(0, 100), contact: i.customerContact },
        notify: { sms: false, email: false },   // the link is sent on WhatsApp instead
        reminder_enable: false,
        notes: i.notes,
        ...(i.callbackUrl ? { callback_url: i.callbackUrl, callback_method: "get" } : {}),
      }),
    });
    const json = await res.json().catch(() => ({})) as { id?: string; short_url?: string; error?: { description?: string } };
    if (!res.ok || !json.id || !json.short_url) {
      throw new Error(`Razorpay ${res.status}: ${json.error?.description ?? "could not create payment link"}`);
    }
    return { id: json.id, url: json.short_url };
  }

  async cancelLink(id: string): Promise<void> {
    await this.fetchFn(`https://api.razorpay.com/v1/payment_links/${id}/cancel`, {
      method: "POST", headers: { Authorization: this.auth },
    }).catch(() => undefined);
  }
}

/** X-Razorpay-Signature = HMAC-SHA256(raw body, webhook secret), hex. */
export async function verifyRazorpaySignature(raw: string | Uint8Array, signature: string | null, secret: string): Promise<boolean> {
  if (!signature || !secret) return false;
  return safeEqual(signature, await hmacSha256Hex(secret, raw));
}
