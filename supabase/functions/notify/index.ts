// Called by the web dashboards (server-side) after a staff action, so the WhatsApp/Google credentials
// never leave Supabase. Authorization: Bearer <signed-in user's access token>.
import { buildDeps, json } from "../_shared/deps.ts";
import {
  ensureMeet, sendCancelled, sendMeetLinkReady, sendPrescriptionReady, sendRequestReply, sendRescheduled,
} from "../_shared/notifier.ts";
import { isUuid } from "../_shared/util.ts";

type Body =
  | { kind: "prescription_ready"; prescription_id: string }
  | { kind: "request_reply"; request_id: string; body: string }
  | { kind: "appointment_cancelled"; appointment_id: string; reason?: string }
  | { kind: "appointment_rescheduled"; appointment_id: string }
  | { kind: "meet_retry"; appointment_id: string };

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const jwt = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const deps = buildDeps();
  const userId = jwt ? await deps.repo.userIdFromJwt(jwt) : null;
  const staff = userId ? await deps.repo.staff(userId) : null;
  if (!staff?.active) return json({ error: "unauthorised" }, 401);
  const isOffice = staff.role === "admin" || staff.role === "staff";

  let body: Body;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }

  try {
    switch (body.kind) {
      case "prescription_ready": {
        if (!isUuid(body.prescription_id)) return json({ error: "bad id" }, 400);
        if (!isOffice && (await deps.repo.prescriptionDoctor(body.prescription_id)) !== staff.doctor_id) return json({ error: "forbidden" }, 403);
        return json({ sent: await sendPrescriptionReady(deps, body.prescription_id) });
      }
      case "request_reply": {
        if (!isOffice) return json({ error: "forbidden" }, 403);
        if (!isUuid(body.request_id) || !body.body?.trim()) return json({ error: "bad request" }, 400);
        return json({ sent: await sendRequestReply(deps, body.request_id, body.body.trim().slice(0, 1000)) });
      }
      case "appointment_cancelled": {
        if (!isOffice) return json({ error: "forbidden" }, 403);
        const a = isUuid(body.appointment_id) ? await deps.repo.appointment(body.appointment_id) : null;
        if (!a || a.status !== "cancelled") return json({ error: "not cancelled" }, 409);
        if (a.calendar_event_id && deps.meet) await deps.meet.cancelMeeting(a.calendar_event_id).catch(() => undefined);
        await sendCancelled(deps, a, body.reason?.trim() || null);
        return json({ sent: true });
      }
      case "appointment_rescheduled": {
        if (!isOffice) return json({ error: "forbidden" }, 403);
        let a = isUuid(body.appointment_id) ? await deps.repo.appointment(body.appointment_id) : null;
        if (!a || a.status !== "confirmed") return json({ error: "not confirmed" }, 409);
        if (a.calendar_event_id && deps.meet) await deps.meet.moveMeeting(a.calendar_event_id, new Date(a.slot_start), new Date(a.slot_end));
        else { const link = await ensureMeet(deps, a).catch(() => null); a = { ...a, meet_link: link }; }
        await sendRescheduled(deps, a);
        return json({ sent: true });
      }
      case "meet_retry": {
        if (!isOffice) return json({ error: "forbidden" }, 403);
        const a = isUuid(body.appointment_id) ? await deps.repo.appointment(body.appointment_id) : null;
        if (!a || a.status !== "confirmed") return json({ error: "not confirmed" }, 409);
        const link = await ensureMeet(deps, a);
        if (link && !a.meet_link) await sendMeetLinkReady(deps, a, link);
        return json({ meet_link: link });
      }
      default:
        return json({ error: "unknown kind" }, 400);
    }
  } catch (e) {
    console.error(JSON.stringify({ msg: "notify failed", kind: (body as { kind?: string }).kind, error: String((e as Error)?.stack ?? e) }));
    return json({ error: (e as Error).message }, 502);
  }
});
