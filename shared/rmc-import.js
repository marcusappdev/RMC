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
    const head = text.split(/\r?\n/).slice(0, 30).join("\n");     // title rows above the table may have no separators
    const sep = (head.match(/\t/g) || []).length > (head.match(/,/g) || []).length ? "\t" : ",";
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

  /* A manifest pasted from Excel. Columns are matched by their headings, so the order doesn't
     matter, and title rows above the heading row are skipped. Handles the formats seen so far:
       - RMC's own cargo manifest / loading list: Item, Cargo type (Pallets, 20, 40, BB, Bundles,
         Drums), Qty, Description, Hazardous, Length, Width, Height (m, or mm over 50), M3, Weight (kg)
       - a shipping line's export manifest: Shipper, Consignee, Container / Seal, Cargo description,
         Gross weight (tonnes), Cubic meter, with "8 X 20FT CONTAINERS" / "BREAK BULK" heading rows
     The cargo owner (charged separately) is the consignee, or else the shipper; a blank owner
     carries down from the row above, as these manifests only name it on the first row of a block.
       - a coastal backload list (e.g. converted from a PDF): Consignee, Container Number (as supplied)
         with stray spaces/hyphens ("XHCU- 29 52050"), Container Size (ft), Cargo Description MT / LCL,
         Quantity, Unit (Container, Pallet, Cylinder), Location, Remarks, Verification Note
     Container numbers are checked against the ISO 6346 check digit; a wrong or odd number is kept
     as supplied and flagged in Notes for the office to confirm. */
  const BOX_NO = /\b([A-Z]{4})\s?-?(\d{6,7})\b/;
  const ISO_VAL = (() => { const m = {}; let v = 10; for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") { if (v % 11 === 0) v++; m[ch] = v++; } return m; })();
  function boxCheckOk(no) {            // "ABCU1234567" -> true when the 11th character is the right check digit
    if (!/^[A-Z]{4}\d{7}$/.test(no)) return false;
    let s = 0; for (let i = 0; i < 10; i++) s += (i < 4 ? ISO_VAL[no[i]] : +no[i]) * 2 ** i;
    return (s % 11) % 10 === +no[10];
  }
  const HEAD_WORDS = /^(item|qty|quantity|description|cargo_description|container|weight|gross_weight|consignee|shipper|marks|m3|cubic)/;
  function fromPastedManifest(rows) {
    const hi = Math.max(0, rows.findIndex(r => r.filter(c => HEAD_WORDS.test(String(c).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"))).length >= 3));
    const recs = objects(rows.slice(hi));
    const heads = recs.length ? Object.keys(recs[0]) : [];
    // a short key ("l", "w", "sn") must match the heading exactly, so "l" isn't "line_no" or "location"
    const pick = (r, ...keys) => { for (const k of keys) for (const h in r) if (h === k || (k.length > 2 && h.startsWith(k))) { if (r[h] !== "") return r[h]; } return ""; };
    const m = v => { const x = n(v); return x > 50 ? x / 1000 : x; };           // 1150 mm -> 1.15 m
    // Weight: a heading that says kg is kilograms; "tonne"/"tons" is tonnes; a bare "weight" / "gross weight"
    // is tonnes when no value is over 100 (a shipping line's manifest), else kilograms.
    // A total-weight column ("T. Weight (kg)", "Weight total (kg)") wins over a per-piece one.
    const kgTotHead = heads.find(h => /^(t|total)_weight|weight_total/.test(h) && !/ton/.test(h));
    const kgHead = kgTotHead || heads.find(h => /weight.*kg|^kg/.test(h)), tHead = heads.find(h => /ton/.test(h));
    const perUnit = !kgTotHead && kgHead && /unit|each|per/.test(kgHead);
    const bareW = heads.find(h => /weight/.test(h) && h !== kgHead && h !== tHead);
    const bareIsT = bareW && recs.every(r => n(r[bareW]) <= 100);
    let size = "", mode = "", owner = "";
    const out = [];
    for (const r of recs) {
      const all = Object.values(r).join(" ").toUpperCase();
      // heading rows: "8 X 20FT CONTAINERS", "1 X 40FT CONTAINER", "BREAK BULK"
      const sec = /(\d+)\s*X\s*(10|20|40|45)\s*FT/.exec(all);
      const isHeading = !BOX_NO.test(all) && (sec || /^\W*BREAK\s*BULK\W*$/.test(all.trim()) || /CONTAINER NUMBERS? FOR/.test(all));
      const who = pick(r, "consignee", "shipper", "receiving_company");
      if (who) owner = who;
      if (isHeading) { if (sec) { size = sec[2]; mode = "box"; } else if (/BREAK/.test(all)) mode = "bb"; continue; }
      const type = pick(r, "cargo_type", "type", "status").toUpperCase();
      const desc = pick(r, "cargo_description", "description", "desc", "item_description");
      const boxCol = pick(r, "container_number", "container_no", "container_seal", "container") || "";
      const unit = pick(r, "unit", "uom").toUpperCase();
      // "XHCU- 29 52050" -> XHCU 2952050: squeeze out spaces and hyphens inside the container column
      const squeezed = /^\s*([A-Za-z]{4})[\s\-]*(\d[\d\s\-]{4,12}\d)\s*$/.exec(boxCol);
      const found = (squeezed && [null, squeezed[1].toUpperCase(), squeezed[2].replace(/\D/g, "")])
        || BOX_NO.exec((boxCol + " " + desc + " " + pick(r, "marks")).toUpperCase());
      const boxCheck = !found ? "" : found[2].length !== 7 ? `Check container number ${boxCol.trim()}: ${found[2].length} digits (should be 7)`
        : !boxCheckOk(found[1] + found[2]) ? `Check container number ${boxCol.trim()}: check digit doesn't match` : "";
      const sizeCol = pick(r, "size", "container_size", "uom").toUpperCase();
      const typeSize = /^(10|20|40|45)\b/.exec(type)?.[1] || /(10|20|40|45)\s*(FT|')/.exec(sizeCol)?.[1] || /^(10|20|40|45)$/.exec(sizeCol.trim())?.[1] || "";
      const isBox = !!found || !!typeSize || /\b(FCL|MTY|EMPTY)\b/.test(type) || /^CONTAINERS?$/.test(unit) || (mode === "box" && !!boxCol);
      const qty = n(pick(r, "qty", "quantity")) || 1;
      const L = m(pick(r, "length", "l")), W = m(pick(r, "width", "w")), H = m(pick(r, "height", "h"));
      const kg = (kgHead ? n(r[kgHead]) * (perUnit && !isBox ? qty : 1) : 0) || (tHead ? n(r[tHead]) * 1000 : 0) || (bareW ? n(r[bareW]) * (bareIsT ? 1000 : 1) : 0);
      const m3col = n(pick(r, "total_m3", "cubic", "cbm")) || n(r.m3);
      const m3 = m3col || L * W * H * qty;
      const mk = pick(r, "marks", "item_no", "sn", "item", "bl_no");
      const marks = found ? `${found[1]} ${found[2]}` : (/^\d+$/.test(mk) && desc ? "" : mk);      // a bare line number is not a mark
      // loose cargo described only by a code ("MT" pallets): name it by its unit, "Pallet (MT)"
      const bare = /^(MT|MTY|EMPTY|LCL|FCL)$/i.test(desc.trim());
      const text = (bare && !isBox && unit ? unit.charAt(0) + unit.slice(1).toLowerCase() + " (" + desc.trim() + ")" : desc) || (found ? "" : boxCol);
      if (!marks && !text) continue;
      if (/^TOTALS?\b/.test(all.trim()) || /\bTOTALS?\b/.test(String(marks).toUpperCase())) continue;
      if (!found && Object.values(r).filter(v => v !== "").length <= 1) continue;       // a note under the table
      const vehicle = /\b(TRUCK|EXCAVATOR|DOZER|GRADER|LOADER|FORKLIFT|TELEHANDLER|ROLLER|TRACTOR|VEHICLE|UTE|LAND ?CRUISER)\b/.test((text + " " + type).toUpperCase());
      out.push({
        Title: String(marks || text).slice(0, 255), Description: found && desc ? desc : text,
        CargoKind: isBox ? "Container" : vehicle ? "Machinery" : "Breakbulk",
        Size: isBox ? ({ "40": "40", "45": "40", "10": "10" }[typeSize || size] || "20") : "",
        Box: isBox ? (/\b(MTY?|EMPTY)\b/.test(type + " " + desc.toUpperCase()) ? "MTY" : "FCL") : "",
        Qty: isBox ? 1 : qty, LengthM: L, WidthM: W, HeightM: H, M3: r3(m3), Kg: Math.round(kg), RT: r3(Math.max(m3, kg / 1000)),
        DG: /^y/i.test(pick(r, "hazardous", "cargo_hazardous", "dg")) ? "Yes" : "No",
        ConsigneeName: owner,
        Notes: [boxCheck, pick(r, "supplier") && "Supplier: " + pick(r, "supplier"), pick(r, "location") && "From: " + pick(r, "location"),
          pick(r, "comments", "remark"), pick(r, "verification"), /^y/i.test(pick(r, "can_the", "top_loaded")) ? "Can be top loaded" : ""].filter(Boolean).join(" | "),
        Source: "Pasted manifest"
      });
    }
    return out;
  }

  /* Private pricebook CSV: Code, Category, Description, Unit, Basis, Rate, Owner, Notes, SortOrder */
  function ratesFromCSV(rows) {
    return objects(rows).filter(r => r.code).map(r => ({
      Title: r.code.toUpperCase(), Category: r.category || "", Description: r.description || r.code, Unit: r.unit || "",
      Basis: r.basis || "each", Rate: r.rate === "" ? null : n(r.rate), Owner: r.owner || "RMC", Notes: r.notes || "",
      SortOrder: n(r.sortorder || r.sort_order) || 0, Active: "Yes"
    }));
  }

  /* SharePoint column names -> the app's names. The set-up script names some columns in a way
     SharePoint stores under another internal name (M3 -> OData__x004d_3 and so on), so the app
     translates those. SharePoint's own columns are never translated: the script relabels Title
     ("Name", "Berth", "Area"...), and translating Title away left berth, client and laydown names
     blank. A label that is another column's real name is skipped too, so nothing is overwritten. */
  const SP_OWN = new Set(["Title", "LinkTitle", "LinkTitleNoMenu", "ID", "Created", "Modified", "Author", "Editor",
    "ContentType", "Attachments", "Edit", "DocIcon", "ItemChildCount", "FolderChildCount", "AppAuthor", "AppEditor", "ComplianceAssetId"]);
  /* _x004d_3 <-> OData__x004d_3: the two spellings SharePoint uses for an encoded column name. */
  function odataTwin(name) {
    if (/^OData__x[0-9a-f]{4}_/i.test(name)) return name.slice(6);
    if (/^_x[0-9a-f]{4}_/i.test(name)) return "OData_" + name;
    return null;
  }
  function columnMap(columns) {
    const toSP = {}, fromSP = {}, names = new Set((columns || []).map(c => c && c.name));
    for (const c of columns || []) {
      if (!c || !c.name || !c.displayName || c.name === c.displayName) continue;
      // A leading "_" marks SharePoint's own hidden columns, except an encoded name (_x004d_3 is M3).
      if (SP_OWN.has(c.name) || (c.name.startsWith("_") && !/^_x[0-9a-f]{4}_/i.test(c.name)) || c.readOnly) continue;
      if (!/^[A-Za-z][A-Za-z0-9]*$/.test(c.displayName) || names.has(c.displayName)) continue;
      toSP[c.displayName] = c.name; fromSP[c.name] = c.displayName;
      // Items can come back keyed with the OData form of an encoded name, or the other way round.
      const other = odataTwin(c.name); if (other) fromSP[other] = c.displayName;
    }
    return { toSP, fromSP };
  }

  /* Move every YYYY-MM-DD date found in a text value by `days` (times of day stay as they are).
     Used to bring sample data up to today's date when it is loaded. */
  function shiftDates(value, days) {
    if (typeof value !== "string" || !days) return value;
    return value.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => {
      const t = new Date(Date.UTC(+y, +mo - 1, +d));
      if (t.getUTCFullYear() !== +y || t.getUTCMonth() !== +mo - 1 || t.getUTCDate() !== +d) return m;   // not a real date
      t.setUTCDate(t.getUTCDate() + days);
      return t.toISOString().slice(0, 10);
    });
  }
  function daysBetween(from, to) {
    const a = Date.parse(String(from).slice(0, 10) + "T00:00:00Z"), b = Date.parse(String(to).slice(0, 10) + "T00:00:00Z");
    return isNaN(a) || isNaN(b) ? 0 : Math.round((b - a) / 86400000);
  }

  const api = { parseCSV, objects, fromCargoMeasure, fromPastedManifest, ratesFromCSV, columnMap, odataTwin, shiftDates, daysBetween };
  if (typeof module !== "undefined") module.exports = api; else root.RMCImport = api;
})(typeof window !== "undefined" ? window : globalThis);
