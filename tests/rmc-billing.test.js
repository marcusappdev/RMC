// Charge calculator tests. Rates here are MADE-UP test numbers, not RMC's tariff.
const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../shared/rmc-billing.js");

const rates = Object.fromEntries([
  ["BERTH-WHARF", "loa_hour", 2], ["BERTH-RAMP", "loa_hour", 1], ["STV-SECURITY", "day", 100], ["STV-MOORING", "each", 300],
  ["LD-BB", "rt", 50], ["LD-MACH", "rt", 40], ["LD-20FCL", "each", 700], ["LD-20MTY", "each", 400], ["LD-40FCL", "each", 900], ["LD-20DG", "each", 1000],
  ["ST-20FCL", "day", 30], ["ST-GENERAL", "m2_day", 4], ["ST-HEAVY", "day", 90],
  ["EQ-FORK35", "hour", 200], ["CRANE-180", "hour", 1000], ["SUB-REACH", "hour", null], ["SUB-SIDELOADER", "day", 4000],
  ["LAB-STEVEDORE", "hour", 100], ["STV-SAT", "shift", 2000], ["UT-WATER", "litre", 0.2], ["UT-WASTE", "m3", 100], ["WHARF-MIN", "each", 600]
].map(([c, basis, rate]) => [c, { Title: c, Description: c + " desc", Unit: "u", Basis: basis, Rate: rate, Category: "t" }]));
const base = over => Object.assign({ rates, clients: { own: { DiscountPct: 0 }, con: { DiscountPct: 10 } }, clientRates: [], today: "2026-08-30",
  equipment: { fork: { Title: "3.5T forklift", RateCode: "EQ-FORK35", Owner: "RMC" }, reach: { Title: "Reach", RateCode: "SUB-REACH", Owner: "Subcontract" } },
  laydowns: {}, cargo: [], dockets: [], timesheets: [], provisions: [] }, over);
const call = { ClientRef: "c1", OwnerRef: "own", LOA: 40, ATA: "2026-08-22 08:00", ATD: "2026-08-23 16:30" };

test("money is worked in toea: GST 10% on the sub-total", () => {
  const t = B.totals([{ amount: 22771.79 }]);
  assert.deepEqual(t, { subtotal: 22771.79, gst: 2277.18, total: 25048.97 });
});

test("revenue tonnes = greater of m3 and tonnes, at least 1", () => {
  assert.equal(B.revenueTonnes({ LengthM: 1.15, WidthM: 1.15, HeightM: 1.2, Qty: 48, Kg: 96000 }), 96);
  assert.equal(B.revenueTonnes({ M3: 7.07, Kg: 218 }), 7.07);
  assert.equal(B.revenueTonnes({ M3: 0.2, Kg: 50 }), 1);
});

test("machinery is charged in 30-minute blocks with a 1 hour minimum, cranes 4 hours", () => {
  assert.equal(B.equipmentHours(20), 1);
  assert.equal(B.equipmentHours(61), 1.5);
  assert.equal(B.equipmentHours(90), 1.5);
  assert.equal(B.equipmentHours(91), 2);
  assert.equal(B.equipmentHours(100, 4), 4);
});

test("labour rounds up to 30 minutes, minimum 1 hour", () => {
  assert.equal(B.labourHours(540), 9);
  assert.equal(B.labourHours(545), 9.5);
  assert.equal(B.labourHours(15), 1);
});

test("storage: first 5 days free, counted from the day in", () => {
  let s = B.storageDays("2026-08-01", "2026-08-05", "2026-08-30");
  assert.equal(s.chargeable, 0);
  s = B.storageDays("2026-08-01", "2026-08-08", "2026-08-30");
  assert.equal(s.days, 8); assert.equal(s.chargeable, 3); assert.equal(s.from, "2026-08-06");
  s = B.storageDays("2026-08-01", "", "2026-08-10");                 // still on the wharf: up to today
  assert.equal(s.chargeable, 5);
  s = B.storageDays("2026-08-01", "", "2026-08-10", "2026-08-08");   // already invoiced up to the 8th
  assert.equal(s.chargeable, 2); assert.equal(s.from, "2026-08-09");
});

test("client discount, special rate and per-code discount", () => {
  const ctx = base({ clientRates: [{ ForClient: "own", Code: "LD-BB", Rate: 45 }, { ForClient: "own", Code: "LD-20FCL", DiscountPct: 25 }] });
  assert.equal(B.rateFor(ctx, "LD-BB", "own").rate, 45);
  assert.equal(B.rateFor(ctx, "LD-20FCL", "own").rate, 525);
  assert.equal(B.rateFor(ctx, "LD-20FCL", "con").rate, 630);          // 10% client discount
  assert.equal(B.rateFor(ctx, "SUB-REACH", "own").poa, true);
});

