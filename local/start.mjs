#!/usr/bin/env node
// LOCAL ONLY: run the web app on this computer against a local database with demo data.
//   cd local && npm install && npm start        Ctrl+C stops everything
//   npm run reset                               wipe the local database and start fresh
// Needs: Node 20+, PostgreSQL 15+ and PostgREST (macOS: brew install postgresql@17 postgrest).
// Nothing here talks to WhatsApp, Razorpay, Google or a real Supabase project.
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { apiKeys, startGateway } from "./gateway.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const WEB = join(ROOT, "web");
const DATA = join(HERE, ".data");
const PGDATA = join(DATA, "pg");
const STORAGE = join(DATA, "storage");
const LOADED = join(DATA, "loaded");
const PORTS = { api: 54321, db: 54322, postgrest: 54323 };
const JWT_SECRET = "local-only-jwt-secret-never-use-in-production-0001";
const DB_URL = `postgres://postgres@127.0.0.1:${PORTS.db}/postgres`;

const say = (msg = "") => console.log(msg);
const fail = (msg) => { console.error(`\n❌ ${msg}\n`); process.exit(1); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- tools
function findBin(name, dirs) {
  for (const d of [...dirs, ...(process.env.PATH ?? "").split(":")]) {
    if (d && existsSync(join(d, name))) return join(d, name);
  }
  return null;
}
const PG_DIRS = [
  "/opt/homebrew/opt/postgresql@17/bin", "/opt/homebrew/opt/postgresql@16/bin", "/opt/homebrew/opt/postgresql@15/bin",
  "/usr/local/opt/postgresql@17/bin", "/usr/local/opt/postgresql@16/bin",
  "/Applications/Postgres.app/Contents/Versions/latest/bin", "/opt/homebrew/bin", "/usr/local/bin",
];
const initdb = findBin("initdb", PG_DIRS);
const pgCtl = initdb && join(dirname(initdb), "pg_ctl");
const postgrest = findBin("postgrest", ["/opt/homebrew/bin", "/usr/local/bin"]);
if (!initdb || !existsSync(pgCtl)) fail("PostgreSQL not found. Install it with:  brew install postgresql@17");
if (!postgrest) fail("PostgREST not found (the database API Supabase uses). Install it with:  brew install postgrest");

const portFree = (port, host = "127.0.0.1") => new Promise((resolve) => {
  const s = net.createServer().once("error", () => resolve(false)).once("listening", () => s.close(() => resolve(true)));
  s.listen(port, host);
});
const portOpen = (port) => new Promise((resolve) => {
  const s = net.connect(port, "127.0.0.1").once("connect", () => { s.end(); resolve(true); }).once("error", () => resolve(false));
});
async function waitForPort(port, seconds, what) {
  for (let i = 0; i < seconds * 4; i++) { if (await portOpen(port)) return; await wait(250); }
  fail(`${what} did not start on port ${port}. See the logs in local/.data/`);
}

// ---------------------------------------------------------------- Postgres
const pgRunning = () => spawnSync(pgCtl, ["status", "-D", PGDATA], { stdio: "ignore" }).status === 0;
function stopPostgres() {
  if (existsSync(join(PGDATA, "PG_VERSION")) && pgRunning()) spawnSync(pgCtl, ["stop", "-D", PGDATA, "-m", "fast"], { stdio: "ignore" });
}

if (process.argv.includes("--reset")) {
  stopPostgres();
  rmSync(DATA, { recursive: true, force: true });
  say("🧹 Local database wiped.");
}
mkdirSync(DATA, { recursive: true });

if (!existsSync(join(PGDATA, "PG_VERSION"))) {
  say("🗄️  Creating local database…");
  const r = spawnSync(initdb, ["-D", PGDATA, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C"], { encoding: "utf8" });
  if (r.status !== 0) fail(`initdb failed:\n${r.stderr}`);
}
if (!pgRunning()) {
  if (!(await portFree(PORTS.db))) fail(`Port ${PORTS.db} is already in use (another Postgres?). Stop it and try again.`);
  const r = spawnSync(pgCtl, [
    "start", "-D", PGDATA, "-l", join(DATA, "postgres.log"), "-w",
    "-o", `-p ${PORTS.db} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''`,
  ], { encoding: "utf8" });
  if (r.status !== 0) fail(`Postgres did not start. See local/.data/postgres.log\n${r.stderr}`);
}

// ---------------------------------------------------------------- schema + demo data (first run only)
function demoPdf(title, lines) {
  const esc = (s) => s.replace(/[()\\]/g, "\\$&");
  const text = [title, ...lines].map((l, i) => `BT /F1 ${i ? 12 : 18} Tf 60 ${770 - i * 26} Td (${esc(l)}) Tj ET`).join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

if (!existsSync(LOADED)) {
  say("📦 Loading schema, security rules and demo data…");
  const db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  const files = [
    join(ROOT, "supabase/tests/supabase-stubs.sql"),
    join(HERE, "supabase-local.sql"),
    ...readdirSync(join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort().map((f) => join(ROOT, "supabase/migrations", f)),
    join(ROOT, "supabase/seed.sql"),
    join(HERE, "demo-data.sql"),
  ];
  for (const f of files) {
    try {
      await db.query(readFileSync(f, "utf8"));
    } catch (e) {
      await db.end();
      fail(`Loading ${f.replace(ROOT + "/", "")} failed: ${e.message}\nFix it, then run:  npm run reset`);
    }
  }
  await db.end();
  const docs = join(STORAGE, "documents", "demo");
  mkdirSync(docs, { recursive: true });
  writeFileSync(join(docs, "geetha-blood-report.pdf"), demoPdf("Blood test report (DEMO)", ["Patient: Geetha R", "Haemoglobin: 12.1 g/dL", "Fasting sugar: 96 mg/dL", "This is sample data for local testing."]));
  writeFileSync(join(docs, "geetha-old-prescription.pdf"), demoPdf("Old prescription (DEMO)", ["Patient: Geetha R", "Uploaded on WhatsApp before the consultation.", "This is sample data for local testing."]));
  writeFileSync(LOADED, new Date().toISOString());
}

// ---------------------------------------------------------------- PostgREST + gateway
for (const p of [PORTS.api, PORTS.postgrest]) if (!(await portFree(p))) fail(`Port ${p} is already in use. Is another copy running?`);
const keys = apiKeys(JWT_SECRET);
const restLog = createWriteStream(join(DATA, "postgrest.log"), { flags: "a" });
const rest = spawn(postgrest, [], {
  env: {
    ...process.env,
    PGRST_DB_URI: `postgres://authenticator@127.0.0.1:${PORTS.db}/postgres`,
    PGRST_DB_SCHEMAS: "public",
    PGRST_DB_ANON_ROLE: "anon",
    PGRST_JWT_SECRET: JWT_SECRET,
    PGRST_SERVER_HOST: "127.0.0.1",
    PGRST_SERVER_PORT: String(PORTS.postgrest),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
rest.stdout.pipe(restLog);
rest.stderr.pipe(restLog);
await waitForPort(PORTS.postgrest, 20, "PostgREST");

let webPort = 3000;
while (!(await portFree(webPort, "0.0.0.0")) && webPort < 3010) webPort++;
const webUrl = `http://localhost:${webPort}`;

const pool = new pg.Pool({ connectionString: DB_URL, max: 5 });
const gateway = await startGateway({
  port: PORTS.api, postgrestUrl: `http://127.0.0.1:${PORTS.postgrest}`, pool, jwtSecret: JWT_SECRET,
  siteUrl: webUrl, storageDir: STORAGE, log: (m) => console.log(m),
});

// ---------------------------------------------------------------- web app (Next.js dev server)
if (!existsSync(join(WEB, "node_modules", "next"))) {
  say("📥 Installing web app packages (first run)…");
  if (spawnSync("npm", ["install"], { cwd: WEB, stdio: "inherit" }).status !== 0) fail("npm install failed in web/");
}
const web = spawn(process.execPath, [join(WEB, "node_modules/next/dist/bin/next"), "dev", "-p", String(webPort)], {
  cwd: WEB,
  stdio: "inherit",
  env: {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${PORTS.api}`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: keys.anon,
    SUPABASE_SERVICE_ROLE_KEY: keys.service,
    NEXT_PUBLIC_SITE_URL: webUrl,
    NEXT_PUBLIC_WHATSAPP_NUMBER: "919000000000",
  },
});

// ---------------------------------------------------------------- shutdown
let stopping = false;
async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  say("\n🛑 Stopping…");
  web.kill("SIGTERM");
  rest.kill("SIGTERM");
  gateway.close();
  await pool.end().catch(() => undefined);
  stopPostgres();
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
web.on("exit", (c) => { if (!stopping) { console.error(`Web app stopped (exit ${c}).`); shutdown(1); } });
rest.on("exit", (c) => { if (!stopping) { console.error(`PostgREST stopped (exit ${c}). See local/.data/postgrest.log`); shutdown(1); } });

await waitForPort(webPort, 90, "The web app");
say(`
  ✅ Running locally with demo data. Nothing is sent to WhatsApp, Razorpay or Google.

  Website        ${webUrl}
  Sign in        ${webUrl}/login        password for every login: localdemo123
                   admin@local.test     Admin (Dr. Trimurthy Kulkarni)
                   desk@local.test      Front desk
                   ananya@local.test    Doctor: Dr. Ananya Rao
                   kiran@local.test     Doctor: Dr. Kiran Hegde
  Prescription   ${webUrl}/rx/demo-rx-token-000000000000000001

  Invite / password-reset emails and WhatsApp messages are printed here instead of being sent.
  Stop: Ctrl+C      Start again with fresh demo data: npm run reset
`);
