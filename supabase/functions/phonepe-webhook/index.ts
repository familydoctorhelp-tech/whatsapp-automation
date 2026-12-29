// PhonePe Standard Checkout v2 webhook.
// PhonePe Business Dashboard → Developer Settings → Webhook:
//   URL = <project>/functions/v1/phonepe-webhook
//   Authentication = SHA (Username & Password) → PHONEPE_WEBHOOK_USERNAME / PHONEPE_WEBHOOK_PASSWORD
//   Events = checkout.order.completed, checkout.order.failed
import { background, buildDeps, env, json } from "../_shared/deps.ts";
import { onPaymentConfirmed, sendPaymentIssue } from "../_shared/notifier.ts";
import { verifyPhonePeWebhook } from "../_shared/phonepe.ts";

type PhonePeWebhookEvent = {
  event?: string;
  payload?: {
    merchantOrderId?: string;
    orderId?: string;
    state?: string;
    amount?: number; // paise
    paymentDetails?: { transactionId?: string; state?: string; amount?: number }[];
  };
};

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

  if (evt.event === "checkout.order.completed" && payload.state === "COMPLETED" && merchantOrderId) {
    const completedTx = payload.paymentDetails?.find((d) => d.state === "COMPLETED") ?? payload.paymentDetails?.[0];
    const paymentId = completedTx?.transactionId ?? payload.orderId ?? `order:${merchantOrderId}`;
    const amountPaise = payload.amount ?? completedTx?.amount ?? 0;
    const res = await deps.repo.confirmPayment(merchantOrderId, paymentId, Math.floor(amountPaise / 100), evt);
    console.log(JSON.stringify({ msg: "payment", order: merchantOrderId, paymentId, ...res }));

    if (res.result === "confirmed" && res.appointment_id) {
      await background(onPaymentConfirmed(deps, res.appointment_id));
    } else if ((res.result === "needs_refund" || res.result === "amount_mismatch") && res.appointment_id) {
      await background((async () => {
        const a = await deps.repo.appointment(res.appointment_id!);
        if (!a) return;
        const r = await deps.repo.createRequest({
          type: "payment_issue",
          contact_id: a.contact_id,
          patient_id: a.patient_id,
          appointment_id: a.id,
          message: `Payment ${paymentId} received but booking not confirmed (${res.reason ?? res.result}). Refund or reschedule.`,
        });
        await sendPaymentIssue(deps, a, r.code);
      })());
    }
  } else if (evt.event === "checkout.order.failed" && merchantOrderId) {
    await deps.repo.markPaymentLink(merchantOrderId, "expired");
  }

  return json({ ok: true });
});
