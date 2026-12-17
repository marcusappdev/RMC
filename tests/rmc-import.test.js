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

// Shapes of real manifests, with made-up names and numbers
test("shipping line export manifest: heading rows, owner carried down, weight in tonnes", () => {
  const T = "\t";
  const rows = I.parseCSV([
    "ACME SHIPPING LTD", "EXPORT CARGO MANIFEST",
    ["Item", "BL No.", "Shipper", "Consignee", "Container/ Seal", "Supplier", "Cargo Description", "Gross Weight", "Cubic Meter", "Remark"].join(T),
    ["1", "", "Alpha Builders", "Alpha Builders", "", "", "2 X 20FT CONTAINERS", "", "", ""].join(T),
    ["", "", "", "", "ABCU 1234567", "Cement Co", "CEMENT", "30", "30", ""].join(T),
    ["", "", "", "", "ABCU 7654321", "Steel Co", "FC STEEL", "22", "22", ""].join(T),
    ["", "", "", "", "", "", "1 X 40FT CONTAINER", "", "", ""].join(T),
    ["", "", "", "", "XYZU 1111111", "", "FRAMES", "30", "30", ""].join(T),
    ["", "", "", "", "", "", "BREAK BULK", "", "", ""].join(T),
    ["", "", "Beta Fuel Ltd", "", "", "", "27 X FULL FUEL DRUMS", "5.4", "5.4", ""].join(T),
    ["", "", "Alpha Builders", "", "", "", "3TON ISUZU DUMP TRUCK", "3", "3", ""].join(T),
    ["", "", "", "", "", "", "", "TOTAL 90.4", "", ""].join(T)].join("\n"));
  const x = I.fromPastedManifest(rows);
  assert.equal(x.length, 5);
  assert.deepEqual(x.slice(0, 3).map(l => [l.Title, l.CargoKind, l.Size, l.Kg, l.ConsigneeName]),
    [["ABCU 1234567", "Container", "20", 30000, "Alpha Builders"], ["ABCU 7654321", "Container", "20", 22000, "Alpha Builders"], ["XYZU 1111111", "Container", "40", 30000, "Alpha Builders"]]);
  assert.equal(x[3].CargoKind, "Breakbulk"); assert.equal(x[3].ConsigneeName, "Beta Fuel Ltd"); assert.equal(x[3].Kg, 5400);
  assert.equal(x[4].CargoKind, "Machinery"); assert.equal(x[4].ConsigneeName, "Alpha Builders");
});

test("RMC loading list: cargo type 20 / 40 is the container size, number in the description, kg column", () => {
  const T = "\t";
  const rows = I.parseCSV([
    "CARGO MANIFEST",
    ["Item", "Cargo type", "Qty", "Description", "Hazardous (y/n)", "UOM", "Length", "Width", "Height", "M3", "Total M3", "Weight (kg)", "T. Weight (tonne)", "Can the cargo be top loaded", "Comments"].join(T),
    ["1", "Pallets", "10", "SAND BAGS", "N", "KG", "", "", "", "0", "0", "20000", "20", "Y", "Client A"].join(T),
    ["4", "20", "1", "ABCU 2019674", "N", "KG", "", "", "", "0", "0", "30000", "30", "N", "CEMENT"].join(T),
    ["10", "40", "1", "XYZU 7027833", "N", "KG", "", "", "", "0", "0", "30000", "30", "N", "FRAMES"].join(T),
    ["18", "DRUMS", "27", "FUEL DRUMS", "Y", "KG", "", "", "", "0", "0", "5400", "5", "N", "Fuel Co"].join(T),
    ["25", "BUNDLES", "50", "SHS Galvanised", "N", "KG", "8.00", "", "", "0", "0", "30000", "30", "N", "Steel Co"].join(T),
    ["TOTAL", "", "196", "", "", "", "", "", "", "", "0", "115400", "115", "", ""].join(T)].join("\n"));
  const x = I.fromPastedManifest(rows);
  assert.equal(x.length, 5);
  assert.deepEqual([x[1].Title, x[1].CargoKind, x[1].Size, x[1].Kg], ["ABCU 2019674", "Container", "20", 30000]);
  assert.equal(x[2].Size, "40");
  assert.equal(x[0].CargoKind, "Breakbulk"); assert.equal(x[0].RT, 20); assert.match(x[0].Notes, /top loaded/);
  assert.equal(x[3].DG, "Yes"); assert.equal(x[3].Qty, 27);
});

