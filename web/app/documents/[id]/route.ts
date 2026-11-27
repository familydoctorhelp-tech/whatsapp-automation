// Open a patient document. Access is checked through RLS (can this signed-in user see the row?),
// then a 60-second signed URL is issued for the private storage file.
import { NextResponse, type NextRequest } from "next/server";
import { getMe } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await getMe();
  if (!me) return NextResponse.redirect(new URL("/login", request.nextUrl.origin));
  const { id } = await params;
  const sb = await createClient();
  const { data: doc } = await sb.from("documents").select("storage_path").eq("id", id).maybeSingle();
  if (!doc) return new NextResponse("Not found", { status: 404 });
  const { data, error } = await adminClient().storage.from("documents").createSignedUrl(doc.storage_path, 60);
  if (error || !data) return new NextResponse("Could not open file", { status: 500 });
  const res = NextResponse.redirect(data.signedUrl);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
