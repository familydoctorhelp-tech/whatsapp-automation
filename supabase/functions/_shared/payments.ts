// Shared payment outcome handler used by BOTH phonepe-webhook and scheduler reconciliation.
import { notifyClinic, onPaymentConfirmed, sendPaymentFailed, sendPaymentIssue } from "./notifier.ts";
import type { Deps } from "./types.ts";

export type PaymentOutcome =
  | { result: "confirmed" | "duplicate" | "needs_refund" | "amount_mismatch" | "unknown_link" | string; appointment_id?: string; reason?: string };

/** Process a verified completed PhonePe payment (idempotent across webhook + scheduler). */
export async function handlePaymentCompleted(
  d: Deps,
  merchantOrderId: string,
  paymentId: string,
  amountPaise: number,
  raw: unknown,
): Promise<PaymentOutcome> {
  const res = await d.repo.confirmPayment(merchantOrderId, paymentId, Math.floor(amountPaise / 100), raw);
  d.log?.("payment", { order: merchantOrderId, paymentId, ...res });

  if (res.result === "confirmed" && res.appointment_id) {
    await onPaymentConfirmed(d, res.appointment_id);
  } else if ((res.result === "needs_refund" || res.result === "amount_mismatch") && res.appointment_id) {
    const a = await d.repo.appointment(res.appointment_id);
    if (a) {
      const r = await d.repo.createRequest({
        type: "payment_issue",
        contact_id: a.contact_id,
        patient_id: a.patient_id,
        appointment_id: a.id,
        message: `Payment ${paymentId} received but booking not confirmed (${res.reason ?? res.result}). Refund or reschedule.`,
      });
      await sendPaymentIssue(d, a, r.code);
      await notifyClinic(d, "Payment issue", `Request ${r.code} for ${a.code} (${res.reason ?? res.result})`);
    }
  }
  return res;
}

/** Process a failed PhonePe payment: mark link expired and notify the patient once per appointment. */
export async function handlePaymentFailed(d: Deps, merchantOrderId: string, appointmentId?: string): Promise<void> {
  await d.repo.markPaymentLink(merchantOrderId, "expired");
  if (!appointmentId) return;
  const a = await d.repo.appointment(appointmentId);
  if (!a || a.status === "confirmed" || a.status === "completed") return;
  await sendPaymentFailed(d, a);
}
