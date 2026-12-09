const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../shared/rmc-import.js");

test("CSV with quotes, commas and new lines", () => {
  const rows = I.parseCSV('a,b,c\r\n1,"x, y","say ""hi"""\n2,,"two\nlines"\n');
  assert.deepEqual(rows, [["a", "b", "c"], ["1", "x, y", 'say "hi"'], ["2", "", "two\nlines"]]);
});

test("tab-separated text pasted from Excel", () => {
  assert.deepEqual(I.parseCSV("a\tb\n1\t2"), [["a", "b"], ["1", "2"]]);
});

test("Cargo Measure CSV becomes manifest lines with m3, freight tonnes, photo and GPS", () => {
  const csv = "id,timestamp,record_ref,item,marks,length_m,width_m,height_m,qty,m3_each,m3_total,kg_each,tonnes_total,freight_tonnes,fits_20ft,method,latitude,longitude,gps_accuracy_m,photo_file,notes\n" +
    "r1,2026-12-09T10:00:00+10:00,CALL-0007,Water tank,WT-1,2.35,2.5,2.3,2,13.513,27.025,1400,2.8,27.025,no,ar-depth,-9.47,147.15,4,photos/r1.jpg,pallet";
  const [x] = I.fromCargoMeasure(I.parseCSV(csv));
  assert.equal(x.Title, "WT-1"); assert.equal(x.Qty, 2); assert.equal(x.M3, 27.025); assert.equal(x.Kg, 2800); assert.equal(x.RT, 27.025);
  assert.equal(x.RecordRef, "CALL-0007"); assert.equal(x.PhotoFile, "photos/r1.jpg"); assert.equal(x.Lat, "-9.47"); assert.match(x.Source, /ar-depth/);
});

test("web prototype tally records are taken too", () => {
  const [x] = I.fromCargoMeasure([{ item: "Crate", l: 1, w: 1, h: 2, qty: 3, kg: 500, m3: 6, rt: 6, method: "manual", ts: 1765238400000 }]);
  assert.equal(x.M3, 6); assert.equal(x.Kg, 1500); assert.equal(x.RT, 6);
});

test("a pasted manifest: containers and breakbulk with mm dimensions", () => {
  const rows = I.parseCSV("Item\tCargo type\tQty\tDescription\tUOM\tLength\tWidth\tHeight\tT. Weight (kg)\tConsignee\n" +
    "GLDU 9767463\tFCL\t1\tBuilding materials\t20 FT\t\t\t\t15000\tSDP\n" +
    "BB1\tBB\t48\tBuilders mix\tEACH\t1150\t1150\t1200\t96000\tSDP");
  const [a, b] = I.fromPastedManifest(rows);
  assert.equal(a.CargoKind, "Container"); assert.equal(a.Size, "20"); assert.equal(a.Box, "FCL"); assert.equal(a.Kg, 15000);
  assert.equal(b.CargoKind, "Breakbulk"); assert.equal(b.M3, 76.176); assert.equal(b.RT, 96); assert.equal(b.ConsigneeName, "SDP");
});

test("pricebook CSV -> rate rows; blank rate = POA", () => {
  const r = I.ratesFromCSV(I.parseCSV("Code,Category,Description,Unit,Basis,Rate,Owner,Notes,SortOrder\nld-bb,L,Breakbulk,R/T,rt,1.50,RMC,,3\nX,L,Quote,each,each,,RMC,,4"));
  assert.equal(r[0].Title, "LD-BB"); assert.equal(r[0].Rate, 1.5); assert.equal(r[1].Rate, null);
});
