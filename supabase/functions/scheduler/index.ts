// Called every 5 minutes by pg_cron (see supabase/setup/cron.sql) with header x-cron-secret.
import { buildDeps, env, json } from "../_shared/deps.ts";
import { runScheduler } from "../_shared/scheduler.ts";
import { safeEqual } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  if (!safeEqual(req.headers.get("x-cron-secret") ?? "", env("CRON_SECRET"))) return new Response("forbidden", { status: 403 });
  const result = await runScheduler(buildDeps());
  console.log(JSON.stringify({ msg: "scheduler", ...result }));
  return json(result);
});
