/* =====================================================================
   RMC Wharf - cargo status for the shipping line's chat group, and the
   "all cargo at the wharf before loading" check (no screen code, so it
   can be tested).

     readiness(rows)       - load-side cargo of a call: how many units are
                             at the wharf (or already loaded), what is
                             still to come, and whether loading can start
     lineStatus(x, o)      - one cargo line: icon and words, e.g.
                             "short-shipped ex VC26-009 Woodlark, at wharf"
     statusText(call, rows, o) - the whole list as WhatsApp text, grouped
                             by consignee, like the "container at Kennedy
                             wharf" lists sent to the group by hand

   Load side = Direction "Load" or "Backload". A line counts as at the
   wharf once it has a "DateIn" and has not left. Part-received break bulk
   (fewer pieces received than the manifest) is not ready.

   Load order in the browser: after rmc-billing.js. In node:
   require("./rmc-status.js").
   ===================================================================== */
(function (root) {
  const num = v => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : 0; };
  const LOAD_DIRS = ["Load", "Backload"];
  const isLoadSide = x => LOAD_DIRS.includes(x.Direction);
  const isLoaded = x => x.CargoState === "Loaded";
  const isGone = x => ["Loaded", "Collected"].includes(x.CargoState) || !!x.DateOut;
  const atWharf = x => !!x.DateIn && !isGone(x);
  const pieces = x => num(x.Qty) || 1;
  const partReceived = x => atWharf(x) && x.ReceivedQty != null && x.ReceivedQty !== "" && num(x.ReceivedQty) < pieces(x);
  const isReady = x => isLoaded(x) || (atWharf(x) && !partReceived(x));

  function readiness(rows) {
    const load = (rows || []).filter(isLoadSide);
    const ready = load.filter(isReady), outstanding = load.filter(x => !isReady(x));
    return { total: load.length, ready: ready.length, loaded: load.filter(isLoaded).length, outstanding,
      ok: load.length > 0 && outstanding.length === 0, none: load.length === 0 };
  }

  /* o.shortFrom(x) -> name of the call it was short-shipped from; o.vessel -> this call's vessel name */
  function lineStatus(x, o = {}) {
    const from = x.ShortShipFrom || (o.shortFrom ? o.shortFrom(x) : "");
    if (x.CargoState === "Loaded") return { icon: "🚢", text: "loaded", ready: true };
    if (x.CargoState === "Collected" || (x.DateOut && x.Direction === "Discharge")) return { icon: "🚚", text: "collected", ready: true };
    if (x.DateOut) return { icon: "🚢", text: "loaded", ready: true };
    if (x.Direction === "Discharge") {
      if (!x.DateIn) return { icon: "⏳", text: "to be discharged", ready: false };
      return { icon: "✅", text: `${x.Box === "MTY" ? "MT discharge" : "discharged"}${o.vessel ? " ex " + o.vessel : ""}, at wharf`, ready: true };
    }
    if (!x.DateIn) return { icon: "⏳", text: "not yet received", ready: false };
    if (partReceived(x)) return { icon: "⚠️", text: `${num(x.ReceivedQty)} of ${pieces(x)} received, at wharf`, ready: false };
    return { icon: "✅", text: from ? `short-shipped ex ${from}, at wharf` : "received, at wharf", ready: true };
  }

  /* o: { title, vessel, callName, purpose, when (load start text), cutoff, asAt, consignee(ref) -> name, owner (name),
          breakbulk (true = include non-container lines), shortFrom } */
  function statusText(rows, o = {}) {
    const list = (rows || []).filter(x => o.breakbulk !== false || x.CargoKind === "Container");
    const groups = new Map();
    for (const x of list) {
      const g = (x.ConsigneeRef && o.consignee ? o.consignee(x.ConsigneeRef) : "") || o.owner || "Vessel cargo";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(x);
    }
    const out = [`*${String(o.title || "CARGO AT THE WHARF").toUpperCase()}*`];
    if (o.vessel || o.callName) out.push(`*${o.vessel || ""}*${o.callName ? " " + o.callName : ""}${o.purpose ? " · " + o.purpose : ""}`);
    if (o.when) out.push(`Loading planned: ${o.when}`);
    if (o.cutoff) out.push(`All cargo at the wharf by: ${o.cutoff}`);
    if (o.asAt) out.push(`Status as at ${o.asAt}`);
    for (const [g, xs] of groups) {
      out.push("", `*${g}*`);
      for (const x of xs) {
        const s = lineStatus(x, o);
        const what = x.CargoKind === "Container" ? `${x.Title}${x.Size ? " (" + x.Size + "ft" + (x.ContType ? " " + x.ContType : "") + ")" : ""}`
          : (d => /^\d/.test(d) ? d : `${d} x${pieces(x)}`)(String(x.Description || x.Title || "").trim());
        out.push(`${what} ${s.icon} ${s.text}`);
      }
    }
    if (!list.length) out.push("", "No cargo on the manifest yet.");
    const r = readiness(list);
    if (!r.none) {
      out.push("", `Load cargo at the wharf: ${r.ready} of ${r.total}${r.loaded ? ` (${r.loaded} loaded)` : ""}.`);
      out.push(r.ok ? "All load cargo accounted for." : `Still to come: ${r.outstanding.map(x => x.Title).join(", ")}.`);
    }
    return out.join("\n");
  }

  /* Call checklist. call.Checklist is JSON { key: { by, at } } (or "n/a" in place of the object).
     checks: [[key, label, "before"|"after"]]. now / eta: "YYYY-MM-DD HH:MM".
     Returns the open items, and whether they need attention now:
       before items are due once the ETA is within dueHours (default 24) or the vessel is in;
       after items are due once the vessel has sailed. */
  function checklist(call, checks, now, dueHours) {
    let done = {};
    try { done = typeof call.Checklist === "string" ? JSON.parse(call.Checklist || "{}") : (call.Checklist || {}); } catch { done = {}; }
    const items = (checks || []).map(([key, label, when]) => ({ key, label, when, done: done[key] || null }));
    const open = items.filter(i => !i.done);
    const hrs = (a, b) => (Date.parse(String(a).replace(" ", "T")) - Date.parse(String(b).replace(" ", "T"))) / 3600000;
    const arrived = !!call.ATA, sailed = !!call.ATD;
    const etaHrs = call.ETA ? hrs(call.ETA, now) : null;
    const beforeDue = arrived || (etaHrs != null && etaHrs <= (dueHours ?? 24));
    const due = open.filter(i => i.when === "before" ? beforeDue : sailed);
    return { items, open, due, done: items.length - open.length, total: items.length, etaHrs };
  }

  const api = { readiness, lineStatus, statusText, isLoadSide, atWharf, isReady, checklist };
  if (typeof module !== "undefined") module.exports = api; else root.RMCStatus = api;
})(typeof window !== "undefined" ? window : globalThis);
