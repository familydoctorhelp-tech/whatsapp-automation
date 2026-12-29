import { beforeEach, describe, expect, it } from "vitest";
import { _internals, handleInbound } from "../../functions/_shared/bot/engine.ts";
import type { Inbound } from "../../functions/_shared/whatsapp.ts";
import { DOC_ID, makeDeps, SLOT_A, SPEC_ID } from "./fakes.ts";

const WA = "919845012321";
let n = 0;
const text = (body: string): Inbound => ({ id: `m${++n}`, waId: WA, timestamp: 0, type: "text", text: body });
const reply = (id: string): Inbound => ({ id: `m${++n}`, waId: WA, timestamp: 0, type: "reply", reply: { id, title: id } });
const image = (): Inbound => ({ id: `m${++n}`, waId: WA, timestamp: 0, type: "media", media: { id: "media1", mime: "image/jpeg", kind: "image" } });

let t: ReturnType<typeof makeDeps>;
const send = (m: Inbound) => handleInbound(t.deps, m);

async function onboard(lang: "kn" | "en" = "en") {
  await send(text("hi"));
  await send(reply(`lang:${lang}`));
  await send(reply("consent:yes"));
  t.wa.clear();
}

beforeEach(() => { t = makeDeps(); });

describe("first contact", () => {
  it("greets in both languages, asks for consent, then shows the menu", async () => {
    await send(text("ನಮಸ್ಕಾರ"));
    const welcome = t.wa.last();
    expect(welcome.kind).toBe("buttons");
    expect(welcome.kind === "buttons" && welcome.buttons.map((b) => b.id)).toEqual(["lang:kn", "lang:en"]);
    expect(welcome.kind === "buttons" && welcome.body).toContain("Dr. Trimurthy Family Doctor");

    await send(reply("lang:kn"));
    const consent = t.wa.last();
    expect(consent.kind === "buttons" && consent.body).toContain("https://fd.example/privacy");
    expect(consent.kind === "buttons" && consent.buttons[0].title).toBe("ನಾನು ಒಪ್ಪುತ್ತೇನೆ");

    await send(text("book"));   // ignoring the consent button re-asks for consent
    expect(t.wa.last().kind === "buttons" && (t.wa.last() as { body: string }).body).toContain("ನಾನು ಒಪ್ಪುತ್ತೇನೆ");

    await send(reply("consent:yes"));
    expect(t.wa.rowIds()).toEqual(["menu:book", "menu:appts", "menu:rx", "menu:followup", "menu:pharmacy", "menu:help", "menu:lang"]);
  });
});

