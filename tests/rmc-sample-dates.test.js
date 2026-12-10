const test = require("node:test");
const assert = require("node:assert");
const { shiftDates, daysBetween } = require("../shared/rmc-import.js");

test("dates move by whole days, times stay", () => {
  assert.equal(shiftDates("2026-12-09", 3), "2026-12-12");
  assert.equal(shiftDates("2026-12-30 14:30", 5), "2027-01-04 14:30");
  assert.equal(shiftDates("2026-03-01", -1), "2026-02-28");
});

test("dates inside longer text and JSON text are moved too", () => {
  assert.equal(shiftDates('[{"item":"Pilot","at":"2026-12-01 08:00"}]', 10), '[{"item":"Pilot","at":"2026-12-11 08:00"}]');
  assert.equal(shiftDates("In 2026-11-02, out 2026-11-05", 7), "In 2026-11-09, out 2026-11-12");
});

test("other values are left alone", () => {
  assert.equal(shiftDates("Test Vessel V12", 4), "Test Vessel V12");
  assert.equal(shiftDates("9999-99-99", 4), "9999-99-99");
  assert.equal(shiftDates(42, 4), 42);
  assert.equal(shiftDates("2026-12-09", 0), "2026-12-09");
});

test("days between two dates", () => {
  assert.equal(daysBetween("2026-12-09", "2026-12-20"), 11);
  assert.equal(daysBetween("2026-12-09", "2026-12-01"), -8);
  assert.equal(daysBetween("2026-12-31", "2027-01-01 09:00"), 1);
  assert.equal(daysBetween("", "2026-12-01"), 0);
});
