// Razorpay webhook. Razorpay Dashboard → Webhooks: URL = <project>/functions/v1/razorpay-webhook,
// secret = RAZORPAY_WEBHOOK_SECRET, events: payment_link.paid, payment_link.expired, payment_link.cancelled.
import { background, buildDeps, env, json } from "../_shared/deps.ts";
import { onPaymentConfirmed, sendPaymentIssue } from "../_shared/notifier.ts";
import { verifyRazorpaySignature } from "../_shared/razorpay.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const raw = await req.text();
  if (!(await verifyRazorpaySignature(raw, req.headers.get("x-razorpay-signature"), env("RAZORPAY_WEBHOOK_SECRET")))) {
    return new Response("invalid signature", { status: 401 });
  }

  // deno-lint-ignore no-explicit-any
  const evt = JSON.parse(raw) as any;
  const deps = buildDeps();
  const link = evt?.payload?.payment_link?.entity;

  if (evt.event === "payment_link.paid" && link?.id) {
    const payment = evt.payload?.payment?.entity ?? {};
    const res = await deps.repo.confirmPayment(link.id, payment.id ?? `link:${link.id}`, Math.floor((payment.amount ?? link.amount_paid ?? 0) / 100), evt);
    console.log(JSON.stringify({ msg: "payment", link: link.id, ...res }));

    if (res.result === "confirmed" && res.appointment_id) {
      await background(onPaymentConfirmed(deps, res.appointment_id));
    } else if ((res.result === "needs_refund" || res.result === "amount_mismatch") && res.appointment_id) {
      await background((async () => {
        const a = await deps.repo.appointment(res.appointment_id!);
        if (!a) return;
        const r = await deps.repo.createRequest({
          type: "payment_issue", contact_id: a.contact_id, patient_id: a.patient_id, appointment_id: a.id,
          message: `Payment ${payment.id ?? link.id} received but booking not confirmed (${res.reason ?? res.result}). Refund or reschedule.`,
        });
        await sendPaymentIssue(deps, a, r.code);
      })());
    }
  } else if ((evt.event === "payment_link.expired" || evt.event === "payment_link.cancelled") && link?.id) {
    await deps.repo.markPaymentLink(link.id, evt.event.endsWith("expired") ? "expired" : "cancelled");
  }
  return json({ ok: true });
});