describe("booking", () => {
  it("books a new family member end-to-end up to the payment link", async () => {
    await onboard("en");
    await send(reply("menu:book"));
    expect(t.wa.last()).toMatchObject({ kind: "text", body: expect.stringContaining("full name") });

    await send(text("Ramesh Kumar"));
    await send(text("34 yrs"));
    expect(t.wa.last().kind).toBe("buttons");
    await send(reply("gen:male"));
    expect(t.wa.rowIds()).toContain("rel:self");
    await send(reply("rel:self"));
    expect(t.repo.people).toHaveLength(1);
    expect(t.repo.people[0]).toMatchObject({ full_name: "Ramesh Kumar", age: 34, gender: "male", relation: "self" });
    expect(t.wa.rowIds()).toEqual([`sp:${SPEC_ID}`]);

    await send(reply(`sp:${SPEC_ID}`));
    expect(t.wa.rowIds()).toEqual([`dr:${DOC_ID}`]);
    await send(reply(`dr:${DOC_ID}`));
    expect(t.wa.rowIds()).toEqual(["dt:2026-12-01"]);   // days without free slots are hidden
    await send(reply("dt:2026-12-01"));
    const slotIds = t.wa.rowIds();
    expect(slotIds).toEqual([`sl:${Date.parse(SLOT_A)}`, `sl:${Date.parse(SLOT_A) + 900_000}`]);
    const slotRow = (t.wa.last() as { sections: { rows: { title: string }[] }[] }).sections[0].rows[0];
    expect(slotRow.title).toMatch(/10:00/);   // 04:30 UTC shown as 10:00 am IST

    await send(reply(slotIds[0]));
    expect(t.repo.appts[0]).toMatchObject({ status: "held", slot_start: SLOT_A });
    expect(t.wa.last()).toMatchObject({ kind: "buttons", buttons: [{ id: "docs:done" }] });

    await send(image());
    expect(t.repo.docs).toHaveLength(1);
    expect(t.repo.docs[0].storage_path).toMatch(/^patients\/.+\.jpg$/);

    await send(reply("docs:done"));
    const pay = t.wa.last();
    expect(pay).toMatchObject({ kind: "cta", url: "https://mercury-uat.phonepe.com/test1", text: "Pay ₹300" });
    expect(t.pay.links[0]).toMatchObject({ amountInr: 300, customerContact: `+${WA}`, callbackUrl: "https://fd.example/paid" });
    expect(t.pay.links[0].expireBy.getTime() - t.deps.now().getTime()).toBeGreaterThanOrEqual(15 * 60_000);

    // Pressing "Continue" again re-sends the same link instead of creating a second one.
    await send(reply("docs:done"));
    expect(t.pay.links).toHaveLength(1);
    expect(t.wa.last()).toMatchObject({ kind: "cta", url: "https://mercury-uat.phonepe.com/test1" });
  });

  it("offers other times when the chosen slot was just taken", async () => {
    await onboard("en");
    const p = await t.repo.createPatient([...t.repo.contacts.values()][0].id, { full_name: "Geetha", age: 40, gender: "female", relation: "self" });
    await send(reply("menu:book"));
    await send(reply(`pt:${p.id}`));
    await send(reply(`sp:${SPEC_ID}`));
    await send(reply(`dr:${DOC_ID}`));
    await send(reply("dt:2026-12-01"));
    t.repo.taken.add(SLOT_A);   // someone else books it first
    await send(reply(`sl:${Date.parse(SLOT_A)}`));
    expect(t.wa.sent.at(-2)).toMatchObject({ kind: "text", body: expect.stringContaining("just booked") });
    expect(t.wa.rowIds()).toEqual([`sl:${Date.parse(SLOT_A) + 900_000}`]);
  });

  it("rejects a family member id that belongs to someone else", async () => {
    await onboard("en");
    await send(reply("menu:book"));
    await send(reply("pt:99999999-9999-4999-8999-999999999999"));
    expect(t.wa.sent.at(-2)).toMatchObject({ kind: "text", body: expect.stringContaining("no longer available") });
    expect(t.wa.rowIds()).toContain("menu:book");
  });

  it("validates name and age input", async () => {
    await onboard("kn");
    await send(reply("menu:book"));
    await send(text("1234"));
    expect(t.wa.last()).toMatchObject({ kind: "text", body: expect.stringContaining("ಸರಿಯಾದ ಹೆಸರನ್ನು") });
    await send(text("ಗೀತಾ ರಾವ್"));
    await send(text("two hundred"));
    expect(t.wa.last()).toMatchObject({ kind: "text", body: expect.stringContaining("ಸಂಖ್ಯೆಯಲ್ಲಿ") });
    await send(text("೪೨"));   // Kannada digits
    expect(t.wa.last().kind).toBe("buttons");
  });

  it("refuses more files than allowed per booking", async () => {
    await onboard("en");
    const p = await t.repo.createPatient([...t.repo.contacts.values()][0].id, { full_name: "Geetha", age: 40, gender: "female", relation: "self" });
    for (const r of ["menu:book", `pt:${p.id}`, `sp:${SPEC_ID}`, `dr:${DOC_ID}`, "dt:2026-12-01", `sl:${Date.parse(SLOT_A)}`]) await send(reply(r));
    await send(image()); await send(image()); await send(image());
    expect(t.repo.docs).toHaveLength(2);
    expect(t.wa.last()).toMatchObject({ kind: "text", body: expect.stringContaining("Maximum 2 files") });
  });
});