test("vessel charges go to the shipowner, consigned cargo to each consignee on a call that bills consignees", () => {
  const r = B.callCharges(base({ call: { ...call, CargoBillTo: "Consignees" }, cargo: [
    { ClientRef: "a", Title: "GLDU 9767463", CargoKind: "Container", Size: "20", Box: "FCL", Qty: 1, CargoState: "Loaded", Direction: "Load" },
    { ClientRef: "b", Title: "TGHU 0810652", CargoKind: "Container", Size: "20", Box: "FCL", Qty: 1, CargoState: "Loaded", Direction: "Load" },
    { ClientRef: "c", Title: "Bulka bags", CargoKind: "Breakbulk", M3: 168, Kg: 96000, ConsigneeRef: "con", CargoState: "Loaded", Direction: "Load" }
  ] }));
  const berth = r.lines.find(l => l.code === "BERTH-WHARF");
  assert.equal(berth.billTo, "own"); assert.equal(berth.qty, 40 * 33);   // 32.5 h -> 33 h
  assert.equal(r.lines.find(l => l.code === "STV-SECURITY").qty, 2);
  const box = r.lines.find(l => l.code === "LD-20FCL");
  assert.equal(box.qty, 2); assert.equal(box.amount, 1400); assert.equal(box.billTo, "own");
  const bb = r.lines.find(l => l.code === "LD-BB");
  assert.equal(bb.billTo, "con"); assert.equal(bb.qty, 168); assert.equal(bb.rate, 45); assert.equal(bb.amount, 7560);
  assert.deepEqual(Object.keys(r.byBillTo).sort(), ["con", "own"]);
});

test("dangerous breakbulk is the normal rate plus 20%; DG 20ft has its own rate", () => {
  const r = B.callCharges(base({ call: { ...call, VesselInvoiceRef: "x" }, cargo: [
    { ClientRef: "a", CargoKind: "Breakbulk", M3: 2, DG: "Yes" }, { ClientRef: "b", CargoKind: "Container", Size: "20", DG: "Yes" }] }));
  assert.equal(r.lines.find(l => l.code === "LD-BB").rate, 60);
  assert.equal(r.lines.find(l => l.code === "LD-20DG").amount, 1000);
});

test("dockets: 30-minute blocks, standby at 50%, subcontractor cost plus markup", () => {
  const r = B.callCharges(base({ call: { ...call, VesselInvoiceRef: "x" }, dockets: [
    { ClientRef: "d1", Title: "D1", EquipRef: "fork", StartAt: "2026-08-22 08:00", EndAt: "2026-08-22 09:40" },
    { ClientRef: "d2", Title: "D2", EquipRef: "fork", StartAt: "2026-08-22 10:00", EndAt: "2026-08-22 10:30", Standby: "Yes" },
    { ClientRef: "d3", Title: "D3", EquipRef: "reach", StartAt: "2026-08-22 10:00", EndAt: "2026-08-22 12:00", SupplierCost: 100 },
    { ClientRef: "d4", Title: "D4", EquipRef: "fork", StartAt: "2026-08-22 10:00" }] }));
  const [a, b, c] = r.lines;
  assert.equal(a.qty, 2); assert.equal(a.amount, 400);
  assert.equal(b.qty, 1); assert.equal(b.rate, 100);
  assert.equal(c.rate, 115); assert.equal(c.amount, 230);
  assert.ok(r.warnings.some(w => /still running/.test(w)));
});

test("timesheets: hours per trade per day, shifts counted once", () => {
  const r = B.callCharges(base({ call: { ...call, VesselInvoiceRef: "x" }, timesheets: [
    { ClientRef: "t1", StaffName: "A", RateCode: "LAB-STEVEDORE", StartAt: "2026-08-22 08:00", EndAt: "2026-08-22 17:00" },
    { ClientRef: "t2", StaffName: "B", RateCode: "LAB-STEVEDORE", StartAt: "2026-08-22 08:00", EndAt: "2026-08-22 12:10" },
    { ClientRef: "t3", StaffName: "Gang", RateCode: "STV-SAT", StartAt: "2026-08-22 08:00", EndAt: "2026-08-22 16:30" }] }));
  assert.equal(r.lines[0].qty, 13.5); assert.equal(r.lines[0].amount, 1350);
  assert.equal(r.lines[1].qty, 1); assert.equal(r.lines[1].amount, 2000);
});

test("storage line after the free days, per m2 for breakbulk", () => {
  const r = B.callCharges(base({ call: { ...call, VesselInvoiceRef: "x" }, today: "2026-08-10", cargo: [
    { ClientRef: "s", Title: "Tanks", CargoKind: "Breakbulk", LengthM: 2, WidthM: 2.5, Qty: 2, DateIn: "2026-08-01", HandlingInvoiceRef: "x" }] }));
  const s = r.lines.find(l => l.source === "storage");
  assert.equal(s.code, "ST-GENERAL"); assert.equal(s.qty, 10 * 5); assert.equal(s.amount, 200); assert.equal(s.storageTo, "2026-08-10");
});

