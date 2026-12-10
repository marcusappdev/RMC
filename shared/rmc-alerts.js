/* =====================================================================
   RMC Wharf - in-app alerts: the rules (no screen code, so they can be
   tested). The screens are in rmc-ops.js ("In-app alerts").

   An alert is a row in the RMC_Alerts list: Kind, Level, Title / Body (the
   message), ForRoles ("Office,LoadMaster") or ForUser (an email), Link (a
   page in the app), CallRef, DedupKey, RaisedBy / RaisedAt, AckBy / AckAt.
   It shows as a banner at the top of every page, for everyone it is meant
   for, until someone clears it; the bell keeps the history.

     visible(a, user, role)    - is this alert meant for me?
     openFor(rows, user, role) - my alerts not cleared yet, newest first
     exists(rows, key)         - raised before (same DedupKey)? then not again
     changes(kind, old, row, ctx) - alerts from one save: arrived, ramped /
                                 shifted, departed, chargeable delay, standby,
                                 breakdown / defect, cargo fault
     conditions(calls, now)    - alerts from the state of the calls: cut-off
                                 passed with cargo to come, ready to load,
                                 sailed with load cargo left, past free
                                 storage, checklist items due

   Load order in the browser: any. In node: require("./rmc-alerts.js").
   ===================================================================== */
