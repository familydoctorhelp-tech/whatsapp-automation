// PhonePe Payment Links webhook.
// PhonePe Business Dashboard → Developer Settings → Webhook:
//   URL = <project>/functions/v1/phonepe-webhook
//   Authentication = SHA (Username & Password) → PHONEPE_WEBHOOK_USERNAME / PHONEPE_WEBHOOK_PASSWORD
//   Events = paylink.order.completed, paylink.order.failed
//   (checkout.order.* is still accepted for orders created before the switch to Payment Links)
import { background, buildDeps, env, json } from "../_shared/deps.ts";
import { handlePaymentCompleted, handlePaymentFailed } from "../_shared/payments.ts";
import { verifyPhonePeWebhook } from "../_shared/phonepe.ts";

type PhonePeWebhookEvent = {
  event?: string;
  payload?: {
    merchantOrderId?: string;
    orderId?: string;
    state?: string;
    amount?: number; // paise
    metaInfo?: Record<string, string>;
    paymentDetails?: { transactionId?: string; state?: string; amount?: number }[];
  };
};

function appointmentIdFromMeta(meta?: Record<string, string>): string | undefined {
  if (!meta) return undefined;
  for (const v of Object.values(meta)) {
    if (typeof v === "string" && v.startsWith("appointment_id:")) return v.slice("appointment_id:".length);
  }
  return undefined;
}

const COMPLETED = new Set(["paylink.order.completed", "checkout.order.completed"]);
const FAILED = new Set(["paylink.order.failed", "checkout.order.failed"]);

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const ok = await verifyPhonePeWebhook(
    req.headers.get("authorization"),
    env("PHONEPE_WEBHOOK_USERNAME"),
    env("PHONEPE_WEBHOOK_PASSWORD"),
  );
  if (!ok) return new Response("invalid signature", { status: 401 });

  const evt = await req.json().catch(() => ({})) as PhonePeWebhookEvent;
  const deps = buildDeps();
  const payload = evt.payload ?? {};
  const merchantOrderId = payload.merchantOrderId;

  if (COMPLETED.has(evt.event ?? "") && payload.state === "COMPLETED" && merchantOrderId) {
    const completedTx = payload.paymentDetails?.find((d) => d.state === "COMPLETED") ?? payload.paymentDetails?.[0];
    const paymentId = completedTx?.transactionId ?? payload.orderId ?? `order:${merchantOrderId}`;
    const amountPaise = payload.amount ?? completedTx?.amount ?? 0;
    await background(handlePaymentCompleted(deps, merchantOrderId, paymentId, amountPaise, evt));
  } else if (FAILED.has(evt.event ?? "") && merchantOrderId) {
    await background(handlePaymentFailed(deps, merchantOrderId, appointmentIdFromMeta(payload.metaInfo)));
  }

  return json({ ok: true });
});
