// Pay hours from timesheets. Names and times are made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../shared/rmc-pay.js");

test("lunch comes off a day shift, not a night shift", () => {
  assert.equal(P.paidMinutes("2026-11-26 08:00", "2026-11-26 17:00") / 60, 8);
  assert.equal(P.paidMinutes("2026-11-26 08:00", "2026-11-26 20:00") / 60, 11);
  assert.equal(P.paidMinutes("2026-11-27 08:00", "2026-11-27 17:30") / 60, 8.5);
  assert.equal(P.paidMinutes("2026-12-02 20:00", "2026-12-03 05:00") / 60, 9);
  assert.equal(P.paidMinutes("2026-12-05 08:00", "2026-12-05 10:00") / 60, 2);
});

test("pay period runs Thursday to Wednesday from the anchor", () => {
  assert.deepEqual(P.periodOf("2026-12-03"), { from: "2026-11-26", to: "2026-12-09" });
  assert.deepEqual(P.periodOf("2026-12-10"), { from: "2026-12-10", to: "2026-12-23" });
  assert.deepEqual(P.periodOf("2026-11-25"), { from: "2026-11-12", to: "2026-11-25" });
  assert.equal(P.weekday("2026-12-09"), 3);   // Wednesday
});

test("ordinary hours up to 8 a day, the rest overtime; double time only when set", () => {
  const rows = [["2026-11-26 08:00", "2026-11-26 20:00"], ["2026-11-27 08:00", "2026-11-27 17:30"], ["2026-12-02 20:00", "2026-12-03 05:00"],
    ["2026-12-03 08:00", "2026-12-03 18:00"], ["2026-12-04 08:00", "2026-12-04 17:00"], ["2026-12-08 08:00", "2026-12-08 17:00"], ["2026-12-09 08:00", "2026-12-09 17:00"]]
    .map(([StartAt, EndAt]) => ({ StartAt, EndAt, task: "Wharf" }));
  const p = P.personDays(rows, "2026-11-26", "2026-12-09");
  assert.deepEqual([p.total, p.ord, p.ot, p.dbl, p.worked], [61.5, 56, 5.5, 0, 7]);   // matches the paper timesheet
  const sun = P.personDays([{ StartAt: "2026-12-06 08:00", EndAt: "2026-12-06 12:00" }], "2026-11-26", "2026-12-09", { DOUBLE_WEEKDAYS: [0] });
  assert.deepEqual([sun.ord, sun.ot, sun.dbl], [0, 0, 4]);
});

test("payroll rows carry hours only, for people with time in the period", () => {
  const r = P.payrollRows([{ name: "A Person", position: "Stevedore", rows: [{ StartAt: "2026-11-26 08:00", EndAt: "2026-11-26 18:00" }] },
    { name: "Nobody", rows: [] }], "2026-11-26", "2026-12-09");
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].no, r[0].ord, r[0].ot], [1, 8, 1]);
});