(function (root) {
  const list = v => String(v || "").split(/[,;]/).map(s => s.trim()).filter(Boolean);
  const num = v => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : 0; };
  const hm = s => String(s || "").slice(11, 16).replace(":", "") + (String(s || "").length > 11 ? "h" : "");
  const dmy = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? `${m[3]}/${m[2]}` : ""; };
  const when = s => `${dmy(s)} ${hm(s)}`.trim();

  function visible(a, user, role) {
    const u = String(user || "").toLowerCase();
    if (a.ForUser) return String(a.ForUser).toLowerCase() === u;
    const roles = list(a.ForRoles);
    return !roles.length || roles.includes(role);
  }
  const openFor = (rows, user, role) => (rows || []).filter(a => !a.AckAt && visible(a, user, role))
    .sort((a, b) => String(b.RaisedAt || "").localeCompare(String(a.RaisedAt || "")));
  const exists = (rows, key) => !!key && (rows || []).some(a => a.DedupKey === key);

  /* ctx: { call(ref) -> "S26-05 MV Feng Shun", equip(ref) -> name } */
  function changes(kind, old, row, ctx = {}) {
    old = old || {}; const out = [], ref = row.ClientRef, isNew = !old.ClientRef;
    const call = r => (ctx.call ? ctx.call(r) : "") || "A vessel";
    if (kind === "calls") {
      if (!old.ATA && row.ATA) out.push({ kind: "arrived", text: `${call(ref)} arrived alongside ${when(row.ATA)}`, key: `arr:${ref}`, callRef: ref, link: `#/call/${ref}` });
      if (!old.ATD && row.ATD) out.push({ kind: "departed", text: `${call(ref)} departed ${when(row.ATD)}`, key: `dep:${ref}`, callRef: ref, link: `#/call/${ref}` });
    }
    if (kind === "events") {
      if (isNew && row.Kind === "Berth shift") out.push({ kind: "shifted", text: `${call(row.CallRef)}: ${row.Title || "berth shift"} ${when(row.EventAt)}`, key: `ev:${ref}`, callRef: row.CallRef, link: `#/call/${row.CallRef}/vor` });
      if (row.Kind === "Delay" && row.Chargeable === "Yes" && old.Chargeable !== "Yes")
        out.push({ kind: "delay", text: `${call(row.CallRef)}: chargeable delay logged${row.Title ? " - " + row.Title : ""} (from ${when(row.EventAt)})`, key: `delay:${ref}`, callRef: row.CallRef, link: `#/call/${row.CallRef}/vor` });
    }
    if (kind === "dockets") {
      const eq = (ctx.equip ? ctx.equip(row.EquipRef || old.EquipRef) : "") || "Machine";
      if (isNew && row.Standby === "Yes") out.push({ kind: "delay", text: `${eq} started on standby for ${call(row.CallRef)} ${when(row.StartAt)}`, key: `sb:${ref}`, callRef: row.CallRef, link: `#/call/${row.CallRef}/dockets` });
      // a defect found on a docket is put on the machine (DefectOpen), which raises its own alert
      if (num(row.BreakdownHours) > 0 && !(num(old.BreakdownHours) > 0)) out.push({ kind: "breakdown", text: `${eq}: breakdown (${num(row.BreakdownHours)} h down)${row.CallRef ? " on " + call(row.CallRef) : ""}`,
        key: `bd:${ref}:${num(row.BreakdownHours)}`, callRef: row.CallRef || "", link: `#/docket/${ref}` });
    }
    if (kind === "equipment" && row.DefectOpen && row.DefectOpen !== old.DefectOpen)
      out.push({ kind: "breakdown", text: `${(ctx.equip ? ctx.equip(ref) : "") || row.Title || old.Title || "Machine"}: defect - ${row.DefectOpen}${row.OutOfService === "Yes" ? " (out of service)" : ""}`,
        key: `def:${ref}:${row.DefectAt || row.DefectOpen}`, link: `#/q/e/${ref}` });
    if (kind === "cargo" && row.Fault && row.Fault !== old.Fault) {
      const cr = row.CallRef || old.CallRef;
      out.push({ kind: "fault", text: `${row.Title || old.Title || "Cargo"}: ${row.Fault}${cr ? " (" + call(cr) + ")" : ""}`, key: `fault:${ref}:${row.Fault}`, callRef: cr || "", link: cr ? `#/call/${cr}/manifest` : "#/cargo" });
    }
    return out;
  }

  /* calls: [{ ref, name, open, cutoff, ready: { total, ready, ok, none, loaded, outstanding: [{Title}] }, left: [titles], pastFree, due: [labels] }] */
  function conditions(calls, now) {
    const out = [];
    for (const c of calls || []) {
      const r = c.ready || {};
      if (c.open && c.cutoff && now >= c.cutoff && !r.none && !r.ok)
        out.push({ kind: "cutoff", text: `${c.name}: cut-off ${when(c.cutoff)} has passed with ${r.outstanding.length} load unit${r.outstanding.length === 1 ? "" : "s"} still to come (${r.outstanding.map(x => x.Title).join(", ")})`,
          key: `cutoff:${c.ref}:${c.cutoff}`, callRef: c.ref, link: `#/call/${c.ref}/manifest` });
      if (c.open && r.ok && !r.loaded)
        out.push({ kind: "ready", text: `${c.name}: all ${r.total} load unit${r.total === 1 ? " is" : "s are"} at the wharf - ready to load`, key: `ready:${c.ref}`, callRef: c.ref, link: `#/call/${c.ref}/manifest` });
      if ((c.left || []).length)
        out.push({ kind: "shortship", text: `${c.name} sailed with ${c.left.length} load unit${c.left.length === 1 ? "" : "s"} still on the wharf: ${c.left.join(", ")}`, key: `ship:${c.ref}`, callRef: c.ref, link: `#/call/${c.ref}/manifest` });
      if (c.pastFree > 0)
        out.push({ kind: "storage", text: `${c.name}: ${c.pastFree} cargo line${c.pastFree === 1 ? " is" : "s are"} past the free storage days`, key: `storage:${c.ref}:${c.pastFree}`, callRef: c.ref, link: `#/call/${c.ref}/manifest` });
      if ((c.due || []).length)
        out.push({ kind: "checklist", text: `${c.name}: still to do - ${c.due.join(", ")}`, key: `check:${c.ref}:${c.due.join("|")}`, callRef: c.ref, link: `#/call/${c.ref}` });
    }
    return out;
  }

  const api = { visible, openFor, exists, changes, conditions };
  if (typeof module !== "undefined") module.exports = api; else root.RMCAlerts = api;
})(typeof window !== "undefined" ? window : globalThis);