describe("other menu options", () => {
  it("records a follow-up request against a past appointment", async () => {
    await onboard("en");
    const contactId = [...t.repo.contacts.values()][0].id;
    const p = await t.repo.createPatient(contactId, { full_name: "Geetha", age: 40, gender: "female", relation: "self" });
    await t.repo.holdSlot(contactId, p.id, DOC_ID, SPEC_ID, SLOT_A);
    t.repo.appts[0].status = "completed";

    await send(reply("menu:followup"));
    await send(reply(`pt:${p.id}`));
    expect(t.wa.rowIds()).toEqual([`fa:${t.repo.appts[0].id}`, "fa:none"]);
    await send(reply(`fa:${t.repo.appts[0].id}`));
    await send(text("Acidity is better but sleep is still poor."));
    expect(t.repo.requests[0]).toMatchObject({ type: "follow_up", patient_id: p.id, appointment_id: t.repo.appts[0].id });
    expect(t.wa.last()).toMatchObject({ kind: "text", body: expect.stringContaining("R1001") });
  });

  it("sends the pharmacy handoff link for the patient's own prescription only", async () => {
    await onboard("en");
    const contactId = [...t.repo.contacts.values()][0].id;
    t.repo.rx.push({ id: "33333333-3333-4333-8333-333333333333", code: "RX1001", patient_name: "Geetha R", doctor_name: "Dr. Ananya Rao", issued_at: "2026-11-30T06:00:00Z", contact_id: contactId });
    await send(reply("menu:pharmacy"));
    expect(t.wa.rowIds()).toEqual(["ph:33333333-3333-4333-8333-333333333333"]);
    await send(reply("ph:33333333-3333-4333-8333-333333333333"));
    expect(t.wa.last()).toMatchObject({ kind: "cta", url: expect.stringMatching(/^https:\/\/fd\.example\/rx\/tok_x+\/pharmacy$/) });
    await send(reply("ph:44444444-4444-4444-8444-444444444444"));
    expect(t.wa.sent.at(-2)).toMatchObject({ kind: "text", body: expect.stringContaining("no longer available") });
  });

  it("records genuine feedback once, with an optional comment", async () => {
    await onboard("en");
    const contactId = [...t.repo.contacts.values()][0].id;
    const p = await t.repo.createPatient(contactId, { full_name: "Geetha", age: 40, gender: "female", relation: "self" });
    const h = await t.repo.holdSlot(contactId, p.id, DOC_ID, SPEC_ID, SLOT_A);
    const id = h.ok ? h.appointment_id : "";
    t.repo.appts[0].status = "completed";
    await send(reply(`fb:${id}:5`));
    await send(text("Very kind doctor"));
    expect(t.repo.feedback.get(id)).toEqual({ rating: 5, comment: "Very kind doctor" });
    await send(reply(`fb:${id}:1`));
    expect(t.repo.feedback.get(id)?.rating).toBe(5);
    expect(t.wa.last()).toMatchObject({ kind: "text", body: expect.stringContaining("already recorded") });
  });

  it("answers unknown text with the menu", async () => {
    await onboard("en");
    await send(text("what is the weather"));
    expect(t.wa.last()).toMatchObject({ kind: "list", body: expect.stringContaining("didn't understand") });
  });

  it("switches language on request", async () => {
    await onboard("en");
    await send(text("ಭಾಷೆ"));
    await send(reply("lang:kn"));
    expect(t.wa.last()).toMatchObject({ kind: "list", body: expect.stringContaining("ಸಹಾಯ ಮಾಡಬಹುದು") });
  });
});

describe("helpers", () => {
  it("parses ages in English and Kannada digits", () => {
    expect(_internals.parseAge("34")).toBe(34);
    expect(_internals.parseAge("34 years")).toBe(34);
    expect(_internals.parseAge("೩೪ ವರ್ಷ")).toBe(34);
    expect(_internals.parseAge("0")).toBe(0);
    expect(_internals.parseAge("130")).toBeNull();
    expect(_internals.parseAge("abc")).toBeNull();
  });

  it("paginates long lists in pages of 9 plus a More row", () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ id: `r${i}`, title: `Row ${i}` }));
    const p0 = _internals.paginate(rows, 0, (n) => `more:x:${n}`, "en");
    expect(p0).toHaveLength(10);
    expect(p0[9]).toMatchObject({ id: "more:x:1" });
    expect(_internals.paginate(rows, 2, (n) => `more:x:${n}`, "en").map((r) => r.id)).toEqual(["r18", "r19"]);
    expect(_internals.paginate(rows.slice(0, 10), 0, (n) => `${n}`, "en")).toHaveLength(10);
  });
});
