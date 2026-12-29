// Play a patient voice note attached to a support / follow-up request.
// Access is restricted to active admin/staff users, then a 60-second signed URL is issued.
import { NextResponse, type NextRequest } from "next/server";
import { getMe } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await getMe();
  if (!me) return NextResponse.redirect(new URL("/login", request.nextUrl.origin));
  if (me.role !== "admin" && me.role !== "staff") return new NextResponse("Forbidden", { status: 403 });
  const { id } = await params;
  const sb = await createClient();
  const { data: reqRow } = await sb.from("requests").select("media_path").eq("id", id).maybeSingle();
  if (!reqRow?.media_path) return new NextResponse("Not found", { status: 404 });
  const { data, error } = await adminClient().storage.from("documents").createSignedUrl(reqRow.media_path, 60);
  if (error || !data) return new NextResponse("Could not open audio", { status: 500 });
  const res = NextResponse.redirect(data.signedUrl);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
