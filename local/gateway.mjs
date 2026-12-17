// LOCAL ONLY: a small stand-in for the Supabase API on this computer.
//   /rest/v1/*      → real PostgREST (the same database API Supabase runs)
//   /auth/v1/*      → minimal login service (password sign-in, sessions, invite / reset links printed to the terminal)
//   /storage/v1/*   → private file storage in local/.data/storage
//   /functions/v1/notify → logs the WhatsApp message it would send (nothing leaves this computer)
// It implements only what the web app uses. It is not secure and must never be deployed.
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import http from "node:http";
import { dirname, join, normalize } from "node:path";

const b64url = (buf) => Buffer.from(buf).toString("base64url");

export function signJwt(payload, secret) {
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

export function verifyJwt(token, secret) {
  const parts = (token || "").split(".");
  if (parts.length !== 3) return null;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${parts[0]}.${parts[1]}`).digest("base64url"));
  const given = Buffer.from(parts[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    if (claims.exp && claims.exp < Date.now() / 1000) return null;
    return claims;
  } catch {
    return null;
  }
}

export function apiKeys(secret) {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + 10 * 365 * 24 * 3600;
  return {
    anon: signJwt({ iss: "supabase-local", role: "anon", iat, exp }, secret),
    service: signJwt({ iss: "supabase-local", role: "service_role", iat, exp }, secret),
  };
}

const MIME_BY_EXT = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };

export function startGateway({ port, postgrestUrl, pool, jwtSecret, siteUrl, storageDir, log }) {
  const SESSION_SECONDS = 3600;

  // ---------------------------------------------------------------- helpers
  const send = (res, status, body, headers = {}) => {
    const h = { "Content-Type": "application/json", "x-supabase-api-version": "2024-01-01", ...headers };
    res.writeHead(status, h);
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  const authError = (res, status, code, msg) => send(res, status, { code, error_code: code, msg });
  const readBody = (req) => new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
  const readJson = async (req) => {
    const buf = await readBody(req);
    try { return buf.length ? JSON.parse(buf.toString()) : {}; } catch { return {}; }
  };
  const bearer = (req) => {
    const h = req.headers.authorization || "";
    return h.startsWith("Bearer ") ? h.slice(7) : "";
  };
  const claimsOf = (req) => verifyJwt(bearer(req), jwtSecret);
  const isService = (req) => claimsOf(req)?.role === "service_role";

  async function userRow(where, value) {
    const { rows } = await pool.query(
      `select u.id, u.email, a.user_metadata, a.created_at, a.last_sign_in_at, a.password_hash is not null as has_password
         from auth.users u left join auth.local_accounts a on a.user_id = u.id
        where ${where === "id" ? "u.id = $1" : "lower(u.email) = lower($1)"}`,
      [value],
    );
    return rows[0] ?? null;
  }

  function toUser(r) {
    const created = (r.created_at ?? new Date()).toISOString();
    return {
      id: r.id, aud: "authenticated", role: "authenticated", email: r.email, phone: "",
      email_confirmed_at: created, confirmed_at: created, created_at: created, updated_at: created,
      last_sign_in_at: r.last_sign_in_at ? r.last_sign_in_at.toISOString() : null,
      app_metadata: { provider: "email", providers: ["email"] }, user_metadata: r.user_metadata ?? {},
      identities: [], is_anonymous: false,
    };
  }

  async function newSession(r) {
    const now = Math.floor(Date.now() / 1000);
    const user = toUser(r);
    const access_token = signJwt({
      sub: r.id, aud: "authenticated", role: "authenticated", email: r.email, phone: "",
      iat: now, exp: now + SESSION_SECONDS, session_id: randomUUID(), aal: "aal1",
      amr: [{ method: "password", timestamp: now }], app_metadata: user.app_metadata, user_metadata: user.user_metadata, is_anonymous: false,
    }, jwtSecret);
    const refresh_token = randomBytes(24).toString("base64url");
    await pool.query("insert into auth.local_tokens (token, user_id, kind) values ($1, $2, 'refresh')", [refresh_token, r.id]);
    await pool.query("update auth.local_accounts set last_sign_in_at = now() where user_id = $1", [r.id]);
    return { access_token, token_type: "bearer", expires_in: SESSION_SECONDS, expires_at: now + SESSION_SECONDS, refresh_token, user };
  }

  async function emailLink(userId, email, kind) {
    const token = randomBytes(24).toString("base64url");
    await pool.query("insert into auth.local_tokens (token, user_id, kind) values ($1, $2, $3)", [token, userId, kind]);
    const link = `${siteUrl}/auth/confirm?token_hash=${token}&type=${kind}&next=/account/password`;
    log(`\n  📧 ${kind === "invite" ? "Invite" : "Password reset"} email for ${email} (not sent, open this link instead):\n     ${link}\n`);
  }

  async function createUser(email, password, metadata) {
    const id = randomUUID();
    await pool.query("insert into auth.users (id, email) values ($1, lower($2))", [id, email]);
    await pool.query(
      "insert into auth.local_accounts (user_id, password_hash, user_metadata) values ($1, case when $2::text is null then null else extensions.crypt($2, extensions.gen_salt('bf')) end, $3)",
      [id, password ?? null, metadata ?? {}],
    );
    return userRow("id", id);
  }

  // ---------------------------------------------------------------- /auth/v1
  async function auth(req, res, path, url) {
    if (path === "/token" && req.method === "POST") {
      const body = await readJson(req);
      const grant = url.searchParams.get("grant_type");
      if (grant === "password") {
        const { rows } = await pool.query(
          `select u.id from auth.users u join auth.local_accounts a on a.user_id = u.id
            where lower(u.email) = lower($1) and a.password_hash is not null and a.password_hash = extensions.crypt($2, a.password_hash)`,
          [body.email ?? "", body.password ?? ""],
        );
        if (!rows[0]) return authError(res, 400, "invalid_credentials", "Invalid login credentials");
        return send(res, 200, await newSession(await userRow("id", rows[0].id)));
      }
      if (grant === "refresh_token") {
        const { rows } = await pool.query("select user_id from auth.local_tokens where token = $1 and kind = 'refresh'", [body.refresh_token ?? ""]);
        if (!rows[0]) return authError(res, 400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
        return send(res, 200, await newSession(await userRow("id", rows[0].user_id)));
      }
      return authError(res, 400, "unsupported_grant_type", `grant_type ${grant} is not supported locally`);
    }

    if (path === "/user") {
      const claims = claimsOf(req);
      if (!claims?.sub) return authError(res, 403, "bad_jwt", "invalid JWT: unable to parse or verify signature");
      const r = await userRow("id", claims.sub);
      if (!r) return authError(res, 403, "user_not_found", "User from sub claim in JWT does not exist");
      if (req.method === "GET") return send(res, 200, toUser(r));
      if (req.method === "PUT") {
        const body = await readJson(req);
        if (body.password) {
          await pool.query("update auth.local_accounts set password_hash = extensions.crypt($2, extensions.gen_salt('bf')) where user_id = $1", [r.id, body.password]);
          log(`  🔑 Password changed for ${r.email}`);
        }
        return send(res, 200, toUser(await userRow("id", r.id)));
      }
    }

    if (path === "/logout" && req.method === "POST") {
      const claims = claimsOf(req);
      if (claims?.sub) await pool.query("delete from auth.local_tokens where user_id = $1 and kind = 'refresh'", [claims.sub]);
      res.writeHead(204); return res.end();
    }

    if (path === "/recover" && req.method === "POST") {
      const body = await readJson(req);
      const r = body.email ? await userRow("email", body.email) : null;
      if (r) await emailLink(r.id, r.email, "recovery");
      return send(res, 200, {});
    }

    if (path === "/verify" && req.method === "POST") {
      const body = await readJson(req);
      const kind = body.type === "invite" ? "invite" : body.type === "recovery" ? "recovery" : null;
      const { rows } = kind
        ? await pool.query("delete from auth.local_tokens where token = $1 and kind = $2 and created_at > now() - interval '24 hours' returning user_id", [body.token_hash ?? "", kind])
        : { rows: [] };
      if (!rows[0]) return authError(res, 403, "otp_expired", "Email link is invalid or has expired");
      return send(res, 200, await newSession(await userRow("id", rows[0].user_id)));
    }

    if (path === "/invite" && req.method === "POST") {
      if (!isService(req)) return authError(res, 401, "no_authorization", "This endpoint requires a service_role key");
      const body = await readJson(req);
      if (await userRow("email", body.email ?? "")) return authError(res, 422, "email_exists", "A user with this email address has already been registered");
      const r = await createUser(body.email, null, body.data);
      await emailLink(r.id, r.email, "invite");
      return send(res, 200, toUser(r));
    }

    if (path === "/admin/users") {
      if (!isService(req)) return authError(res, 401, "no_authorization", "This endpoint requires a service_role key");
      if (req.method === "GET") {
        const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
        const per = Math.min(1000, Math.max(1, Number(url.searchParams.get("per_page") ?? 50)));
        const { rows } = await pool.query("select id from auth.users order by email limit $1 offset $2", [per, (page - 1) * per]);
        const users = [];
        for (const { id } of rows) users.push(toUser(await userRow("id", id)));
        const { rows: [{ n }] } = await pool.query("select count(*)::int as n from auth.users");
        return send(res, 200, { users, aud: "authenticated" }, { "x-total-count": String(n) });
      }
      if (req.method === "POST") {
        const body = await readJson(req);
        if (await userRow("email", body.email ?? "")) return authError(res, 422, "email_exists", "A user with this email address has already been registered");
        return send(res, 200, toUser(await createUser(body.email, body.password, body.user_metadata)));
      }
    }

    return authError(res, 404, "not_found", `Local auth stand-in does not implement ${req.method} ${path}`);
  }

  // ---------------------------------------------------------------- /storage/v1
  const filePath = (bucket, objectPath) => {
    const p = normalize(join(storageDir, bucket, decodeURIComponent(objectPath)));
    if (!p.startsWith(join(storageDir, bucket) + "/")) throw new Error("bad path");
    return p;
  };

  async function storage(req, res, path, url) {
    let m;
    if ((m = path.match(/^\/object\/sign\/([^/]+)\/(.+)$/))) {
      const [, bucket, objectPath] = m;
      if (req.method === "POST") {
        if (!isService(req)) return send(res, 403, { statusCode: "403", error: "Unauthorized", message: "service key required locally" });
        const { expiresIn = 60 } = await readJson(req);
        if (!existsSync(filePath(bucket, objectPath))) return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
        const token = signJwt({ url: `${bucket}/${decodeURIComponent(objectPath)}`, exp: Math.floor(Date.now() / 1000) + Number(expiresIn) }, jwtSecret);
        return send(res, 200, { signedURL: `/object/sign/${bucket}/${objectPath}?token=${token}` });
      }
      if (req.method === "GET") {
        const claims = verifyJwt(url.searchParams.get("token"), jwtSecret);
        if (!claims || claims.url !== `${bucket}/${decodeURIComponent(objectPath)}`) return send(res, 400, { statusCode: "400", error: "InvalidJWT", message: "Signed link is invalid or has expired" });
        const p = filePath(bucket, objectPath);
        if (!existsSync(p)) return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
        const meta = existsSync(`${p}.meta.json`) ? JSON.parse(readFileSync(`${p}.meta.json`, "utf8")) : {};
        res.writeHead(200, { "Content-Type": meta.contentType ?? MIME_BY_EXT[p.split(".").pop()] ?? "application/octet-stream", "Cache-Control": "no-store" });
        return res.end(readFileSync(p));
      }
    }
    if ((m = path.match(/^\/object\/([^/]+)\/(.+)$/)) && req.method === "POST") {
      if (!isService(req)) return send(res, 403, { statusCode: "403", error: "Unauthorized", message: "service key required locally" });
      const [, bucket, objectPath] = m;
      const p = filePath(bucket, objectPath);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, await readBody(req));
      writeFileSync(`${p}.meta.json`, JSON.stringify({ contentType: req.headers["content-type"] }));
      return send(res, 200, { Key: `${bucket}/${decodeURIComponent(objectPath)}`, Id: randomUUID() });
    }
    if ((m = path.match(/^\/object\/([^/]+)$/)) && req.method === "DELETE") {
      if (!isService(req)) return send(res, 403, { statusCode: "403", error: "Unauthorized", message: "service key required locally" });
      const { prefixes = [] } = await readJson(req);
      for (const name of prefixes) { const p = filePath(m[1], name); rmSync(p, { force: true }); rmSync(`${p}.meta.json`, { force: true }); }
      return send(res, 200, prefixes.map((name) => ({ name })));
    }
    return send(res, 404, { statusCode: "404", error: "not_found", message: `Local storage stand-in does not implement ${req.method} ${path}` });
  }

  // ---------------------------------------------------------------- /functions/v1/notify
  async function functions(req, res, path) {
    if (path !== "/notify" || req.method !== "POST") return send(res, 404, { error: "Only the notify function exists locally" });
    const claims = claimsOf(req);
    if (!claims?.sub) return send(res, 401, { error: "Not signed in" });
    const body = await readJson(req);
    const { rows } = await pool.query("select role, full_name from public.staff where user_id = $1 and active", [claims.sub]);
    if (!rows[0]) return send(res, 403, { error: "Not a staff member" });
    const { kind, ...rest } = body;
    log(`  💬 WhatsApp (not sent locally): ${kind} ${JSON.stringify(rest)}  ← ${rows[0].full_name}`);
    return send(res, 200, { ok: true, local: true });
  }

  // ---------------------------------------------------------------- /rest/v1 → PostgREST
  function rest(req, res, path, url) {
    const target = new URL(path + url.search, postgrestUrl);
    const headers = { ...req.headers };
    delete headers.host;
    if (!headers.authorization && headers.apikey) headers.authorization = `Bearer ${headers.apikey}`;
    const upstream = http.request(target, { method: req.method, headers }, (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    });
    upstream.on("error", (e) => send(res, 502, { message: `PostgREST unreachable: ${e.message}` }));
    req.pipe(upstream);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
    const route = url.pathname.match(/^\/(rest|auth|storage|functions)\/v1(\/.*)?$/);
    try {
      if (!route) return send(res, 404, { message: "Local Supabase stand-in: unknown path" });
      const [, service, rest_ = "/"] = route;
      if (service === "rest") return rest(req, res, rest_, url);
      if (service === "auth") return await auth(req, res, rest_, url);
      if (service === "storage") return await storage(req, res, rest_, url);
      return await functions(req, res, rest_);
    } catch (e) {
      log(`  ⚠️  gateway error on ${req.method} ${url.pathname}: ${e.message}`);
      if (!res.headersSent) send(res, 500, { message: e.message, msg: e.message });
      else res.end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
