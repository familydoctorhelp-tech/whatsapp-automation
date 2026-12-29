// PhonePe Payment Links + webhook verification (OAuth 2.0 + SHA-256 Authorization header).
// Payment Links are used because the link is opened from WhatsApp. Standard Checkout pages expect to be
// opened from the merchant's registered website, and UPI failed there with HTTP 400.
// Docs: https://developer.phonepe.com/payment-gateway/payment-links/api-reference-payment-links/create-payment-links
import { safeEqual, sha256Hex } from "./util.ts";

export type PhonePeEnv = "sandbox" | "production";

export interface PhonePeConfig {
  env: PhonePeEnv;
  clientId: string;
  clientSecret: string;
  clientVersion: string;
  webhookUsername: string;
  webhookPassword: string;
}

export type PaymentLinkInput = {
  amountInr: number;
  referenceId: string;       // unique merchantOrderId per order, ≤ 63 chars
  description: string;
  customerName: string;
  customerContact: string;   // +91XXXXXXXXXX
  expireBy: Date;            // the link stops working at this time (same as the slot hold)
  notes: Record<string, string>;
};

export interface PaymentGateway {
  createLink(input: PaymentLinkInput): Promise<{ id: string; url: string }>;
}

export type PhonePeOrderStatus = {
  orderId?: string;
  state?: "ACTIVE" | "COMPLETED" | "FAILED" | "EXPIRED" | "CANCELLED" | string;
  amount?: number; // paise
  expireAt?: number;
  paymentDetails?: { transactionId?: string; state?: string; amount?: number; paymentMode?: string }[];
};

const BASES = {
  sandbox: {
    auth: "https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token",
    api: "https://api-preprod.phonepe.com/apis/pg-sandbox",
  },
  production: {
    auth: "https://api.phonepe.com/apis/identity-manager/v1/oauth/token",
    api: "https://api.phonepe.com/apis/pg",
  },
} as const;

export class PhonePe implements PaymentGateway {
  private token: { value: string; expiresAtMs: number } | null = null;

  constructor(private cfg: PhonePeConfig, private fetchFn: typeof fetch = fetch, private now: () => number = () => Date.now()) {}

  isConfigured(): boolean {
    return Boolean(this.cfg.clientId && this.cfg.clientSecret);
  }

  private get urls() { return BASES[this.cfg.env === "production" ? "production" : "sandbox"]; }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAtMs - 60_000 > this.now()) return this.token.value;

    const body = new URLSearchParams({
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      client_version: this.cfg.clientVersion || "1",
      grant_type: "client_credentials",
    });

    const res = await this.fetchFn(this.urls.auth, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const json = await res.json().catch(() => ({})) as { access_token?: string; expires_at?: number; message?: string };
    if (!res.ok || !json.access_token) {
      throw new Error(`PhonePe auth ${res.status}: ${json.message ?? "could not obtain access token"}`);
    }
    // PhonePe returns expires_at in epoch seconds; default to 15 min if absent.
    const expiresAtMs = json.expires_at ? json.expires_at * 1000 : this.now() + 15 * 60_000;
    this.token = { value: json.access_token, expiresAtMs };
    return json.access_token;
  }

  async createLink(i: PaymentLinkInput): Promise<{ id: string; url: string }> {
    const token = await this.accessToken();
    const merchantOrderId = i.referenceId.slice(0, 63);
    const metaInfo: Record<string, string> = {};
    Object.entries(i.notes).slice(0, 15).forEach(([k, v], idx) => {
      metaInfo[`udf${idx + 1}`] = `${k}:${v}`.slice(0, 256);
    });

    const res = await this.fetchFn(`${this.urls.api}/paylinks/v1/pay`, {
      method: "POST",
      headers: {
        Authorization: `O-Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        merchantOrderId,
        amount: Math.round(i.amountInr * 100), // paise
        description: i.description.slice(0, 150),
        paymentFlow: {
          type: "PAYLINK",
          customerDetails: { name: i.customerName, phoneNumber: i.customerContact },
          notificationChannels: { SMS: false, EMAIL: false }, // the bot sends the link on WhatsApp
          expireAt: i.expireBy.getTime(), // epoch milliseconds
        },
        ...(Object.keys(metaInfo).length ? { metaInfo } : {}),
      }),
    });

    const json = await res.json().catch(() => ({})) as { paylinkUrl?: string; orderId?: string; message?: string; code?: string };
    if (!res.ok || !json.paylinkUrl) {
      throw new Error(`PhonePe ${res.status}: ${json.message ?? json.code ?? "could not create payment"}`);
    }
    // Store merchantOrderId as link_id so webhook payloads and status checks match directly.
    return { id: merchantOrderId, url: json.paylinkUrl };
  }

  async getOrderStatus(merchantOrderId: string): Promise<PhonePeOrderStatus> {
    const token = await this.accessToken();
    const res = await this.fetchFn(`${this.urls.api}/paylinks/v1/${encodeURIComponent(merchantOrderId)}/status?details=true`, {
      method: "GET",
      headers: { Authorization: `O-Bearer ${token}` },
    });
    const json = await res.json().catch(() => ({})) as PhonePeOrderStatus & { message?: string };
    if (!res.ok) throw new Error(`PhonePe status ${res.status}: ${json.message ?? "could not fetch order status"}`);
    return json;
  }
}

/** PhonePe v2 webhook Authorization header = SHA256("<username>:<password>"), hex. */
export async function verifyPhonePeWebhook(
  authHeader: string | null,
  username: string,
  password: string,
): Promise<boolean> {
  if (!authHeader || !username || !password) return false;
  const expected = await sha256Hex(`${username}:${password}`);
  return safeEqual(authHeader.trim().toLowerCase(), expected);
}
