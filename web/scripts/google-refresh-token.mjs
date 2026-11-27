#!/usr/bin/env node
// One-time: get a Google OAuth refresh token for the clinic's Google account (used to create Meet links).
//   GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npm run google-token
// In Google Cloud Console: create an OAuth client of type "Desktop app" (or "Web" with redirect
// http://localhost:5173/callback), enable the Google Calendar API, then run this and sign in as the
// clinic account. Put the printed refresh token in the GOOGLE_REFRESH_TOKEN Edge Function secret.
import { createServer } from "node:http";

const id = process.env.GOOGLE_CLIENT_ID;
const secret = process.env.GOOGLE_CLIENT_SECRET;
if (!id || !secret) { console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET"); process.exit(1); }
const redirect = "http://localhost:5173/callback";
const scope = "https://www.googleapis.com/auth/calendar.events";
const auth = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
  client_id: id, redirect_uri: redirect, response_type: "code", scope, access_type: "offline", prompt: "consent",
})}`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", redirect);
  if (url.pathname !== "/callback") { res.end(); return; }
  const code = url.searchParams.get("code");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code: code ?? "", client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  const j = await r.json();
  res.end(j.refresh_token ? "Done — you can close this tab." : "Failed — see terminal.");
  if (j.refresh_token) console.log(`\nGOOGLE_REFRESH_TOKEN=${j.refresh_token}\n`);
  else console.error(j);
  server.close();
});
server.listen(5173, () => console.log(`Open this URL and sign in with the clinic's Google account:\n\n${auth}\n`));