test("provisions and the wharf minimum", () => {
  const r = B.callCharges(base({ call: { ...call, LOA: 0, ATA: "", ETA: "" }, provisions: [
    { ClientRef: "p1", Kind: "Fresh water", Qty: 1000 }, { ClientRef: "p2", Kind: "General waste", Qty: 0.4 }] }));
  assert.equal(r.lines.find(l => l.code === "UT-WATER").amount, 200);
  assert.equal(r.lines.find(l => l.code === "UT-WASTE").qty, 1);
  assert.equal(r.lines.find(l => l.code === "WHARF-MIN").amount, 300);
});

test("next invoice number follows the highest in use", () => {
  assert.equal(B.nextNumber(["RMCPKW0152", "RMCPKW0156", "RMCQ0003"], "RMCPKW", 4), "RMCPKW0157");
  assert.equal(B.nextNumber([], "RMCQ", 4), "RMCQ0001");
});

test("operational report: only delays marked chargeable are billed, as stevedores on standby", () => {
  const r = B.callCharges(base({ call: { ...call, VesselInvoiceRef: "x" }, rates: { ...rates, "STV-STANDBY": { Title: "STV-STANDBY", Description: "Standby", Unit: "hour", Basis: "hour", Rate: 150 } }, events: [
    { ClientRef: "e1", Kind: "Delay", EventAt: "2026-09-19 09:10", EndAt: "2026-09-19 11:43", Chargeable: "Yes", Title: "Crew on standby awaiting the vessel" },
    { ClientRef: "e2", Kind: "Delay", EventAt: "2026-09-20 08:00", EndAt: "2026-09-20 09:00", Chargeable: "No" },
    { ClientRef: "e3", Kind: "Hold", EventAt: "2026-09-20 10:00", EndAt: "2026-09-20 11:00", Chargeable: "Yes" },
    { ClientRef: "e4", Kind: "Delay", EventAt: "2026-09-21 08:00", Chargeable: "Yes" },
    { ClientRef: "e5", Kind: "Delay", EventAt: "2026-09-21 13:00", EndAt: "2026-09-21 14:00", Chargeable: "Yes", InvoiceRef: "inv1" }] }));
  const l = r.lines.filter(x => x.source === "delay");
  assert.equal(l.length, 1);
  assert.equal(l[0].code, "STV-STANDBY"); assert.equal(l[0].qty, 3);           // 2 h 33 m -> 3 h (30-minute steps)
  assert.equal(l[0].billTo, "own"); assert.equal(l[0].amount, 450); assert.deepEqual(l[0].refs, ["e1"]);
  assert.ok(r.warnings.some(w => /no finish time/.test(w)));
});

test("equipment docket: repair and breakdown hours are not charged", () => {
  const r = B.callCharges(base({ call: { ...call, VesselInvoiceRef: "x" }, dockets: [
    { ClientRef: "k1", Title: "DK1", EquipRef: "fork", StartAt: "2026-08-22 07:00", EndAt: "2026-08-22 15:00", RepairHours: 1, BreakdownHours: 1.25 }] }));
  const l = r.lines.find(x => x.source === "docket");
  assert.equal(l.qty, 6);                                   // 8 h less 2.25 h = 5.75 h -> 6 h in 30-minute blocks
  assert.match(l.comment, /less 2.25 h repair/);
  assert.equal(B.docketMinutes({ StartAt: "2026-08-22 07:00", EndAt: "2026-08-22 08:00", BreakdownHours: 3 }), 0);
});

test("loading and discharge share one rate; ISO tanks and aggregates are used only when the pricebook has them", () => {
  const r0 = { Title: "x", Description: "d", Unit: "u", Category: "t" };
  const more = { ...rates, "LD-20FCL-DIS": { ...r0, Title: "LD-20FCL-DIS", Basis: "each", Rate: 300 }, "LD-ISO": { ...r0, Title: "LD-ISO", Basis: "each", Rate: 500 },
    "LD-AGG": { ...r0, Title: "LD-AGG", Basis: "rt", Rate: 9 } };
  const box = (dir, extra = {}) => ({ CargoKind: "Container", Size: "20", Box: "FCL", Direction: dir, ...extra });
  assert.equal(B.handlingCodeFor(box("Discharge"), more), "LD-20FCL");      // an old -DIS row in the pricebook is ignored
  assert.equal(B.handlingCodeFor(box("Load"), more), "LD-20FCL");
  assert.equal(B.handlingCodeFor(box("Load", { ContType: "ISO" }), more), "LD-ISO");
  assert.equal(B.handlingCodeFor({ CargoKind: "Bulk / aggregate", Direction: "Load" }, more), "LD-AGG");
  const r = B.callCharges(base({ rates: more, call: { ...call, VesselInvoiceRef: "x" }, cargo: [
    { ClientRef: "a", Title: "ABCU 1234567", ...box("Discharge"), Qty: 1, CargoState: "On wharf" }] }));
  assert.equal(r.lines.find(l => l.source === "cargo").amount, 700);
});

