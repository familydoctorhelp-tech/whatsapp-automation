// Periodic jobs, triggered every 5 minutes by pg_cron → scheduler Edge Function.
import { ensureMeet, sendFeedbackRequest, sendHoldExpired, sendMeetLinkReady, sendReminder } from "./notifier.ts";
import { handlePaymentCompleted, handlePaymentFailed } from "./payments.ts";
import type { AppointmentView, Deps } from "./types.ts";

const RECONCILE_MIN_AGE_MINS = 2;
const RECONCILE_MAX_AGE_HOURS = 6;
const RECONCILE_LIMIT = 20;

/**
 * Which reminder (if any) to send now. Reminders are minutes-before-start, e.g. [60, 15].
 * - Send the tightest reminder whose window we're inside and that hasn't gone out yet.
 * - Mark every larger reminder as done too, so a 60-min reminder never arrives after the 15-min one.
 * - Skip (but mark) reminders for bookings made inside that window — the confirmation just went out.
 */
export function pickReminder(a: Pick<AppointmentView, "slot_start" | "confirmed_at" | "reminders_sent">, reminders: number[], now: Date):
  { send: number | null; mark: number[] } {
  const minsLeft = (new Date(a.slot_start).getTime() - now.getTime()) / 60_000;
  if (minsLeft <= 0) return { send: null, mark: [] };
  const due = [...reminders].sort((x, y) => x - y).filter((m) => minsLeft <= m && !a.reminders_sent.includes(m));
  if (!due.length) return { send: null, mark: [] };
  const tightest = due[0];
  const bookedLeadMins = a.confirmed_at ? (new Date(a.slot_start).getTime() - new Date(a.confirmed_at).getTime()) / 60_000 : Infinity;
  return { send: bookedLeadMins > tightest ? tightest : null, mark: due };
}

export async function runScheduler(d: Deps): Promise<Record<string, number>> {
  const now = d.now();
  const s = await d.repo.settings();
  const out = { reconciled: 0, released: 0, reminders: 0, meetLinks: 0, feedback: 0, errors: 0 };
  const safely = async (fn: () => Promise<unknown>) => {
    try { await fn(); } catch (e) { out.errors++; d.log?.("scheduler task failed", (e as Error).message); }
  };

  // 0. Reconcile pending PhonePe orders before expiring holds (in case a webhook was missed).
  const canCheckPayments = typeof d.pay.getOrderStatus === "function" && (d.pay.isConfigured?.() ?? false);
  if (canCheckPayments) {
    const pending = await d.repo.pendingPayments(RECONCILE_MIN_AGE_MINS, RECONCILE_MAX_AGE_HOURS, RECONCILE_LIMIT);
    for (const p of pending) {
      await safely(async () => {
        const status = await d.pay.getOrderStatus!(p.link_id);
        if (status.state === "COMPLETED") {
          const completedTx = status.paymentDetails?.find((x) => x.state === "COMPLETED") ?? status.paymentDetails?.[0];
          const paymentId = completedTx?.transactionId ?? status.orderId ?? `order:${p.link_id}`;
          const amountPaise = status.amount ?? completedTx?.amount ?? 0;
          await handlePaymentCompleted(d, p.link_id, paymentId, amountPaise, status);
          out.reconciled++;
        } else if (status.state === "FAILED") {
          await handlePaymentFailed(d, p.link_id, p.appointment_id);
          out.reconciled++;
        } else if (status.state === "EXPIRED" || status.state === "CANCELLED") {
          // Nobody paid: close the link quietly. The hold-expired message below tells the patient.
          await d.repo.markPaymentLink(p.link_id, "expired");
          out.reconciled++;
        }
      });
    }
  }

  // 1. Release unpaid holds and tell the patient (only while they're still chatting, and only once).
  for (const id of await d.repo.expireHolds()) {
    out.released++;
    await safely(async () => { const a = await d.repo.appointment(id); if (a) await sendHoldExpired(d, a); });
  }

  // 2. Retry Google Meet links that failed at confirmation time.
  for (const a of await d.repo.missingMeet(now)) {
    await safely(async () => {
      const link = await ensureMeet(d, a);
      if (link) { out.meetLinks++; await sendMeetLinkReady(d, { ...a, meet_link: link }, link); }
    });
  }

  // 3. Appointment reminders.
  const horizon = Math.max(0, ...s.reminder_minutes);
  if (horizon > 0) {
    for (const a of await d.repo.dueReminders(now, horizon)) {
      await safely(async () => {
        const { send, mark } = pickReminder(a, s.reminder_minutes, now);
        if (!mark.length) return;
        await d.repo.markReminders(a.id, mark);   // mark first: never double-send
        if (send !== null) {
          await sendReminder(d, a, Math.max(1, Math.round((new Date(a.slot_start).getTime() - now.getTime()) / 60_000)));
          out.reminders++;
        }
      });
    }
  }

  // 4. Ask for genuine feedback after the consultation.
  for (const a of await d.repo.dueFeedback(now, s.feedback_delay_minutes)) {
    await safely(async () => {
      await d.repo.markFeedbackRequested(a.id);
      await sendFeedbackRequest(d, a);
      out.feedback++;
    });
  }
  return out;
}
