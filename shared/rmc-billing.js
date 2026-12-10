/* =====================================================================
   RMC Wharf - the charge calculator (no screen code, so it can be tested).

   Turns what happened at the wharf into invoice lines:
     vessel call   -> berthage (LOA x hours), security per day, mooring gang,
                      extra charges added on the call
     manifest      -> wharfage & handling per container / revenue tonne,
                      storage after the free days
     dockets       -> RMC and subcontracted machinery, 30-minute increments
     timesheets    -> labour and stevedoring shifts (load master's tablet)
     provisions    -> water, bunker fuel, waste
   Every line is billed to someone:
     - the vessel's owner (the call's "Bill vessel charges to") by default
     - a cargo line with a consignee is billed to that consignee
     - a docket, timesheet or provision can name its own bill-to client
   Rates come from the pricebook (RMC_Rates), with each client's discount
   or special rate applied. Money is worked in toea, so totals never drift.

   Load order in the browser: rmc-config.js -> rmc-billing.js. In node:
   require("./rmc-billing.js").
   ===================================================================== */
(function (root) {
  const CFG = typeof RMC_RULES !== "undefined" ? RMC_RULES : (typeof require === "function" ? require("./rmc-config.js").RMC_RULES : {});
  const R = Object.assign({
    GST_RATE: 0.10, FREE_STORAGE_DAYS: 5, STORAGE_DAY_COUNT: "inclusive", EQUIP_BLOCK_MIN: 30, EQUIP_MIN_HOURS: 1,
    CRANE_MIN_HOURS: 4, LABOUR_MIN_HOURS: 1, LABOUR_ROUND_MIN: 30, BERTH_MIN_HOURS: 1, STANDBY_EQUIP_PCT: 50,
    DG_BREAKBULK_PCT: 20, MIN_BB_RT: 1, SUBCONTRACT_MARKUP: 15
  }, CFG);

  /* ---------------- numbers, money, dates ---------------- */
  const num = v => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : 0; };
  const toea = k => Math.round(num(k) * 100);
  const kina = t => Math.round(t) / 100;
  const r2 = n => Math.round(n * 100) / 100;
  const r3 = n => Math.round(n * 1000) / 1000;
  const yes = v => v === true || /^(y|yes|true|1)$/i.test(String(v ?? "").trim());
  const pad = n => String(n).padStart(2, "0");
  /* "2026-08-22 08:30" or "2026-08-22T08:30" -> minutes since 1970 (calendar arithmetic, no time zone) */
  function stamp(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/.exec(String(s || "").trim());
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) / 60000;
  }
  const dayNo = s => { const t = stamp(String(s || "").slice(0, 10)); return t == null ? null : Math.round(t / 1440); };
  const dayStr = n => { const d = new Date(n * 86400000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const minutesBetween = (a, b) => { const x = stamp(a), y = stamp(b); return x == null || y == null ? 0 : Math.max(0, y - x); };
  const fmtDT = s => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/.exec(String(s || "")); return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}${m[4] ? " " + pad(m[4]) + m[5] + "h" : ""}` : ""; };

  /* ---------------- quantities ---------------- */
  /* Revenue tonnes: the greater of cubic metres and tonnes, at least MIN_BB_RT */
  function revenueTonnes(c) {
    const m3 = num(c.M3) || num(c.LengthM) * num(c.WidthM) * num(c.HeightM) * (num(c.Qty) || 1);
    const t = num(c.Kg) / 1000;
    const rt = Math.max(num(c.RT), m3, t);
    return r3(Math.max(rt, R.MIN_BB_RT));
  }
  /* Footprint on the laydown in m2 (L x W x pieces). GUESS: when there are no
     dimensions, the volume is used as if the cargo were 1 m high. */
  function footprint(c) {
    const a = num(c.LengthM) * num(c.WidthM) * (num(c.Qty) || 1);
    return r2(a > 0 ? a : Math.max(num(c.M3), 1));
  }
  /* Machinery hours: whole 30-minute blocks, at least the minimum hire */
  function equipmentHours(minutes, minHours) {
    const block = R.EQUIP_BLOCK_MIN || 30;
    const h = Math.ceil(Math.max(0, minutes) / block) * block / 60;
    return Math.max(h, minHours ?? R.EQUIP_MIN_HOURS);
  }
  /* Labour hours: rounded up to LABOUR_ROUND_MIN, at least LABOUR_MIN_HOURS */
  function labourHours(minutes) {
    const step = R.LABOUR_ROUND_MIN || 1;
    return Math.max(Math.ceil(Math.max(0, minutes) / step) * step / 60, R.LABOUR_MIN_HOURS);
  }
  /* Minutes a docket is charged for: start to stop, less repair and breakdown hours */
  const docketMinutes = k => Math.max(0, minutesBetween(k.StartAt, k.EndAt) - Math.round((num(k.RepairHours) + num(k.BreakdownHours)) * 60));
  /* Day-rate equipment (subcontracted side loader). GUESS: an 8-hour working day,
     charged in half days, at least half a day. */
  const equipmentDays = minutes => Math.max(0.5, Math.ceil(minutes / 240) / 2);
  /* Storage: days on the wharf, the free days, and the days still to charge.
     billedTo = last day already invoiced (storage invoiced before). */
  function storageDays(dateIn, dateOut, today, billedTo) {
    const a = dayNo(dateIn), b = dayNo(dateOut || today);
    if (a == null || b == null || b < a) return { days: 0, free: 0, chargeable: 0, from: "", to: "" };
    const days = R.STORAGE_DAY_COUNT === "nights" ? b - a : b - a + 1;
    const firstPaid = a + R.FREE_STORAGE_DAYS + (R.STORAGE_DAY_COUNT === "nights" ? 0 : 0);
    const lastDay = R.STORAGE_DAY_COUNT === "nights" ? b - 1 : b;
    let start = firstPaid; const done = dayNo(billedTo); if (done != null) start = Math.max(start, done + 1);
    const chargeable = Math.max(0, lastDay - start + 1);
    return { days, free: Math.min(days, R.FREE_STORAGE_DAYS), chargeable, from: chargeable ? dayStr(start) : "", to: chargeable ? dayStr(lastDay) : "",
             freeUntil: dayStr(a + R.FREE_STORAGE_DAYS - 1) };
  }

  /* ---------------- rates ---------------- */
  /* ctx = { rates: {code: rateRow}, clients: {ref: client}, clientRates: [rows] }
     rateRow (RMC_Rates): Title=code, Description, Unit, Basis, Rate, Owner, Cost, MarkupPct, POA
     client: DiscountPct (applies to every rate)
     clientRates: ForClient, Code, Rate (special rate) or DiscountPct (on that code)
     Returns { base, rate, disc, poa, row } - rate after the client's discount. */
  function rateFor(ctx, code, clientRef) {
    const row = ctx.rates[code] || null;
    let base = row && row.Rate !== "" && row.Rate != null ? num(row.Rate) : null;
    if (base == null && row && num(row.Cost) > 0) base = r2(num(row.Cost) * (1 + (row.MarkupPct !== "" && row.MarkupPct != null ? num(row.MarkupPct) : R.SUBCONTRACT_MARKUP) / 100));
    const special = (ctx.clientRates || []).find(x => x.ForClient === clientRef && x.Code === code);
    if (special && special.Rate !== "" && special.Rate != null) return { base, rate: r2(num(special.Rate)), disc: base ? r2((1 - num(special.Rate) / base) * 100) : 0, poa: false, row, special: true };
    if (base == null) return { base: null, rate: 0, disc: 0, poa: true, row };
    const pct = special && special.DiscountPct !== "" && special.DiscountPct != null ? num(special.DiscountPct) : num(ctx.clients?.[clientRef]?.DiscountPct);
    return { base, rate: r2(base * (1 - pct / 100)), disc: pct, poa: false, row };
  }

  /* One invoice line. Extra = { comment, source, factor (e.g. 0.5 for standby, 1.2 for DG), cost } */
  function line(ctx, billTo, code, qty, extra = {}) {
    const rt = rateFor(ctx, code, billTo);
    let rate = rt.rate, base = rt.base, poa = rt.poa;
    if (extra.cost != null && num(extra.cost) > 0 && (poa || rt.row?.Basis === "costplus")) {   // subcontractor's cost on the docket
      const mk = rt.row && rt.row.MarkupPct !== "" && rt.row.MarkupPct != null ? num(rt.row.MarkupPct) : R.SUBCONTRACT_MARKUP;
      base = r2(num(extra.cost) * (1 + mk / 100)); rate = r2(base * (1 - num(ctx.clients?.[billTo]?.DiscountPct) / 100)); poa = false;
    }
    if (extra.factor) { rate = r2(rate * extra.factor); if (base != null) base = r2(base * extra.factor); }
    if (extra.rate != null) { rate = r2(num(extra.rate)); poa = false; }
    qty = r3(qty);
    return {
      billTo: billTo || "", code, desc: extra.desc || rt.row?.Description || code, unit: rt.row?.Unit || "",
      qty, rate, base, disc: rt.disc, poa, amount: kina(Math.round(qty * rate * 100)),
      comment: extra.comment || "", source: extra.source || "", group: extra.group || rt.row?.Category || ""
    };
  }

  /* ---------------- which code for which cargo ---------------- */
  const sizeOf = c => { const s = String(c.Size || "").replace(/\D/g, ""); return s === "40" || s === "45" ? "40" : s === "10" ? "10" : "20"; };
  const boxOf = c => /^(mt|mty|empty|e)$/i.test(String(c.Box || "").trim()) ? "MTY" : "FCL";
  const kindOf = c => String(c.CargoKind || "Breakbulk");
  function handlingCode(c) {
    const k = kindOf(c);
    if (k === "Container") return yes(c.DG) && sizeOf(c) !== "40" ? "LD-20DG" : `LD-${sizeOf(c)}${boxOf(c)}`;
    if (k === "Heavy lift") return "LD-HEAVY";
    if (k === "Machinery" || k === "Vehicle") return "LD-MACH";
    return yes(c.Oversize) ? "LD-BB-OVERSIZE" : "LD-BB";
  }
  /* A more specific pricebook item wins when RMC has priced it: ISO / tank containers (LD-ISO) and
     aggregates (LD-AGG). Loading and discharge are the same rate (RMC confirmed, Dec 2026). */
  function handlingCodeFor(c, rates) {
    const priced = k => rates?.[k] && rates[k].Active !== "No" && (num(rates[k].Rate) > 0 || rates[k].Basis === "costplus");
    let code = handlingCode(c);
    if (kindOf(c) === "Container" && /^(ISO|TT)$/i.test(c.ContType || "") && priced("LD-ISO")) code = "LD-ISO";
    if (/aggregate|bulk \//i.test(c.CargoKind || "") && priced("LD-AGG")) code = "LD-AGG";
    return code;
  }
  function storageCode(c, laydown) {
    const k = kindOf(c);
    if (yes(c.DG) || laydown?.AreaType === "DG") return "ST-DG";
    if (k === "Container") return `ST-${sizeOf(c) === "40" ? "40" : "20"}${boxOf(c)}`;
    if (k === "Machinery" || k === "Vehicle" || k === "Heavy lift") return "ST-HEAVY";
    if (laydown?.AreaType === "Covered") return "WH-BULK";
    return yes(c.Oversize) ? "ST-OVERSIZE" : "ST-GENERAL";
  }

  /* =====================================================================
     All the charges for one vessel call.
     d = { call, vessel, berth, cargo[], dockets[], timesheets[], provisions[], events[] (VOR), moves[] (QR scans),
           equipment: {ref: row}, laydowns: {ref: row}, today: "YYYY-MM-DD",
           rates, clients, clientRates }
     Rows already on an invoice (InvoiceRef set) are left out; storage
     already invoiced up to StorageBilledTo is not charged again.
     ===================================================================== */
  /* Who pays for a cargo line. The wharf invoices the shipping company (shipowner / operator), which
     bills its own customers; only a call set to charge consignees bills each line's consignee. */
  const cargoPayer = (c, call) => (call?.CargoBillTo === "Consignees" && c?.ConsigneeRef) ? c.ConsigneeRef : (call?.OwnerRef || "");
  /* What is on one laydown area: containers in TEU (a 40ft is 2, a 10ft half), full / empty units,
     other cargo in revenue tonnes, tonnes and pieces, and storage. A % full is given only when the
     area has a capacity set (CapacityTEU and / or CapacityRT) - never guessed from m2. */
  function laydownSummary(items, laydown, today) {
    const s = { lines: 0, units: 0, teu: 0, full: 0, empty: 0, bbLines: 0, rt: 0, t: 0, pcs: 0, late: 0, maxDays: 0, pct: null };
    for (const c of items || []) {
      s.lines++;
      if (kindOf(c) === "Container") {
        const q = num(c.Qty) || 1, sz = sizeOf(c);
        s.units += q; s.teu += q * (sz === "40" ? 2 : sz === "10" ? 0.5 : 1);
        if (boxOf(c) === "MTY") s.empty += q; else s.full += q;
      } else { s.bbLines++; s.rt += revenueTonnes(c); s.t += num(c.Kg) / 1000; s.pcs += num(c.Qty) || 1; }
      if (c.DateIn) { const st = storageDays(c.DateIn, c.DateOut, today); if (st.chargeable > 0) s.late++; s.maxDays = Math.max(s.maxDays, st.days); }
    }
    s.rt = Math.round(s.rt * 10) / 10; s.t = Math.round(s.t * 10) / 10;
    const capT = num(laydown?.CapacityTEU), capR = num(laydown?.CapacityRT), p = [];
    if (capT > 0) p.push(s.teu / capT * 100);
    if (capR > 0) p.push(s.rt / capR * 100);
    if (p.length) s.pct = Math.round(Math.max(...p));
    return s;
  }
  function callCharges(d) {
    const call = d.call, owner = call.OwnerRef || "", out = [], warn = [];
    const add = l => { out.push(l); if (l.poa) warn.push(`${l.code}: no rate in the pricebook (POA) - enter the rate on the invoice`); };
    const ctx = d;

    // --- vessel: berthage, security, mooring (only until the vessel charges are invoiced)
    if (!call.VesselInvoiceRef) {
      const loa = num(call.LOA) || num(d.vessel?.LOA);
      const arr = call.ATA || call.ETA, dep = call.ATD || (call.ATA ? (d.now || `${d.today} 00:00`) : call.ETD);
      const mins = minutesBetween(arr, dep);
      if (arr && dep && loa) {
        const hours = Math.max(Math.ceil(mins / 60), R.BERTH_MIN_HOURS);
        const code = d.berth?.BerthType === "Ramp" ? "BERTH-RAMP" : "BERTH-WHARF";
        if (d.rates[code]?.Basis === "hour") add(line(ctx, owner, code, hours, { source: "call", comment: `${hours} h (${call.ATA ? "arrived" : "ETA"} ${fmtDT(arr)}, ${call.ATD ? "departed" : call.ATA ? "still alongside" : "ETD"} ${fmtDT(dep)})` }));
        else add(line(ctx, owner, code, loa * hours, { source: "call", comment: `LOA ${loa} m x ${hours} h (${call.ATA ? "arrived" : "ETA"} ${fmtDT(arr)}, ${call.ATD ? "departed" : call.ATA ? "still alongside" : "ETD"} ${fmtDT(dep)})` }));
        const svc = services(call);
        if (svc.security !== false) add(line(ctx, owner, "STV-SECURITY", Math.max(1, Math.ceil(hours / 24)), { source: "call", comment: "Per vessel per 24 h day" }));
        if (svc.mooring) add(line(ctx, owner, "STV-MOORING", num(svc.mooring) > 1 ? num(svc.mooring) : 1, { source: "call" }));
      } else if (!loa) warn.push("The vessel's length overall (LOA) is missing - berthage can't be worked out");
      else warn.push("Arrival and departure times are missing - berthage can't be worked out");
      for (const x of extras(call)) add(line(ctx, x.billTo || owner, x.code, num(x.qty) || 1, { source: "extra", comment: x.note || "", cost: x.cost, rate: x.rate }));
    }

    // --- cargo: wharfage & handling, then storage
    const grouped = new Map();
    for (const c of d.cargo || []) {
      const billTo = cargoPayer(c, call) || owner;
      if (!c.HandlingInvoiceRef && c.CargoState !== "Expected" && !yes(c.NoHandling)) {
        const code = handlingCodeFor(c, d.rates), k = kindOf(c);
        const qty = k === "Container" ? (num(c.Qty) || 1) : k === "Heavy lift" ? Math.max(num(c.Kg) / 1000, 1) : revenueTonnes(c);
        const dgBB = yes(c.DG) && /^LD-(BB|MACH)\b/.test(code);
        const key = [billTo, code, c.Direction || "", dgBB].join("|");
        const g = grouped.get(key) || { billTo, code, qty: 0, dir: c.Direction || "", dg: dgBB, marks: [], refs: [] };
        g.qty += qty; if (c.Title) g.marks.push(c.Title); g.refs.push(c.ClientRef); grouped.set(key, g);
      }
      const st = storageDays(c.DateIn, c.DateOut, d.today, c.StorageBilledTo);
      if (c.DateIn && st.chargeable > 0) {
        const lay = d.laydowns?.[c.LaydownRef], code = storageCode(c, lay), k = kindOf(c);
        const basis = d.rates[code]?.Basis;
        let qty = st.chargeable, what = `${st.chargeable} day${st.chargeable === 1 ? "" : "s"}`;
        if (basis === "m2_day") { qty = footprint(c) * st.chargeable; what = `${footprint(c)} m2 x ${what}`; }
        else if (basis === "m2_month") { qty = footprint(c) * st.chargeable / 30; what = `${footprint(c)} m2 x ${what} / 30`; }
        else if (basis === "rt") { qty = revenueTonnes(c) * st.chargeable; what = `${revenueTonnes(c)} RT x ${what}`; }
        else if (k !== "Container" || num(c.Qty) > 1) { qty = (num(c.Qty) || 1) * st.chargeable; if (num(c.Qty) > 1) what = `${num(c.Qty)} x ${what}`; }
        add(Object.assign(line(ctx, billTo, code, qty, { source: "storage", comment: `${c.Title || c.Description || "Cargo"}: ${what} (${fmtDT(st.from)} to ${fmtDT(st.to)}, after ${R.FREE_STORAGE_DAYS} free days)` }),
          { refs: [c.ClientRef], storageTo: st.to }));
      }
    }
    for (const g of grouped.values()) {
      const dirTxt = g.dir ? g.dir.toUpperCase() + ": " : "";
      const l = line(ctx, g.billTo, g.code, g.qty, { source: "cargo", factor: g.dg ? 1 + R.DG_BREAKBULK_PCT / 100 : 0,
        comment: (g.dg ? `Dangerous goods: normal rate + ${R.DG_BREAKBULK_PCT}%. ` : "") + (g.marks.length && g.marks.length <= 12 ? g.marks.join(", ") : `${g.refs.length} manifest lines`) });
      l.desc = dirTxt + l.desc; l.refs = g.refs; add(l);
    }

    // --- machinery dockets: 30-minute increments, standby at STANDBY_EQUIP_PCT
    for (const k of d.dockets || []) {
      if (k.InvoiceRef) continue;
      const eq = d.equipment?.[k.EquipRef], code = k.RateCode || eq?.RateCode;
      if (!code) { warn.push(`Docket ${k.Title || ""}: no pricebook code for ${eq?.Title || "the equipment"}`); continue; }
      const mins = docketMinutes(k);
      if (!k.EndAt) { warn.push(`Docket ${k.Title || ""} (${eq?.Title || code}) is still running - stop it to charge it`); continue; }
      const basis = d.rates[code]?.Basis || "hour";
      const isCrane = /^CRANE/.test(code);
      const qty = basis === "day" ? equipmentDays(mins) : basis === "hour" ? equipmentHours(mins, isCrane ? R.CRANE_MIN_HOURS : R.EQUIP_MIN_HOURS) : num(k.Qty) || 1;
      const standby = yes(k.Standby);
      const down = num(k.RepairHours) + num(k.BreakdownHours);
      const l = line(ctx, k.BillToRef || owner, code, qty, { source: "docket", cost: k.SupplierCost, factor: standby ? R.STANDBY_EQUIP_PCT / 100 : 0,
        comment: `Docket ${k.Title || ""} ${fmtDT(k.StartAt)} to ${fmtDT(k.EndAt)}${down ? `, less ${down} h repair / breakdown` : ""}${standby ? `, standby ${R.STANDBY_EQUIP_PCT}%` : ""}${k.Activity ? " - " + k.Activity : ""}` });
      if (standby) l.desc += " - standby"; if (eq?.Owner === "Subcontract" && !/subcontract/i.test(l.desc)) l.desc += " (subcontracted)";
      l.refs = [k.ClientRef]; add(l);
    }

    // --- timesheets: grouped per bill-to, code and day
    const ts = new Map();
    for (const t of d.timesheets || []) {
      if (t.InvoiceRef || (t.Billable && !yes(t.Billable))) continue;
      if (!t.RateCode) { warn.push(`Timesheet ${t.StaffName || ""} ${t.WorkDate || ""}: no labour code`); continue; }
      if (!t.EndAt) { warn.push(`${t.StaffName || "Someone"} is still clocked on (${t.WorkDate || ""}) - clock them off to charge the time`); continue; }
      const basis = d.rates[t.RateCode]?.Basis || "hour";
      const qty = basis === "shift" ? 1 : labourHours(minutesBetween(t.StartAt, t.EndAt));
      const key = [t.BillToRef || owner, t.RateCode, String(t.StartAt || t.WorkDate || "").slice(0, 10), basis === "shift" ? t.ClientRef : ""].join("|");
      const g = ts.get(key) || { billTo: t.BillToRef || owner, code: t.RateCode, day: String(t.StartAt || t.WorkDate || "").slice(0, 10), qty: 0, names: [], refs: [] };
      g.qty += qty; if (t.StaffName) g.names.push(t.StaffName); g.refs.push(t.ClientRef); ts.set(key, g);
    }
    for (const g of ts.values()) {
      const l = line(ctx, g.billTo, g.code, g.qty, { source: "timesheet", comment: `${fmtDT(g.day)} - ${[...new Set(g.names)].join(", ")}` });
      l.refs = g.refs; add(l);
    }

    // --- provisions: water, fuel, waste
    for (const p of d.provisions || []) {
      if (p.InvoiceRef) continue;
      const code = p.RateCode || provisionCode(p.Kind);
      let qty = num(p.Qty); if (code === "UT-WASTE") qty = Math.max(qty, 1);
      const l = line(ctx, p.BillToRef || owner, code, qty, { source: "provision", cost: p.SupplierCost,
        comment: [p.DocketNo ? "Docket " + p.DocketNo : "", fmtDT(p.DeliveredAt)].filter(Boolean).join(" ") });
      l.refs = [p.ClientRef]; add(l);
    }

    // --- cargo movements scanned by QR and marked chargeable (e.g. shifting a unit within the yard), one each
    for (const m of d.moves || []) {
      if (m.InvoiceRef || !yes(m.Chargeable) || !m.RateCode) continue;
      const cg = (d.cargo || []).find(x => x.ClientRef === m.CargoRef);
      const l = line(ctx, m.BillToRef || (cg ? cargoPayer(cg, call) : "") || owner, m.RateCode, num(m.Qty) || 1,
        { source: "move", comment: `${m.Move || "Move"} ${cg?.Title || ""} ${fmtDT(m.MovedAt)}`.replace(/\s+/g, " ").trim() });
      l.refs = [m.ClientRef]; add(l);
    }

    // --- delays on the vessel operational report marked chargeable: stevedores on standby, per hour
    for (const e of d.events || []) {
      if (e.Kind !== "Delay" || !yes(e.Chargeable) || e.InvoiceRef) continue;
      if (!e.EndAt) { warn.push(`The delay from ${fmtDT(e.EventAt)} has no finish time - finish it to charge the standby`); continue; }
      const l = line(ctx, e.BillToRef || owner, e.RateCode || "STV-STANDBY", labourHours(minutesBetween(e.EventAt, e.EndAt)),
        { source: "delay", comment: `Delay ${fmtDT(e.EventAt)} to ${fmtDT(e.EndAt)}${e.Title ? " - " + e.Title : ""}` });
      l.refs = [e.ClientRef]; add(l);
    }

    // --- wharf usage minimum for the vessel's owner
    const minRow = d.rates["WHARF-MIN"];
    if (!call.VesselInvoiceRef && minRow && num(minRow.Rate) > 0) {
      const ownerTotal = out.filter(l => l.billTo === owner).reduce((s, l) => s + toea(l.amount), 0);
      if (ownerTotal < toea(minRow.Rate)) {
        const l = line(ctx, owner, "WHARF-MIN", 1, { source: "call", rate: kina(toea(minRow.Rate) - ownerTotal), comment: `Brings the wharf charges up to the minimum of K${num(minRow.Rate).toFixed(2)}` });
        l.desc = "Wharf usage minimum charge - adjustment"; add(l);
      }
    }
    return { lines: out, warnings: [...new Set(warn)], byBillTo: groupBy(out) };
  }
  const provisionCode = kind => ({ "Fresh water": "UT-WATER", "Fresh water (3rd party)": "UT-WATER-3P", "Bunker fuel": "UT-FUEL", "General waste": "UT-WASTE", "Oil waste": "UT-OILWASTE" })[kind] || "UT-WATER";
  const parseJSON = (s, d) => { try { const v = typeof s === "string" ? JSON.parse(s || "null") : s; return v ?? d; } catch { return d; } };
  const services = call => parseJSON(call.Services, {});
  const extras = call => parseJSON(call.Extras, []).filter(x => x && x.code);
  function groupBy(lines) {
    const m = {};
    for (const l of lines) { (m[l.billTo] ||= { lines: [], ...totals([]) }).lines.push(l); }
    for (const k in m) Object.assign(m[k], totals(m[k].lines));
    return m;
  }
  /* Sub-total, GST and total of a set of lines (rates exclude GST) */
  function totals(lines, gstRate = R.GST_RATE) {
    const sub = lines.reduce((s, l) => s + toea(l.amount), 0);
    const gst = Math.round(sub * gstRate);
    return { subtotal: kina(sub), gst: kina(gst), total: kina(sub + gst) };
  }
  /* Next invoice number: RMCPKW0157 after the highest RMCPKW number in use */
  function nextNumber(existing, prefix, digits) {
    const re = new RegExp("^" + prefix.replace(/[^\w]/g, "\\$&") + "(\\d+)$", "i");
    const hi = (existing || []).reduce((m, n) => { const x = re.exec(String(n || "").trim()); return x ? Math.max(m, +x[1]) : m; }, 0);
    return prefix + String(hi + 1).padStart(digits || 4, "0");
  }

  const api = { num, toea, kina, r2, yes, stamp, minutesBetween, fmtDT, revenueTonnes, footprint, equipmentHours, labourHours, equipmentDays,
    storageDays, docketMinutes, rateFor, line, handlingCode, handlingCodeFor, storageCode, cargoPayer, laydownSummary, callCharges, totals, nextNumber, provisionCode, RULES: R };
  if (typeof module !== "undefined") module.exports = api; else root.RMCBill = api;
})(typeof window !== "undefined" ? window : globalThis);
