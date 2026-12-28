// Daily wharf brief tests. Vessel and client names are made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../shared/rmc-brief.js");

const date = "2026-12-10";
const calls = [
  { name: "Old Barge", layup: true, ata: "2026-10-01 08:00", status: "Berthed" },
  { name: "Test Star", purpose: "Load", status: "Working", ata: "2026-12-09 19:45", owner: "Alpha Lines", ready: { total: 10, ready: 7, ok: false } },
  { name: "Sea Two", purpose: "Discharge", status: "Completed", ata: "2026-12-09 10:00", etd: "2026-12-10 10:30" },
  { name: "Gone Early", purpose: "Load", status: "Departed", ata: "2026-12-08 10:00", atd: "2026-12-10 06:30" },
  { name: "Long Gone", purpose: "Load", status: "Departed", ata: "2026-12-01 10:00", atd: "2026-12-02 06:30" },
  { name: "New Arrival", purpose: "Discharge", status: "Approved", eta: "2026-12-10 16:00", note: "pilot booked" },
  { name: "Later One", purpose: "Load", status: "Applied", eta: "2026-12-12 07:00" },
  { name: "Far Away", purpose: "Load", status: "Applied", eta: "2026-12-30 07:00" }
];

test("morning brief sections", () => {
  const t = B.morningBrief({ date, calls, backloads: [{ vessel: "Sea One", units: 4, past: 1 }], ops: ["Housekeeping"] });
  const L = t.split("\n");
  assert.equal(L[0], "Good morning All,");
  assert.ok(L.includes("STATIONERY VESSELS") && L.includes("- Old Barge"));
  assert.ok(L.includes("- Test Star, loading"));
  assert.ok(L.includes("- Sea Two, discharged, etd 1030h today"));
  assert.ok(L.includes("- Gone Early, departed 0630h"));
  assert.ok(!t.includes("Long Gone") && !t.includes("Far Away"));
  assert.ok(L.includes("- New Arrival, arriving 1600h today, discharge, pilot booked"));
  assert.ok(L.includes("- Later One, eta 12/12 0700h, load"));
  assert.ok(L.includes("Wharf Ops 10th/12"));
  assert.ok(L.includes("- Cargo receivals for Test Star (Alpha Lines), 7 of 10 in"));
  assert.ok(L.includes("- New Arrival arriving 1600h"));
  assert.ok(L.includes("- Sea One backload removal from wharf"));
  assert.ok(L.includes("- Housekeeping"));
  assert.ok(L.includes("- Sea One: 4 units to be collected (1 past free storage)"));
});

test("empty brief says NIL", () => {
  const t = B.morningBrief({ date, calls: [] });
  assert.ok(t.includes("- NIL\n\nVessels expected;\nNIL"));
  assert.ok(t.endsWith("Backloads:\n- NIL"));
});

test("doing: berthed, loading when all cargo in", () => {
  assert.equal(B.doing({ status: "Berthed", ata: "2026-12-09 19:45" }, date), "berthed 1945h 09/12");
  assert.equal(B.doing({ status: "Berthed", ata: "2026-11-01 19:45" }, date), "tba");
  const t = B.morningBrief({ date, calls: [{ name: "X", purpose: "Load", status: "Working", ata: "2026-12-10 07:00", ready: { total: 3, ready: 3, ok: true } }] });
  assert.ok(t.includes("- X, loading\n") && t.includes("- X, loading"));
});

test("evening summary", () => {
  const t = B.eveningSummary({ date, calls: [
    { name: "Test Star", ata: "2026-12-10 08:00", events: [{ at: "2026-12-10 12:00", text: "Last lift, loading complete." }], loaded: 8, provisions: ["Fresh water 20000 L"] },
    { name: "Quiet", events: [] }], tomorrow: ["Later One loading 0700h"] });
  assert.equal(t, "Wharf Ops today;\n- Test Star: arrived 0800h, Last lift, loading complete 1200h, 8 lines loaded, Fresh water 20000 L\n\nTomorrow:\n- Later One loading 0700h");
  assert.ok(B.eveningSummary({ date, calls: [] }).includes("No vessel operations recorded today"));
});

test("an edited brief is found again for its date only", () => {
  const row = (kind, d, text, at) => ({ ClientRef: B.slot(kind, d), Value: B.pack(d, text, "Test User", at) });
  const rows = [{ ClientRef: "x1", Title: "BANK_1", Value: "not a brief" }, row("morning", date, "Edited\nby \"hand\"", "2026-12-10 07:00")];
  assert.equal(B.savedFor(rows, "morning", date).text, "Edited\nby \"hand\"");
  assert.equal(B.savedFor(rows, "evening", date), null);
  assert.equal(B.savedFor(rows, "morning", "2026-12-11"), null);
  assert.equal(B.slot("morning", "2026-12-17"), B.slot("morning", date));          // the row is used again a week later
  assert.equal(B.savedFor(rows, "morning", "2026-12-17"), null);                   // but last week's text is not shown
  rows.push(row("morning", date, "Later edit", "2026-12-10 08:00"));
  assert.equal(B.savedFor(rows, "morning", date).text, "Later edit");
  assert.equal(B.savedFor([row("morning", date, "", "2026-12-10 09:00")], "morning", date), null);   // set back to live
  assert.equal(B.savedFor([{ ClientRef: B.slot("morning", date), Value: "{broken" }], "morning", date), null);
  assert.equal(B.savedFor([], "morning", date), null);
});
