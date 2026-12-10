// Cargo status / readiness tests. Container numbers and names are made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../shared/rmc-status.js");

const box = (t, o = {}) => Object.assign({ Title: t, CargoKind: "Container", Size: "20", Direction: "Load", Qty: 1 }, o);
const rows = [
  box("AAAU 100 0001", { DateIn: "2026-12-08", CargoState: "On wharf", ConsigneeRef: "c1", ShortShipFrom: "VC26-001 Test Star" }),
  box("AAAU 100 0002", { ConsigneeRef: "c1" }),
  box("BBBU 200 0001", { DateIn: "2026-12-09", CargoState: "On wharf", ConsigneeRef: "c2" }),
  box("CCCU 300 0001", { Direction: "Discharge", Box: "MTY", DateIn: "2026-12-09", CargoState: "On wharf" }),
  { Title: "P1", Description: "Pallets", CargoKind: "Breakbulk", Direction: "Load", Qty: 12, ReceivedQty: 8, DateIn: "2026-12-09", CargoState: "On wharf" }
];

test("readiness counts load-side cargo only, part-received is not ready", () => {
  const r = S.readiness(rows);
  assert.equal(r.total, 4); assert.equal(r.ready, 2); assert.equal(r.ok, false);
  assert.deepEqual(r.outstanding.map(x => x.Title), ["AAAU 100 0002", "P1"]);
});

test("ready once everything is at the wharf or loaded", () => {
  const r = S.readiness([box("X1", { DateIn: "2026-12-01" }), box("X2", { CargoState: "Loaded", DateIn: "2026-12-01", DateOut: "2026-12-02" })]);
  assert.equal(r.ok, true); assert.equal(r.loaded, 1);
  assert.equal(S.readiness([]).none, true); assert.equal(S.readiness([]).ok, false);
});

test("line status words", () => {
  assert.match(S.lineStatus(rows[0]).text, /short-shipped ex VC26-001 Test Star, at wharf/);
  assert.equal(S.lineStatus(rows[1]).text, "not yet received");
  assert.equal(S.lineStatus(rows[2]).text, "received, at wharf");
  assert.equal(S.lineStatus(rows[3], { vessel: "Test Star" }).text, "MT discharge ex Test Star, at wharf");
  assert.equal(S.lineStatus(rows[4]).text, "8 of 12 received, at wharf");
  assert.equal(S.lineStatus(box("Z", { CargoState: "Loaded" })).text, "loaded");
});

test("WhatsApp text groups by consignee and ends with the count", () => {
  const names = { c1: "Alpha Traders", c2: "Beta Stores" };
  const t = S.statusText(rows, { title: "Cargo at the wharf", vessel: "Test Star", callName: "VC26-002", consignee: r => names[r], owner: "Test Lines", asAt: "10/12/2026 16:50" });
  const lines = t.split("\n");
  assert.equal(lines[0], "*CARGO AT THE WHARF*");
  assert.ok(lines.indexOf("*Alpha Traders*") < lines.indexOf("*Beta Stores*"));
  assert.ok(t.includes("*Test Lines*"));                 // no consignee -> shipowner
  assert.ok(t.includes("AAAU 100 0002 (20ft) ⏳ not yet received"));
  assert.ok(t.includes("Pallets x12 ⚠️ 8 of 12 received, at wharf"));
  assert.ok(t.includes("Load cargo at the wharf: 2 of 4."));
  assert.ok(t.includes("Still to come: AAAU 100 0002, P1."));
  assert.ok(!S.statusText(rows, { breakbulk: false }).includes("Pallets"));
  assert.ok(S.statusText([{ Title: "B1", Description: "10 x bags", CargoKind: "Breakbulk", Direction: "Load", Qty: 10 }]).includes("10 x bags ⏳"));
});

test("call checklist: before items due within 24h of the ETA, after items once sailed", () => {
  const checks = [["pilot", "Pilot booked", "before"], ["eta", "ETA to consignees", "before"], ["final", "Final manifest", "after"]];
  const now = "2026-12-10 08:00";
  let k = S.checklist({ ETA: "2026-12-12 08:00" }, checks, now);
  assert.equal(k.open.length, 3); assert.equal(k.due.length, 0);
  k = S.checklist({ ETA: "2026-12-11 06:00", Checklist: JSON.stringify({ pilot: { by: "a", at: now } }) }, checks, now);
  assert.deepEqual(k.due.map(i => i.key), ["eta"]); assert.equal(k.done, 1);
  k = S.checklist({ ETA: "2026-12-01 06:00", ATA: "2026-12-01 07:00", ATD: "2026-12-02 07:00", Checklist: '{"pilot":"n/a","eta":{"by":"a"}}' }, checks, now);
  assert.deepEqual(k.due.map(i => i.key), ["final"]);
  assert.equal(S.checklist({ Checklist: "bad json" }, checks, now).open.length, 3);
});
