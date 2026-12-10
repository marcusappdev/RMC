// In-app alert rules. Names are made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../shared/rmc-alerts.js");
const ctx = { call: r => ({ c1: "VC-1 Test Star" }[r] || ""), equip: r => ({ e1: "Forklift 3" }[r] || "") };

test("who sees an alert, and open ones newest first", () => {
  const rows = [
    { ClientRef: "a", ForRoles: "Office,LoadMaster", RaisedAt: "2026-12-10 08:00" },
    { ClientRef: "b", ForUser: "Pat@x.pg", RaisedAt: "2026-12-10 09:00" },
    { ClientRef: "c", ForRoles: "Office", RaisedAt: "2026-12-10 10:00", AckAt: "2026-12-10 10:05" },
    { ClientRef: "d", RaisedAt: "2026-12-10 07:00" }];
  assert.deepEqual(A.openFor(rows, "pat@x.pg", "Office").map(a => a.ClientRef), ["b", "a", "d"]);
  assert.deepEqual(A.openFor(rows, "sam@x.pg", "Viewer").map(a => a.ClientRef), ["d"]);
  assert.equal(A.exists([{ DedupKey: "k" }], "k"), true); assert.equal(A.exists([], "k"), false); assert.equal(A.exists([{ DedupKey: "" }], ""), false);
});

test("alerts from saves", () => {
  let a = A.changes("calls", { ClientRef: "c1" }, { ClientRef: "c1", ATA: "2026-12-10 16:00" }, ctx);
  assert.equal(a[0].kind, "arrived"); assert.equal(a[0].text, "VC-1 Test Star arrived alongside 10/12 1600h");
  assert.equal(A.changes("calls", { ClientRef: "c1", ATA: "x" }, { ClientRef: "c1", ATA: "x" }, ctx).length, 0);
  a = A.changes("calls", { ClientRef: "c1", ATA: "x" }, { ClientRef: "c1", ATA: "x", ATD: "2026-12-11 07:30" }, ctx);
  assert.equal(a[0].kind, "departed");
  a = A.changes("events", {}, { ClientRef: "e9", CallRef: "c1", Kind: "Berth shift", Title: "Ramped", EventAt: "2026-12-10 10:50" }, ctx);
  assert.equal(a[0].text, "VC-1 Test Star: Ramped 10/12 1050h");
  a = A.changes("events", { ClientRef: "e8", Kind: "Delay", Chargeable: "No" }, { ClientRef: "e8", CallRef: "c1", Kind: "Delay", Chargeable: "Yes", Title: "Crew on standby", EventAt: "2026-12-10 09:00" }, ctx);
  assert.equal(a[0].kind, "delay");
  a = A.changes("dockets", {}, { ClientRef: "d1", CallRef: "c1", EquipRef: "e1", Standby: "Yes", StartAt: "2026-12-10 09:00" }, ctx);
  assert.equal(a[0].text, "Forklift 3 started on standby for VC-1 Test Star 10/12 0900h");
  a = A.changes("dockets", { ClientRef: "d2", EquipRef: "e1" }, { ClientRef: "d2", BreakdownHours: 2, Defect: "Hydraulic leak" }, ctx);
  assert.equal(a.length, 1); assert.equal(a[0].text, "Forklift 3: breakdown (2 h down)");
  a = A.changes("equipment", { ClientRef: "e1", Title: "Forklift 3" }, { ClientRef: "e1", DefectOpen: "Brakes soft", OutOfService: "Yes", DefectAt: "t" }, ctx);
  assert.equal(a[0].text, "Forklift 3: defect - Brakes soft (out of service)");
  a = A.changes("cargo", { ClientRef: "x", Title: "ABCU 1", CallRef: "c1" }, { ClientRef: "x", Fault: "Reefer leaking gas" }, ctx);
  assert.equal(a[0].text, "ABCU 1: Reefer leaking gas (VC-1 Test Star)");
});

test("alerts from the state of the calls", () => {
  const out = A.conditions([
    { ref: "c1", name: "VC-1", open: true, cutoff: "2026-12-10 16:00", ready: { total: 3, ready: 2, ok: false, outstanding: [{ Title: "AAAU 1" }] }, left: [], pastFree: 0, due: [] },
    { ref: "c2", name: "VC-2", open: true, ready: { total: 2, ready: 2, ok: true, loaded: 0, outstanding: [] }, left: [], pastFree: 2, due: ["Pilot booked"] },
    { ref: "c3", name: "VC-3", open: false, ready: { none: true }, left: ["BBBU 2"], pastFree: 0, due: [] }], "2026-12-10 16:30");
  assert.deepEqual(out.map(a => a.kind), ["cutoff", "ready", "storage", "checklist", "shortship"]);
  assert.equal(out[0].key, "cutoff:c1:2026-12-10 16:00");
  assert.match(out[0].text, /1 load unit still to come \(AAAU 1\)/);
  assert.equal(A.conditions([{ ref: "c1", name: "x", open: true, cutoff: "2026-12-10 16:00", ready: { total: 1, ready: 0, ok: false, outstanding: [{ Title: "A" }] } }], "2026-12-10 15:59").length, 0);
});