test("equipment is charged on clock time even when hour meter readings are entered", () => {
  const r = B.callCharges(base({ call: { ...call, VesselInvoiceRef: "x" }, dockets: [{ ClientRef: "k", Title: "D1", EquipRef: "fork",
    StartAt: "2026-08-22 08:00", EndAt: "2026-08-22 10:00", EngineStart: 100, EngineFinish: 109 }] }));
  assert.equal(r.lines.find(l => l.source === "docket").qty, 2);
});

test("shore ramp charged per hour when the pricebook says so", () => {
  const more = { ...rates, "BERTH-RAMP": { Title: "BERTH-RAMP", Description: "Shore ramp", Unit: "hour", Basis: "hour", Rate: 20, Category: "t" } };
  const r = B.callCharges(base({ rates: more, berth: { BerthType: "Ramp" }, call: { ...call, ATA: "2026-08-22 08:00", ATD: "2026-08-22 18:00" } }));
  const l = r.lines.find(x => x.code === "BERTH-RAMP");
  assert.equal(l.qty, 10); assert.equal(l.amount, 200);
});

test("chargeable cargo moves (QR scans) bill once each to the cargo's consignee", () => {
  const cargo = [{ ClientRef: "x1", Title: "ZZZU 1", ConsigneeRef: "con", CargoKind: "Container", Size: "20", Box: "FCL", CargoState: "Expected" }];
  const moves = [{ ClientRef: "m1", CargoRef: "x1", Move: "Moved", Chargeable: "Yes", RateCode: "WHARF-MIN", MovedAt: "2026-08-29 10:00" },
    { ClientRef: "m2", CargoRef: "x1", Move: "Moved", Chargeable: "No", RateCode: "WHARF-MIN" },
    { ClientRef: "m3", CargoRef: "x1", Move: "Moved", Chargeable: "Yes", RateCode: "WHARF-MIN", InvoiceRef: "i1" }];
  const r = B.callCharges(base({ call: { OwnerRef: "own", VesselInvoiceRef: "done", CargoBillTo: "Consignees" }, cargo, moves }));
  const m = r.lines.filter(l => l.source === "move");
  assert.equal(m.length, 1); assert.equal(m[0].billTo, "con"); assert.deepEqual(m[0].refs, ["m1"]);
  assert.match(m[0].comment, /^Moved ZZZU 1 29\/08\/26/);
});

test("cargo is charged to the shipowner unless the call bills consignees", () => {
  const cargo = [{ ClientRef: "a", Title: "ABCU 1234567", CargoKind: "Container", Size: "20", Box: "FCL", Qty: 1, Direction: "Load", CargoState: "On wharf",
    ConsigneeRef: "con", DateIn: "2026-08-20" }];
  const payers = c => [...new Set(B.callCharges(base({ call: c, cargo })).lines.filter(l => l.source !== "call").map(l => l.billTo))];
  assert.deepEqual(payers({ ...call, VesselInvoiceRef: "x" }), ["own"]);
  assert.deepEqual(payers({ ...call, VesselInvoiceRef: "x", CargoBillTo: "Consignees" }), ["con"]);
  assert.equal(B.cargoPayer({ ConsigneeRef: "" }, { OwnerRef: "own", CargoBillTo: "Consignees" }), "own");   // no consignee: shipowner
});

test("laydown cards: TEU for containers, RT for break bulk, % only with a capacity", () => {
  const items = [{ CargoKind: "Container", Size: "40", Box: "FCL", Qty: 1, DateIn: "2026-08-20" }, { CargoKind: "Container", Size: "20", Box: "MTY", Qty: 2, DateIn: "2026-08-29" },
    { CargoKind: "Breakbulk", Qty: 10, Kg: 20000, DateIn: "2026-08-28" }];
  const s = B.laydownSummary(items, {}, "2026-08-30");
  assert.equal(s.teu, 4); assert.equal(s.units, 3); assert.equal(s.full, 1); assert.equal(s.empty, 2);
  assert.equal(s.rt, 20); assert.equal(s.t, 20); assert.equal(s.pcs, 10); assert.equal(s.pct, null);
  assert.equal(s.late, 1); assert.equal(s.maxDays, 11);
  assert.equal(B.laydownSummary(items, { CapacityTEU: 40 }, "2026-08-30").pct, 10);
  assert.equal(B.laydownSummary(items, { CapacityRT: 50 }, "2026-08-30").pct, 40);
});
