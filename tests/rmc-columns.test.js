// SharePoint column-name translation (made-up column lists).
const test = require("node:test");
const assert = require("node:assert/strict");
const { columnMap } = require("../shared/rmc-import.js");

test("Title keeps its name when the set-up script relabels it", () => {
  const m = columnMap([
    { name: "Title", displayName: "Berth" }, { name: "LinkTitle", displayName: "Berth", readOnly: true },
    { name: "LinkTitleNoMenu", displayName: "Berth", readOnly: true }, { name: "Length", displayName: "Length" }]);
  assert.deepEqual(m, { toSP: {}, fromSP: {} });
});

test("columns SharePoint stored under another name are still translated", () => {
  const m = columnMap([{ name: "Title", displayName: "Area" }, { name: "OData__x004d_3", displayName: "M3" },
    { name: "_UIVersionString", displayName: "Version", readOnly: true }, { name: "DocIcon", displayName: "Type" }]);
  assert.deepEqual(m, { toSP: { M3: "OData__x004d_3" }, fromSP: { OData__x004d_3: "M3", _x004d_3: "M3" } });
});

test("a label that is another column's real name is left alone", () => {
  const m = columnMap([{ name: "Rate", displayName: "Rate" }, { name: "Rate0", displayName: "Rate" }]);
  assert.deepEqual(m.fromSP, {});
});

test("an encoded column name (M3 stored as _x004d_3) is translated, in both spellings", () => {
  const m = columnMap([{ name: "_x004d_3", displayName: "M3" }, { name: "_ModerationStatus", displayName: "Approval Status" },
    { name: "LengthM", displayName: "LengthM" }]);
  assert.deepEqual(m.toSP, { M3: "_x004d_3" });
  assert.deepEqual(m.fromSP, { _x004d_3: "M3", OData__x004d_3: "M3" });
});

test("odataTwin swaps the two spellings and leaves other names alone", () => {
  const { odataTwin } = require("../shared/rmc-import.js");
  assert.equal(odataTwin("_x004d_3"), "OData__x004d_3");
  assert.equal(odataTwin("OData__x004d_3"), "_x004d_3");
  assert.equal(odataTwin("LengthM"), null);
});
