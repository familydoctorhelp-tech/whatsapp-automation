# Dr. Trimurthy Family Doctor: Phase 1 platform

WhatsApp-first telehealth platform (scope: **SC-SOW-2026-001 v1.2**).
Patients book, pay, join Google Meet consultations, receive prescriptions and send them to GVK Herbals Pharmacy, all inside WhatsApp, in Kannada first with English as the alternative. Doctors and clinic staff use the web dashboards.

```
production/
├── supabase/                  Backend (Supabase: Postgres + Edge Functions)
│   ├── migrations/            Schema, Row Level Security, booking engine (SQL)
│   ├── seed.sql               Starter specialisations
│   ├── functions/
│   │   ├── wa-webhook/        WhatsApp Cloud API webhook → conversation engine
│   │   ├── phonepe-webhook/   Payment confirmation → Google Meet link → WhatsApp
│   │   ├── scheduler/         Every 5 min: release unpaid holds, reminders, Meet retries, feedback
│   │   ├── notify/            Called by the dashboards to send WhatsApp messages
│   │   └── _shared/           Bot engine, i18n (ಕನ್ನಡ / English), WhatsApp, PhonePe, Google, data access
│   ├── setup/cron.sql         One-time pg_cron schedule for the scheduler
│   └── tests/                 Unit tests (bot, integrations) + database tests (real Postgres), own package.json
├── web/                       Next.js 16 app: Doctor Panel, Admin Panel, prescription page, public site
└── docs/whatsapp-templates.md Message templates to create in WhatsApp Manager
```

## How it works

```
Patient ─WhatsApp─► Meta Cloud API ─webhook─► wa-webhook ─► bot engine ─► Postgres (hold slot)
                                                                     └─► PhonePe checkout link
PhonePe ─checkout.order.completed─► phonepe-webhook ─► confirm (DB transaction) ─► Google Calendar + Meet ─► WhatsApp confirmation
pg_cron (5 min) ─► scheduler ─► expire holds · reminders · Meet retries · feedback requests
Doctor / staff ─► Next.js dashboards (Supabase Auth + Row Level Security) ─► notify ─► WhatsApp
Patient ─► /rx/<token> prescription page ─► "Send to GVK Herbals Pharmacy" ─► wa.me pre-filled chat
```

Guarantees enforced by the database itself:
- **No double booking.** An exclusion constraint makes it impossible for one doctor to have two live bookings that overlap. This holds even under simultaneous requests or after a change in slot length.
- **Doctors never see phone numbers.** The `contacts` table is readable by front-desk and admin users only.
- **Doctors only see their own patients**, meaning patients with a paid appointment with them.
- **Family profiles.** A WhatsApp number is the *booking contact*. Every person (`patients`) has their own ID, history, prescriptions and documents.

## Setup

> Meta Business verification, WhatsApp number registration and display-name approval are handled separately and are **not** covered here. You only need the resulting credentials (step 3).

### 1. Supabase
1. Create a project in the **Mumbai (ap-south-1)** region.
2. Apply the schema. Use the CLI (`npx supabase link --project-ref <ref>` then `npx supabase db push`), or run the files in `supabase/migrations/` in order in the SQL editor. Then run `supabase/seed.sql`.
3. Go to **Authentication → Sign In / Providers** and turn **off** "Allow new users to sign up". All logins are created by invitation.
4. Go to **Authentication → URL Configuration** and set the Site URL to your web domain, e.g. `https://drtrimurthy.in`.
5. Go to **Authentication → Email Templates** and point the links at the app so they work on any device:
   - **Invite user**: `<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/account/password">Accept invite</a>`
   - **Reset password**: `<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/password">Reset password</a>`
6. Recommended: under **Authentication → SMTP**, use a custom SMTP sender so invite emails don't land in spam.

### 2. Edge Function secrets
Set these secrets in the Dashboard (Edge Functions → Secrets) or with `npx supabase secrets set NAME=value ...`:

| Secret | Value |
|---|---|
| `PUBLIC_SITE_URL` | Web domain, e.g. `https://drtrimurthy.in` |
| `CRON_SECRET` | Long random string (also used in `setup/cron.sql`) |
| `WHATSAPP_TOKEN` | Permanent **System User** token (`whatsapp_business_messaging`, `whatsapp_business_management`) |
| `WHATSAPP_PHONE_NUMBER_ID` | Phone number ID of the clinic number |
| `WHATSAPP_APP_SECRET` | Meta App → Settings → Basic → App secret (verifies webhook signatures) |
| `WHATSAPP_VERIFY_TOKEN` | Any random string; enter the same value in Meta's webhook settings |
| `WHATSAPP_GRAPH_VERSION` | Optional, default `v23.0`. Keep it on a supported Graph API version |
| `PHONEPE_ENV` | `sandbox` (default) or `production` |
| `PHONEPE_CLIENT_ID`, `PHONEPE_CLIENT_SECRET`, `PHONEPE_CLIENT_VERSION` | PhonePe Business Dashboard → Developer Settings → API Keys |
| `PHONEPE_WEBHOOK_USERNAME`, `PHONEPE_WEBHOOK_PASSWORD` | Credentials you configure when creating the PhonePe webhook (step 4) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` | See step 5 |
| `GOOGLE_CALENDAR_ID` | Optional, default `primary` |
| `SERVICE_ROLE_KEY` | Only needed if your project doesn't provide `SUPABASE_SERVICE_ROLE_KEY` to functions. Set it to the project's secret / service_role key |

Deploy:
```
npx supabase functions deploy wa-webhook phonepe-webhook scheduler notify
```
Then edit `supabase/setup/cron.sql`, replacing the two placeholders, and run it once in the SQL editor.

### 3. WhatsApp (after your Meta registration is done)
- Meta App → WhatsApp → Configuration → Webhook:
  - callback URL `https://<ref>.supabase.co/functions/v1/wa-webhook`
  - verify token = `WHATSAPP_VERIFY_TOKEN`
  - subscribe to **messages**
