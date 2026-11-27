// Database tests: run the real migrations on a throwaway Postgres database.
//   TEST_DATABASE_URL=postgres://user@localhost:5432/postgres npm run test:db
// The test creates and drops its own database; it never touches existing ones.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const root = fileURLToPath(new URL("../..", import.meta.url));
const dbName = `fd_test_${Date.now()}`;
let db: pg.Client;
let url: string;

const U = {
  admin: "00000000-0000-4000-8000-000000000001",
  docA: "00000000-0000-4000-8000-0000000000a1",
  docB: "00000000-0000-4000-8000-0000000000b1",
  desk: "00000000-0000-4000-8000-000000000002",
};
let doctorA: string, doctorB: string, contact1: string, contact2: string, patient1: string, patient2: string, spec: string;
let tomorrow: string;

const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as T[];
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await q<T>(sql, params))[0];
const at = (day: string, time: string) => `${day} ${time}+05:30`;

/** Run `fn` as a signed-in dashboard user (RLS applies), then roll back. */
async function asUser<T>(userId: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })]);
    return await fn(c);
  } finally {
    await c.query("rollback").catch(() => undefined);
    await c.end();
  }
}

async function hold(contact: string, patient: string, doctor: string, start: string) {
  return one<{ id: string; status: string }>("select * from hold_slot($1,$2,$3,$4,$5)", [contact, patient, doctor, spec, start]);
}

