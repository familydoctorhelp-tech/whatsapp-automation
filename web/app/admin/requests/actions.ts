"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { notify } from "@/lib/notify";
import { createClient } from "@/lib/supabase/server";
import { back, str } from "@/lib/util";

const PAGE = "/admin/requests";

export async function replyToRequest(fd: FormData) {
  const me = await requireRole("admin", "staff");
  const id = str(fd, "request_id");
  const body = str(fd, "body").slice(0, 1000);
  const to = `${PAGE}?status=${str(fd, "tab") || "open"}`;
  if (body.length < 2) back(to, { err: "Type a reply first." });
  const sb = await createClient();
  const err = await notify({ kind: "request_reply", request_id: id, body });
  if (err) back(to, { err: `Reply not sent: ${err}` });
  await sb.from("request_replies").insert({ request_id: id, author: me.userId, body });
  await sb.from("requests").update({ status: "in_progress", assigned_to: me.userId }).eq("id", id).eq("status", "open");
  revalidatePath(PAGE);
  back(to, { ok: "Reply sent on WhatsApp." });
}

export async function setRequestStatus(fd: FormData) {
  const me = await requireRole("admin", "staff");
  const id = str(fd, "request_id");
  const status = str(fd, "status");
  const to = `${PAGE}?status=${str(fd, "tab") || "open"}`;
  if (!["open", "in_progress", "resolved"].includes(status)) back(to, { err: "Unknown status." });
  const sb = await createClient();
  const { error } = await sb.from("requests").update({
    status,
    resolved_at: status === "resolved" ? new Date().toISOString() : null,
    resolution_note: str(fd, "note") || null,
    assigned_to: me.userId,
  }).eq("id", id);
  if (error) back(to, { err: error.message });
  revalidatePath(PAGE);
  back(to, { ok: status === "resolved" ? "Marked resolved." : "Updated." });
}
