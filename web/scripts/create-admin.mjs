#!/usr/bin/env node
// One-time: create the first admin login.
//   NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run create-admin -- admin@clinic.in "Dr. Trimurthy Kulkarni"
// Prints a temporary password; sign in and change it under "Change password".
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";

const [email, ...nameParts] = process.argv.slice(2);
const fullName = nameParts.join(" ").trim();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!email || !fullName || !url || !key) {
  console.error('Usage: NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run create-admin -- <email> "<full name>"');
  process.exit(1);
}

const sb = createClient(url, key, { auth: { persistSession: false } });
const password = randomBytes(12).toString("base64url");
const { data, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
if (error) { console.error("Could not create user:", error.message); process.exit(1); }
const { error: staffErr } = await sb.from("staff").insert({ user_id: data.user.id, role: "admin", full_name: fullName, email: email.toLowerCase() });
if (staffErr) { console.error("User created but staff row failed:", staffErr.message); process.exit(1); }
console.log(`Admin created: ${email}\nTemporary password: ${password}\nSign in at /login and change it immediately.`);