describe.skipIf(!ADMIN_URL)("booking database", () => {
  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    await admin.end();
    const u = new URL(ADMIN_URL!);
    u.pathname = `/${dbName}`;
    url = u.toString();
    db = new pg.Client({ connectionString: url });
    await db.connect();

    await db.query(readFileSync(join(root, "tests", "supabase-stubs.sql"), "utf8"));
    for (const f of readdirSync(join(root, "migrations")).sort()) await db.query(readFileSync(join(root, "migrations", f), "utf8"));
    await db.query(readFileSync(join(root, "seed.sql"), "utf8"));

    tomorrow = (await one<{ d: string }>("select ((now() at time zone 'Asia/Kolkata')::date + 1)::text as d")).d;
    spec = (await one<{ id: string }>("select id from specialisations where name_en = 'General Ayurveda'")).id;
    for (const [id, email] of Object.entries(U)) await q("insert into auth.users values ($1, $2)", [email, `${id}@test`]);
    doctorA = (await one<{ id: string }>("insert into doctors (full_name, qualifications, fee_inr) values ('Dr. Ananya Rao','BAMS',300) returning id")).id;
    doctorB = (await one<{ id: string }>("insert into doctors (full_name, qualifications, fee_inr) values ('Dr. Kiran Hegde','BAMS',250) returning id")).id;
    for (const d of [doctorA, doctorB]) {
      await q("insert into doctor_specialisations values ($1,$2)", [d, spec]);
      for (let wd = 0; wd < 7; wd++) await q("insert into doctor_hours (doctor_id, weekday, start_time, end_time) values ($1,$2,'09:00','13:00')", [d, wd]);
    }
    await q("insert into staff (user_id, role, full_name, email) values ($1,'admin','Admin','a@t'), ($2,'staff','Desk','d@t')", [U.admin, U.desk]);
    await q("insert into staff (user_id, role, full_name, email, doctor_id) values ($1,'doctor','A','da@t',$2), ($3,'doctor','B','db@t',$4)",
      [U.docA, doctorA, U.docB, doctorB]);
    contact1 = (await one<{ id: string }>("insert into contacts (wa_id) values ('919845012321') returning id")).id;
    contact2 = (await one<{ id: string }>("insert into contacts (wa_id) values ('919900145678') returning id")).id;
    patient1 = (await one<{ id: string }>("insert into patients (contact_id, full_name, age, relation) values ($1,'Geetha R',42,'self') returning id", [contact1])).id;
    patient2 = (await one<{ id: string }>("insert into patients (contact_id, full_name, age, relation) values ($1,'Prakash M',56,'self') returning id", [contact2])).id;
  }, 60_000);

  afterAll(async () => {
    await db?.end();
    const admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`drop database if exists ${dbName} with (force)`);
    await admin.end();
  });

  it("generates 15-minute slots in clinic time (IST)", async () => {
    const rows = await q<{ slot_start: Date }>("select * from available_slots($1, $2::date)", [doctorA, tomorrow]);
    expect(rows).toHaveLength(16); // 09:00–13:00
    expect(rows[0].slot_start.toISOString()).toBe(new Date(at(tomorrow, "09:00")).toISOString());
  });

  it("applies the same-day cut-off and the booking window", async () => {
    const rows = await q("select * from available_slots($1, $2::date, $3::timestamptz)", [doctorA, tomorrow, at(tomorrow, "10:00")]);
    expect(rows).toHaveLength(10); // 30-min cut-off → first slot 10:30
    const far = (await one<{ d: string }>("select ($1::date + 8)::text as d", [tomorrow])).d;
    expect(await q("select * from available_slots($1, $2::date)", [doctorA, far])).toHaveLength(0);
  });

  it("hides slots during leave and when the doctor is offline", async () => {
    await q("insert into doctor_leave (doctor_id, starts_at, ends_at) values ($1, $2, $3)", [doctorB, at(tomorrow, "09:00"), at(tomorrow, "10:00")]);
    expect(await q("select * from available_slots($1, $2::date)", [doctorB, tomorrow])).toHaveLength(12);
    await q("update doctors set accepting_bookings = false where id = $1", [doctorB]);
    expect(await q("select * from available_slots($1, $2::date)", [doctorB, tomorrow])).toHaveLength(0);
    await q("update doctors set accepting_bookings = true where id = $1", [doctorB]);
    await q("delete from doctor_leave where doctor_id = $1", [doctorB]);
  });

  it("holds a slot once; a second patient gets SLOT_UNAVAILABLE", async () => {
    const a = await hold(contact1, patient1, doctorA, at(tomorrow, "09:00"));
    expect(a.status).toBe("held");
    await expect(hold(contact2, patient2, doctorA, at(tomorrow, "09:00"))).rejects.toThrow(/SLOT_UNAVAILABLE/);
    const left = await q("select * from available_slots($1, $2::date)", [doctorA, tomorrow]);
    expect(left).toHaveLength(15);
  });

  it("rejects a patient that belongs to another WhatsApp contact", async () => {
    await expect(hold(contact1, patient2, doctorA, at(tomorrow, "11:00"))).rejects.toThrow(/PATIENT_NOT_FOUND/);
  });

  it("lets exactly one of two simultaneous bookings win", async () => {
    const mk = async () => { const c = new pg.Client({ connectionString: url }); await c.connect(); return c; };
    const [c1, c2] = await Promise.all([mk(), mk()]);
    const start = at(tomorrow, "12:00");
    const results = await Promise.allSettled([
      c1.query("select * from hold_slot($1,$2,$3,$4,$5)", [contact1, patient1, doctorB, spec, start]),
      c2.query("select * from hold_slot($1,$2,$3,$4,$5)", [contact2, patient2, doctorB, spec, start]),
    ]);
    await Promise.all([c1.end(), c2.end()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(String((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason)).toMatch(/SLOT_UNAVAILABLE/);
  });

  it("a new hold by the same contact releases their earlier unpaid hold", async () => {
    const first = await hold(contact2, patient2, doctorA, at(tomorrow, "11:30"));
    await hold(contact2, patient2, doctorA, at(tomorrow, "11:45"));
    expect((await one<{ status: string }>("select status from appointments where id = $1", [first.id])).status).toBe("expired");
  });

  it("blocks overlapping bookings even if the doctor's slot length changes", async () => {
    const ins = `insert into appointments (contact_id, patient_id, doctor_id, slot_start, slot_end, status, fee_inr)
                 values ($1,$2,$3,$4,$5,'confirmed',300)`;
    await q(ins, [contact2, patient2, doctorA, at(tomorrow, "12:00"), at(tomorrow, "12:15")]);
    await q("update doctors set slot_minutes = 30 where id = $1", [doctorA]);
    const starts = (await q<{ slot_start: Date }>("select * from available_slots($1, $2::date)", [doctorA, tomorrow])).map((r) => r.slot_start.toISOString());
    expect(starts).not.toContain(new Date(at(tomorrow, "12:00")).toISOString()); // 12:00–12:30 overlaps 12:00–12:15
    expect(starts).toContain(new Date(at(tomorrow, "12:30")).toISOString());
    await expect(q(ins, [contact2, patient2, doctorA, at(tomorrow, "12:10"), at(tomorrow, "12:40")])).rejects.toThrow(/appointments_no_overlap/);
    await q("update doctors set slot_minutes = 15 where id = $1", [doctorA]);
  });

  describe("payments", () => {
    async function heldWithLink(contact: string, patient: string, doctor: string, time: string, link: string) {
      const a = await hold(contact, patient, doctor, at(tomorrow, time));
      await q("insert into payments (appointment_id, link_id, amount_inr) values ($1,$2,300)", [a.id, link]);
      return a.id;
    }

    it("confirms once, then reports duplicates", async () => {
      const id = await heldWithLink(contact1, patient1, doctorA, "10:00", "plink_1");
      expect(await one("select confirm_payment('plink_1','pay_1',300,'{}') as r").then((r) => r.r)).toMatchObject({ result: "confirmed", appointment_id: id });
      expect(await one("select confirm_payment('plink_1','pay_1',300,'{}') as r").then((r) => r.r)).toMatchObject({ result: "duplicate" });
      expect((await one<{ status: string }>("select status from appointments where id=$1", [id])).status).toBe("confirmed");
    });

    it("accepts a late payment if the slot is still free", async () => {
      const id = await heldWithLink(contact1, patient1, doctorA, "10:15", "plink_2");
      await q("update appointments set hold_expires_at = now() - interval '1 minute' where id = $1", [id]);
      expect((await q("select * from expire_holds()")).map((r) => r.appointment_id)).toContain(id);
      expect(await one("select confirm_payment('plink_2','pay_2',300,'{}') as r").then((r) => r.r)).toMatchObject({ result: "confirmed" });
    });

    it("flags a refund when a late payment's slot was taken meanwhile", async () => {
      const id = await heldWithLink(contact1, patient1, doctorA, "10:30", "plink_3");
      await q("update appointments set hold_expires_at = now() - interval '1 minute' where id = $1", [id]);
      await q("select * from expire_holds()");
      const other = await hold(contact2, patient2, doctorA, at(tomorrow, "10:30"));
      await q("update appointments set status='confirmed' where id=$1", [other.id]);
      expect(await one("select confirm_payment('plink_3','pay_3',300,'{}') as r").then((r) => r.r))
        .toMatchObject({ result: "needs_refund", reason: "slot_taken" });
    });

    it("flags an underpayment", async () => {
      await heldWithLink(contact1, patient1, doctorA, "10:45", "plink_4");
      expect(await one("select confirm_payment('plink_4','pay_4',100,'{}') as r").then((r) => r.r)).toMatchObject({ result: "amount_mismatch" });
    });

    it("ignores unknown links", async () => {
      expect(await one("select confirm_payment('nope','pay_x',300,'{}') as r").then((r) => r.r)).toMatchObject({ result: "unknown_link" });
    });
  });

  describe("row level security", () => {
    let apptA: string;
    beforeAll(async () => {
      apptA = (await one<{ id: string }>("select id from appointments where doctor_id=$1 and status='confirmed' and patient_id=$2 limit 1", [doctorA, patient1])).id;
    });

    it("doctors see only their own appointments and never phone numbers", async () => {
      await asUser(U.docA, async (c) => {
        const rows = (await c.query("select doctor_id from appointments")).rows;
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.every((r) => r.doctor_id === doctorA)).toBe(true);
        expect((await c.query("select * from contacts")).rows).toHaveLength(0);
        expect((await c.query("select id from patients where id=$1", [patient1])).rows).toHaveLength(1);
      });
      await asUser(U.docB, async (c) => {
        expect((await c.query("select id from patients where id=$1", [patient1])).rows).toHaveLength(0);
        expect((await c.query("select * from appointments where doctor_id=$1", [doctorA])).rows).toHaveLength(0);
      });
    });

    it("front desk staff see contacts and all appointments", async () => {
      await asUser(U.desk, async (c) => {
        expect((await c.query("select * from contacts")).rows.length).toBe(2);
        expect((await c.query("select distinct doctor_id from appointments")).rows.length).toBe(2);
      });
    });

    it("doctors can prescribe only for their own confirmed appointments", async () => {
      await asUser(U.docA, async (c) => {
        const rx = (await c.query("insert into prescriptions (appointment_id, patient_id, doctor_id, diagnosis) values ($1,$2,$3,'Amlapitta') returning id",
          [apptA, patient1, doctorA])).rows[0];
        await c.query("insert into prescription_items (prescription_id, position, medicine) values ($1, 1, 'Avipattikar Churna')", [rx.id]);
        await expect(c.query("update prescriptions set access_token = repeat('x', 30) where id = $1", [rx.id])).rejects.toThrow(/permission denied/);
      });
      await asUser(U.docB, async (c) => {
        await expect(c.query("insert into prescriptions (appointment_id, patient_id, doctor_id) values ($1,$2,$3)", [apptA, patient1, doctorB]))
          .rejects.toThrow(/row-level security/);
      });
    });

    it("doctors can't add staff accounts or change fees", async () => {
      await asUser(U.docA, async (c) => {
        await expect(c.query("insert into staff (user_id, role, full_name, email) values ($1,'admin','x','x')", [U.docA])).rejects.toThrow(/row-level security/);
      });
      await asUser(U.docA, async (c) => {
        const r = await c.query("update doctors set fee_inr = 1 where id = $1", [doctorA]);
        expect(r.rowCount).toBe(0);
      });
    });

    it("the offline switch works for doctors only", async () => {
      await asUser(U.docA, async (c) => {
        await c.query("select set_accepting_bookings(false)");
        expect((await c.query("select accepting_bookings from doctors where id=$1", [doctorA])).rows[0].accepting_bookings).toBe(false);
      });
      await asUser(U.admin, async (c) => {
        await expect(c.query("select set_accepting_bookings(false)")).rejects.toThrow(/NOT_A_DOCTOR/);
      });
    });

    it("only staff can reschedule", async () => {
      const newStart = at(tomorrow, "12:45");
      await asUser(U.docA, async (c) => {
        await expect(c.query("select reschedule_appointment($1, $2)", [apptA, newStart])).rejects.toThrow(/FORBIDDEN/);
      });
      await asUser(U.desk, async (c) => {
        const r = (await c.query("select (reschedule_appointment($1, $2)).slot_start", [apptA, newStart])).rows[0];
        expect(new Date(r.slot_start).toISOString()).toBe(new Date(newStart).toISOString());
      });
    });

    it("anonymous visitors can read nothing", async () => {
      const c = new pg.Client({ connectionString: url });
      await c.connect();
      await c.query("begin; set local role anon");
      await expect(c.query("select * from patients")).rejects.toThrow(/permission denied/);
      await c.query("rollback");
      await c.end();
    });
  });
});
