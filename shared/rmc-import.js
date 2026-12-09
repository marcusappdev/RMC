/* =====================================================================
   RMC Wharf - reading files into the app (no screen code, so it can be tested).

     parseCSV(text)            - CSV (or tab-separated text pasted from Excel)
     fromCargoMeasure(rows)    - the RMC Cargo Measure phone app's CSV export
                                 (and the web prototype's "tally" records)
                                 -> manifest lines with m3, freight tonnes,
                                    photo name and GPS
     fromPastedManifest(rows)  - a client's manifest pasted from Excel
     ratesFromCSV(rows)        - the private pricebook CSV -> RMC_Rates rows
   ===================================================================== */
(function (root) {
  function parseCSV(text) {
    text = String(text || "").replace(/^﻿/, "");
    const first = text.split(/\r?\n/, 1)[0] || "";
    const sep = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? "\t" : ",";
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"' && cell === "") q = true;
      else if (ch === sep) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ""));
  }
  /* Rows -> objects keyed by the header row (lower case, spaces as _) */
  function objects(rows) {
    if (!rows.length) return [];
    const head = rows[0].map(h => String(h).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
    return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? "").trim()])));
  }
  const n = v => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return isFinite(x) ? x : 0; };
  const r3 = x => Math.round(x * 1000) / 1000;

  /* RMC Cargo Measure CSV columns (see the app's README):
       id, timestamp, record_ref, item, marks, length_m, width_m, height_m, qty, m3_each, m3_total,
       kg_each, tonnes_total, freight_tonnes, fits_20ft, method, latitude, longitude, gps_accuracy_m,
       photo_file, notes
     Also takes the web prototype's tally records: item, l, w, h, qty, kg, m3, rt, method, photo, ts.
     Dimensions are per piece in metres; weight per piece in kg. */
  function fromCargoMeasure(input) {
    const recs = Array.isArray(input) && input.length && !Array.isArray(input[0]) ? input : objects(input);
    return recs.map(r => {
      const qty = n(r.qty) || 1;
      const L = n(r.length_m ?? r.l), W = n(r.width_m ?? r.w), H = n(r.height_m ?? r.h);
      const m3 = n(r.m3_total) || (n(r.m3_each) ? n(r.m3_each) * qty : 0) || (r.m3 != null && r.l == null ? n(r.m3) : 0) || L * W * H * qty;
      const kgEach = n(r.kg_each ?? r.kg);
      const kg = n(r.tonnes_total) ? n(r.tonnes_total) * 1000 : kgEach * qty;
      const rt = n(r.freight_tonnes ?? r.rt) || Math.max(m3, kg / 1000);
      const ts = r.timestamp || (r.ts ? new Date(n(r.ts)).toISOString() : "");
      return {
        Title: r.marks || r.item || "Measured cargo",
        Description: r.item || "",
        CargoKind: "Breakbulk",
        Qty: qty, LengthM: L, WidthM: W, HeightM: H,
        M3: r3(m3), Kg: Math.round(kg), RT: r3(rt),
        Source: "Cargo Measure (" + (r.method || "manual") + ")",
        MeasureRef: r.id || (r.ts ? "tally-" + r.ts : ""),
        RecordRef: r.record_ref || "",
        MeasuredAt: ts,
        PhotoFile: r.photo_file || "",
        Lat: r.latitude || "", Lng: r.longitude || "", GpsAccuracy: r.gps_accuracy_m || "",
        Notes: [r.notes, r.fits_20ft ? "Fits 20ft: " + r.fits_20ft : ""].filter(Boolean).join(" | ")
      };
    }).filter(x => x.M3 > 0 || x.Kg > 0 || x.Title);
  }

  /* A client's manifest pasted from Excel. Columns are matched by their heading, so the
     order doesn't matter: Marks / Container no, Description, Type (FCL / MTY / BB),
     Size (20 FT), Qty, Length, Width, Height (m, or mm when over 50), M3, Weight (kg),
     Tonnes, Consignee, DG / Hazardous. */
  function fromPastedManifest(rows) {
    const recs = objects(rows);
    const pick = (r, ...keys) => { for (const k of keys) for (const h in r) if (h === k || h.startsWith(k)) { if (r[h] !== "") return r[h]; } return ""; };
    const m = v => { const x = n(v); return x > 50 ? x / 1000 : x; };           // 1150 mm -> 1.15 m
    return recs.map(r => {
      const marks = pick(r, "container_number", "container_no", "container", "marks", "item_no", "sn", "item");
      const type = pick(r, "cargo_type", "type", "status").toUpperCase();
      const size = pick(r, "size", "uom").replace(/\D/g, "");
      const isBox = /FCL|MTY|EMPTY|GP|HC/.test(type) || /^[A-Z]{4}\s?-?\d{6,7}$/.test(marks.toUpperCase());
      const qty = n(pick(r, "qty", "quantity")) || 1;
      const L = m(pick(r, "length", "l")), W = m(pick(r, "width", "w")), H = m(pick(r, "height", "h"));
      const kgCol = n(pick(r, "t_weight_kg", "total_weight", "weight_kg", "weight", "kg"));
      const t = n(pick(r, "weight_tons", "tonnes", "tons"));
      const kg = kgCol || t * 1000;
      const m3 = n(pick(r, "total_m3", "m3", "cbm")) || L * W * H * qty;
      return {
        Title: marks, Description: pick(r, "description", "desc", "item_description"),
        CargoKind: isBox ? "Container" : "Breakbulk",
        Size: isBox ? (size === "40" ? "40" : size === "10" ? "10" : "20") : "",
        Box: isBox ? (/MTY|EMPTY/.test(type) ? "MTY" : "FCL") : "",
        Qty: qty, LengthM: L, WidthM: W, HeightM: H, M3: r3(m3), Kg: Math.round(kg), RT: r3(Math.max(m3, kg / 1000)),
        DG: /^y/i.test(pick(r, "hazardous", "dg")) ? "Yes" : "No",
        ConsigneeName: pick(r, "consignee", "receiving_company"),
        Source: "Pasted manifest"
      };
    }).filter(x => x.Title || x.Description);
  }

  /* Private pricebook CSV: Code, Category, Description, Unit, Basis, Rate, Owner, Notes, SortOrder */
  function ratesFromCSV(rows) {
    return objects(rows).filter(r => r.code).map(r => ({
      Title: r.code.toUpperCase(), Category: r.category || "", Description: r.description || r.code, Unit: r.unit || "",
      Basis: r.basis || "each", Rate: r.rate === "" ? null : n(r.rate), Owner: r.owner || "RMC", Notes: r.notes || "",
      SortOrder: n(r.sortorder || r.sort_order) || 0, Active: "Yes"
    }));
  }

  const api = { parseCSV, objects, fromCargoMeasure, fromPastedManifest, ratesFromCSV };
  if (typeof module !== "undefined") module.exports = api; else root.RMCImport = api;
})(typeof window !== "undefined" ? window : globalThis);