test("pasted manifest: partner layout with per-line totals, hazardous y/n and notes under the table", () => {
  const T = "\t", rows = I.parseCSV([
    "CARGO MANIFEST - PARTNERS", ["Voyage No:", "", "", "001N"].join(T),
    ["Item", '"Cargo type\ne.g LCL"', "Qty", "Description", '"Cargo Hazardous\n(y/n)"', "UOM", "Length", "Width", "Height", "M3", "Total M3", "Weight (kg)", "T. Weight (kg)"].join(T),
    ["1", "FCL", "1", "Hub orders - ABCU 1234567", "n", "40ft", "12.19", "2.44", "2.59", "77.04", "77.04", "6500", "6500"].join(T),
    ["2", "Breakbulk", "25", "200L Fuel Drums", "y", "Drum", "0.59", "0.59", "0.87", "0.303", "7.57", "200", "5000"].join(T),
    ["3", "TEU", "1", "WXYZ 7654321 - EMPTY", "n", "20ft", "6.1", "2.44", "2.59", "38.5", "38.5", "2200", "2200"].join(T),
    ["4", "Breakbulk", "1", "Telehandler", "n", "Unit", "4.99", "2.23", "2.49", "27.7", "27.7", "4000", "4000"].join(T),
    ["", "", "", "", "", "", "", "", "", "TOTALS", "150.8", "", "17700"].join(T),
    "Notes", "Leg cancelled due to low water"].join("\n"));
  const L = I.fromPastedManifest(rows);
  assert.equal(L.length, 4);
  assert.deepEqual(L.map(l => l.Title), ["ABCU 1234567", "200L Fuel Drums", "WXYZ 7654321", "Telehandler"]);
  assert.equal(L[1].DG, "Yes"); assert.equal(L[1].Kg, 5000); assert.equal(L[1].M3, 7.57);
  assert.equal(L[2].Box, "MTY"); assert.equal(L[0].Size, "40");
  assert.equal(L[3].CargoKind, "Machinery");
});

test("a backload list with untidy container numbers, MT / LCL and loose units", () => {
  const rows = I.parseCSV('"Line No","Consignee","Container Number (as supplied)","Container Size (ft)","Cargo Description","Quantity","Unit","Location","Remarks","Verification Note"\n' +
    '1,"Alpha Ltd","CSQU- 305 4383",20,"MT",1,"Container","Kikori","Discharge at wharf",""\n' +
    '2,"Alpha Ltd","CSQU-305438 4",20,"LCL",1,"Container","Kikori","",""\n' +
    '3,"Beta Ltd","ABCU- 123 45678",10,"MT",1,"Container","Baimuru","","Verify number"\n' +
    '4,"Gamma Ltd","",,"MT",4,"Pallet","Kikori","",""');
  const L = I.fromPastedManifest(rows);
  assert.deepEqual(L.map(l => l.Title), ["CSQU 3054383", "CSQU 3054384", "ABCU 12345678", "Pallet (MT)"]);
  assert.deepEqual(L.map(l => l.CargoKind), ["Container", "Container", "Container", "Breakbulk"]);
  assert.deepEqual(L.map(l => l.Box), ["MTY", "FCL", "MTY", ""]);
  assert.equal(L[2].Size, "10"); assert.equal(L[3].Qty, 4); assert.equal(L[3].M3, 0);
  assert.doesNotMatch(L[0].Notes, /Check container/); assert.match(L[0].Notes, /From: Kikori/);
  assert.match(L[1].Notes, /check digit/); assert.match(L[2].Notes, /8 digits/); assert.match(L[2].Notes, /Verify number/);
  assert.equal(L[3].ConsigneeName, "Gamma Ltd");
});
