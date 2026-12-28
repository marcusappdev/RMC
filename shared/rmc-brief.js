/* =====================================================================
   RMC Wharf - the daily wharf brief for the team's WhatsApp group
   (no screen code, so it can be tested).

     morningBrief(o)    - "Good morning All, Vessels in port ..." : stationary
                          (laid-up) vessels, vessels in port and what they
                          are doing, vessels expected, wharf ops today and
                          backloads waiting to be collected
     eveningSummary(o)  - "Wharf ops today" : per vessel, what the
                          operational report, tablet and receivals recorded
                          today, and what is planned for tomorrow

     slot(kind, date), pack(...), savedFor(rows, kind, date)
                        - a brief somebody edited by hand, kept in RMC_Settings.
                          One row per kind and weekday (14 rows in all, each
                          written over a week later), so nothing piles up

   The screens shape the input (see briefInput in rmc-ops.js); times are
   local "YYYY-MM-DD HH:MM" text, as everywhere else in the app.

   Load order in the browser: any. In node: require("./rmc-brief.js").
   ===================================================================== */
(function (root) {
  const hh = s => { const m = /(\d{2}):(\d{2})/.exec(String(s || "").slice(10)); return m ? `${m[1]}${m[2]}h` : ""; };
  const dm = s => { const m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? `${m[2]}/${m[1]}` : ""; };
  const day = s => String(s || "").slice(0, 10);
  const ord = d => { const n = +String(d).slice(8, 10), s = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"; return `${String(n).padStart(2, "0")}${s}/${String(d).slice(5, 7)}`; };
  const addDays = (s, n) => { const [y, m, d] = s.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return t.toISOString().slice(0, 10); };
  const loading = p => /load/i.test(p || "") && !/discharge/i.test(p || "");
  const withNote = (s, c) => c.note ? `${s}, ${c.note}` : s;
  const isLayup = c => !!c.layup;

  /* What a vessel in port is doing, in the brief's words */
  function doing(c, date) {
    if (c.atd) return `departed ${day(c.atd) === date ? hh(c.atd) : dm(c.atd) + " " + hh(c.atd)}`;
    const load = loading(c.purpose) || (/load/i.test(c.purpose || "") && !c.dischargeLeft);
    if (c.status === "Working") return /provision/i.test(c.purpose || "") ? "provisioning" : load ? "loading" : "discharging";
    if (c.status === "Completed") return `${load ? "loaded" : /provision/i.test(c.purpose || "") ? "complete" : "discharged"}${c.etd ? ", etd " + (day(c.etd) === date ? hh(c.etd) + " today" : dm(c.etd) + " " + hh(c.etd)) : ""}`;
    if (c.ata && day(c.ata) >= addDays(date, -1)) return `berthed ${hh(c.ata)}${day(c.ata) === date ? "" : " " + dm(c.ata)}`;
    return c.etd ? `etd ${dm(c.etd)} ${hh(c.etd)}` : "tba";
  }

  /* o: { date, calls: [{ name, purpose, status, eta, etd, ata, atd, note, owner, layup, ready: {total, ready, ok, none}, dischargeLeft }],
          backloads: [{ vessel, units, past }], ops: ["..."], greeting } */
  function morningBrief(o) {
    const date = o.date, calls = o.calls || [];
    const since = addDays(date, -1);
    const inPort = calls.filter(c => c.ata && (!c.atd || day(c.atd) >= since));
    const stat = inPort.filter(isLayup), moving = inPort.filter(c => !isLayup(c));
    const expected = calls.filter(c => !c.ata && c.eta && day(c.eta) <= addDays(date, 3) && !isLayup(c)).sort((a, b) => String(a.eta).localeCompare(String(b.eta)));
    const out = [o.greeting || "Good morning All,", "Vessels in port:", ""];
    if (stat.length) { out.push("STATIONERY VESSELS"); stat.forEach(c => out.push(`- ${withNote(c.name, c)}`)); out.push("-------------------------"); }
    if (moving.length) moving.forEach(c => out.push(`- ${withNote(`${c.name}, ${doing(c, date)}`, c)}`));
    else if (!stat.length) out.push("- NIL");
    out.push("", "Vessels expected;");
    if (expected.length) expected.forEach(c => out.push(`- ${withNote(`${c.name}, ${day(c.eta) === date ? "arriving " + hh(c.eta) + " today" : "eta " + dm(c.eta) + " " + hh(c.eta)}${c.purpose ? ", " + c.purpose.toLowerCase() : ""}`, c)}`));
    else out.push("NIL");
    const ops = [];
    for (const c of moving) {
      if (c.atd) continue;
      if (c.dischargeLeft) ops.push(`${c.name}, discharge${c.dischargeLeft > 1 ? ` (${c.dischargeLeft} lines)` : ""}`);
      const r = c.ready || {};
      if (!r.none && r.total) ops.push(r.ok ? `${c.name}, loading${c.owner ? " (" + c.owner + ")" : ""}` : `Cargo receivals for ${c.name}${c.owner ? " (" + c.owner + ")" : ""}, ${r.ready} of ${r.total} in`);
    }
    for (const c of expected.filter(c => day(c.eta) === date)) {
      const r = c.ready || {};
      ops.push(`${c.name} arriving ${hh(c.eta)}`);
      if (!r.none && r.total && !r.ok) ops.push(`Cargo receivals for ${c.name}${c.owner ? " (" + c.owner + ")" : ""}, ${r.ready} of ${r.total} in`);
    }
    for (const b of o.backloads || []) ops.push(`${b.vessel} backload removal from wharf`);
    for (const t of o.ops || []) ops.push(t);
    out.push("", `Wharf Ops ${ord(date)}`);
    if (ops.length) ops.forEach(t => out.push(`- ${t}`)); else out.push("- NIL");
    out.push("", "Backloads:");
    if ((o.backloads || []).length) o.backloads.forEach(b => out.push(`- ${b.vessel}: ${b.units} unit${b.units === 1 ? "" : "s"} to be collected${b.past ? ` (${b.past} past free storage)` : ""}`));
    else out.push("- NIL");
    return out.join("\n");
  }

  /* o: { date, calls: [{ name, ata, atd, events: [{ at, text }], received, loaded, discharged, collected, provisions: ["FW 20,000 L"] }],
          tomorrow: ["..."] } */
  function eveningSummary(o) {
    const date = o.date, out = ["Wharf Ops today;"];
    for (const c of o.calls || []) {
      const bits = [];
      if (day(c.ata) === date) bits.push(`arrived ${hh(c.ata)}`);
      for (const e of c.events || []) bits.push(`${String(e.text || "").replace(/\.$/, "")} ${hh(e.at)}`.trim());
      if (c.discharged) bits.push(`${c.discharged} line${c.discharged === 1 ? "" : "s"} discharged`);
      if (c.received) bits.push(`${c.received} line${c.received === 1 ? "" : "s"} received`);
      if (c.loaded) bits.push(`${c.loaded} line${c.loaded === 1 ? "" : "s"} loaded`);
      if (c.collected) bits.push(`${c.collected} line${c.collected === 1 ? "" : "s"} collected`);
      for (const p of c.provisions || []) bits.push(p);
      if (day(c.atd) === date) bits.push(`departed ${hh(c.atd)}`);
      if (bits.length) out.push(`- ${c.name}: ${bits.join(", ")}`);
    }
    if (out.length === 1) out.push("- No vessel operations recorded today");
    if ((o.tomorrow || []).length) { out.push("", "Tomorrow:"); o.tomorrow.forEach(t => out.push(`- ${t}`)); }
    return out.join("\n");
  }

  /* Edited briefs. slot: the ClientRef of the row, the same on every device */
  const slot = (kind, date) => { const [y, m, d] = date.split("-").map(Number); return `brief-${kind}-${new Date(Date.UTC(y, m - 1, d)).getUTCDay()}`; };
  const pack = (date, text, by, at) => JSON.stringify({ date, text, by, at });
  function unpack(row) { try { const v = JSON.parse(row?.Value || ""); return v && typeof v === "object" ? v : null; } catch { return null; } }
  /* The edited text for this date { date, text, by, at }, or null: never edited, set back to live, or last week's */
  function savedFor(rows, kind, date) {
    const ref = slot(kind, date);
    const v = (rows || []).filter(r => r.ClientRef === ref).map(unpack).filter(Boolean).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
    return v && v.date === date && v.text ? v : null;
  }

  const api = { morningBrief, eveningSummary, doing, slot, pack, unpack, savedFor };
  if (typeof module !== "undefined") module.exports = api; else root.RMCBrief = api;
})(typeof window !== "undefined" ? window : globalThis);