- Create the 5 message templates in `docs/whatsapp-templates.md`, in Kannada and English.
- Before approval you can test end-to-end with Meta's **test number**, which can message up to 5 verified recipient numbers. Use its phone number ID and a temporary token.

### 4. PhonePe
Add a webhook in PhonePe Business Dashboard → **Developer Settings → Webhook**:
- URL: `https://<ref>.supabase.co/functions/v1/phonepe-webhook`
- Authentication Type: **SHA (Username & Password)** using `PHONEPE_WEBHOOK_USERNAME` and `PHONEPE_WEBHOOK_PASSWORD`
- Events: `checkout.order.completed`, `checkout.order.failed`

Refunds are made in the PhonePe dashboard. Then click **Mark refunded** on the appointment in the Admin Panel.

### 5. Google Meet
1. Google Cloud Console: create a project, enable the **Google Calendar API**, configure the OAuth consent screen, and create an OAuth client.
2. Run `cd web && GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npm run google-token` and sign in as the **clinic's** Google account. Save the printed refresh token as `GOOGLE_REFRESH_TOKEN`.
3. ⚠️ If the OAuth app stays in **Testing** mode, Google expires the refresh token after 7 days. Use a Google Workspace *internal* app, or publish the app.
4. Test that a patient **without a Google account** can join a Meet link from a phone. Guest access depends on the Google account type and its Meet settings. Add each doctor's Google email on their profile so they can join without waiting to be admitted.

### 6. Web app (Vercel or any Node host)
- Root directory: `production/web`. Node 20.9 or newer.
- Environment variables are listed in `web/.env.example`.
- Create the first admin:
  ```
  NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run create-admin -- you@clinic.in "Dr. Trimurthy Kulkarni"
  ```
- Sign in at `/login`. Add specialisations and doctors (with working hours), invite doctor logins, and set the pharmacy number under **Settings**.
- Replace the `[bracketed]` placeholders in `web/lib/policies.ts` with the clinic's approved privacy, terms, refund and contact text. These pages are required for Meta and PhonePe.

## Run everything locally (demo data)

Runs the web app with doctors, patients, appointments, prescriptions and requests already filled in, without a Supabase account or Docker. Nothing is sent to WhatsApp, PhonePe or Google: invite and password-reset links, and the WhatsApp messages the dashboards would send, are printed in the terminal instead.

```
brew install postgresql@17 postgrest      # once (macOS)
cd local && npm install && npm start      # Ctrl+C stops everything
npm run reset                             # wipe the local database and start again with fresh demo data
```
Open http://localhost:3000/login. Every demo login uses the password `localdemo123`:

| Login | Role |
|---|---|
| `admin@local.test` | Admin |
| `desk@local.test` | Front desk |
| `ananya@local.test` | Doctor (Dr. Ananya Rao) |
| `kiran@local.test` | Doctor (Dr. Kiran Hegde) |

Sample prescription: http://localhost:3000/rx/demo-rx-token-000000000000000001

How it works: a private Postgres in `local/.data/` gets the real migrations, Row Level Security and seed data, then `local/demo-data.sql`. **PostgREST** (the same database API Supabase runs) serves it, and `local/gateway.mjs` stands in for Supabase Auth, Storage and the `notify` function. The WhatsApp bot itself can't run locally, because it needs Meta's webhook. Test it with the Meta test number (see Setup).

## Development & tests

```
# backend (test tooling lives in supabase/tests so no package.json sits above the Deno functions)
cd supabase/tests && npm install
npm test                                                     # bot engine + integrations (no network)
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run test:db
                                                             # creates and drops its own temporary database
cd ../functions && npx deno check */index.ts                 # type-check the Edge Functions

# web
cd web && npm install && cp .env.example .env.local          # fill in values
npm run dev
npm run typecheck && npm run build
```

## Go-live checklist
- [ ] PhonePe live credentials and live webhook; a ₹1 test payment works
- [ ] All 5 templates approved in both languages
- [ ] Book → pay → Meet link → prescription → pharmacy handoff, on a real phone, in Kannada and in English
- [ ] Patient without a Google account can join Meet
- [ ] Reminders and feedback arrive (`select * from cron.job_run_details order by start_time desc limit 5;`)
- [ ] Policy pages finalised by the clinic
- [ ] Supabase **Pro** plan (daily backups, project not paused) and one backup restore tested
- [ ] Away message on the existing number 9741955333 points new bookings to the new number (set up in the WhatsApp Business app)

## Not in Phase 1 (SOW §9)
- Custom video calling
- Pharmacy quotes, payments, inventory or delivery tracking (handled manually by the pharmacy)
- Multiple payment gateways
- Automated follow-up entitlement rules
- EMR, native apps, multi-clinic support
- Importing chats from the old number
