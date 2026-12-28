/* =====================================================================
   RMC Wharf - operations screens.
     Today            - vessels alongside / expected, cargo near or past its
                        free storage, machinery running
     Vessel calls     - berth application -> manifest -> berth and laydown
                        allocation -> dockets, labour, provisions -> charges
     Cargo & laydown  - everything on the wharf, by laydown area, with its
                        free storage days
     Load master      - the tablet: start / stop machinery, clock crew on
                        and off, record water, move cargo on and off the wharf
   ===================================================================== */
const OPEN_CALL = c => !["Departed", "Invoiced", "Cancelled"].includes(c.CallStatus);
const ACTIVE_CALL = c => ["Approved", "Berthed", "Working", "Completed"].includes(c.CallStatus);
const vesselOf = c => byRef("vessels", c?.VesselRef);
const callName = c => c ? `${c.Title || ""} ${vesselOf(c)?.Title || ""}`.trim() : "";
const callOf = ref => byRef("calls", ref);
const STATUS_TAG = { Applied: "info", Approved: "info", Berthed: "ok", Working: "ok", Completed: "warn", Departed: "", Invoiced: "", Cancelled: "bad" };
const tag = (t, cls) => `<span class="tag ${cls ?? STATUS_TAG[t] ?? ""}">${esc(t)}</span>`;
const onWharf = c => c.DateIn && !c.DateOut;
/* Footprint of a container on the laydown (m2): 20ft 6.06 x 2.44, 40ft 12.19 x 2.44 */
const cargoArea = c => c.CargoKind === "Container" ? (String(c.Size) === "40" ? 29.7 : String(c.Size) === "10" ? 7.4 : 14.8) * (RMCBill.num(c.Qty) || 1) : RMCBill.footprint(c);
const freeInfo = c => RMCBill.storageDays(c.DateIn, c.DateOut, today());
const billToOf = c => RMCBill.cargoPayer(c, callOf(c.CallRef));
const CONT_TYPES = CHOICES.CONT_TYPES;
const eqName = e => e ? (e.AssetId ? `${e.Title} (${e.AssetId})` : e.Title) : "";

/* ---------------- Today ---------------- */
PAGES[""] = { allowed: () => true, page: () => {
  const t = today(), soon = addDays(t, 7);
  const along = D.calls.filter(c => ["Berthed", "Working", "Completed"].includes(c.CallStatus));
  const expected = D.calls.filter(c => ["Applied", "Approved"].includes(c.CallStatus) && String(c.ETA || "").slice(0, 10) <= soon);
  const wharf = D.cargo.filter(onWharf);
  const late = wharf.map(c => ({ c, s: freeInfo(c) })).filter(x => x.s.days >= RULES.FREE_STORAGE_DAYS - 1).sort((a, b) => b.s.days - a.s.days);
  const running = [...D.dockets.filter(k => k.StartAt && !k.EndAt), ...D.timesheets.filter(k => k.StartAt && !k.EndAt)];
  const toBill = D.calls.filter(c => ["Completed", "Departed"].includes(c.CallStatus));
  page(`<div class="hero"><img src="assets/rmcpkw-logo.png" alt="RMC Port Kennedy Wharf">
      <div class="htext"><h2>${esc(BRAND.COMPANY)}</h2><p>${esc(fmtDate(t))} · ${along.length ? along.length + " vessel" + (along.length > 1 ? "s" : "") + " alongside" : "No vessels alongside"}</p></div>
      <img src="assets/rmc-png-logo.png" alt="RMC PNG Ltd"></div>
    <div class="kpis">
      <div class="kpi"><b>${along.length}</b><span>Vessels alongside</span></div>
      <div class="kpi"><b>${expected.length}</b><span>Expected in 7 days</span></div>
      <div class="kpi"><b>${wharf.length}</b><span>Cargo lines on the wharf</span></div>
      <div class="kpi"><b>${late.filter(x => x.s.chargeable > 0).length}</b><span>Past free storage</span></div>
      <div class="kpi"><b>${running.length}</b><span>Machinery / crew running</span></div>
      ${canMoney() ? `<a class="kpi go" href="#/invoices" title="See what isn't invoiced yet"><b>${toBill.length}</b><span>Calls to invoice</span></a>` : ""}</div>
    <div class="card"><div class="bar"><h3>Vessels alongside and expected</h3><span class="grow"></span><button class="btn" id="briefAm">Morning brief</button><button class="btn" id="briefPm">Wharf ops today</button>${canOps() ? `<a class="btn primary" href="#/call/new">New berth application</a>` : ""}</div>
      ${callTable([...along, ...expected])}</div>
    ${(() => { const due = checklistDue(); return due.length ? `<div class="card"><h3>Call checklist - still to do</h3><table><thead><tr><th>Vessel call</th><th>Arrives / sailed</th><th>Still to do</th></tr></thead><tbody>
      ${due.map(({ c, k }) => `<tr class="go" data-href="#/call/${esc(c.ClientRef)}"><td>${esc(callName(c))}</td><td>${esc(c.ATD ? "sailed " + fmtDT(c.ATD) : c.ATA ? "in since " + fmtDT(c.ATA) : "ETA " + fmtDT(c.ETA))}</td>
        <td>${k.due.map(i => tag(i.label, "bad")).join(" ")}</td></tr>`).join("")}</tbody></table></div>` : ""; })()}
    <div class="card"><h3>Cargo at or past its ${RULES.FREE_STORAGE_DAYS} free days</h3>
      ${late.length ? `<table><thead><tr><th>Cargo</th><th>Vessel call</th><th>Charged to</th><th>On wharf since</th><th class="num">Days</th><th>Free until</th></tr></thead><tbody>
        ${late.map(({ c, s }) => `<tr class="go" data-href="#/call/${esc(c.CallRef)}/manifest"><td>${esc(c.Title || c.Description)}</td><td>${esc(callName(callOf(c.CallRef)))}</td>
          <td>${esc(nameOf("clients", billToOf(c)))}</td><td>${esc(fmtDate(c.DateIn))}</td><td class="num">${s.days}</td>
          <td>${tag(fmtDate(s.freeUntil), s.chargeable ? "bad" : "warn")}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">Nothing is near the end of its free storage.</div>`}</div>`);
  wireHref();
  $("#briefAm").onclick = () => briefDialog("morning"); $("#briefPm").onclick = () => briefDialog("evening");
} };
function callTable(calls) {
  if (!calls.length) return `<div class="empty">No vessel calls.</div>`;
  return `<table><thead><tr><th>Call</th><th>Vessel</th><th>Purpose</th><th>Berth</th><th>Arrives</th><th>Departs</th><th>Shipowner</th><th>Status</th></tr></thead><tbody>
    ${calls.sort((a, b) => String(a.ATA || a.ETA).localeCompare(String(b.ATA || b.ETA))).map(c => `<tr class="go" data-href="#/call/${esc(c.ClientRef)}">
      <td>${esc(c.Title)}${c._pending ? ' <span class="tag warn">waiting to send</span>' : ""}</td><td>${esc(vesselOf(c)?.Title)}</td><td>${esc(c.Purpose)}</td>
      <td>${esc(nameOf("berths", c.BerthRef)) || '<span class="tag warn">not allocated</span>'}</td>
      <td>${esc(fmtDT(c.ATA || c.ETA))}${c.ATA ? "" : ' <span class="small muted">ETA</span>'}</td><td>${esc(fmtDT(c.ATD || c.ETD))}${c.ATD ? "" : ' <span class="small muted">ETD</span>'}</td>
      <td>${esc(nameOf("clients", c.OwnerRef))}</td><td>${tag(c.CallStatus || "Applied")}</td></tr>`).join("")}</tbody></table>`;
}
const wireHref = () => $$("[data-href]").forEach(tr => tr.onclick = e => { if (!e.target.closest("button,a,input,select")) location.hash = tr.dataset.href; });

/* ---------------- Vessel calls ---------------- */
PAGES.calls = { allowed: () => true, page: () => {
  const f = S.filter || "open";
  const rows = D.calls.filter(c => f === "all" || (f === "open" ? OPEN_CALL(c) : c.CallStatus === f));
  page(`<div class="card"><div class="bar"><h3>Vessel calls</h3><span class="grow"></span>${canOps() ? `<a class="btn primary" href="#/call/new">New berth application</a>` : ""}</div>
    <div class="chips" style="margin-bottom:12px">${["open", ...CHOICES.CALL_STATUSES, "all"].map(s => `<span class="chip ${s === f ? "on" : ""}" data-f="${s}">${s === "open" ? "Open" : s === "all" ? "All" : s}</span>`).join("")}</div>
    ${callTable(rows)}</div>`);
  $$("[data-f]").forEach(c => c.onclick = () => { S.filter = c.dataset.f; route(); });
  wireHref();
} };

const CALL_FIELDS = [
  ["VesselRef", "Vessel", "ref:vessels", null, { required: true }], ["OwnerRef", "Bill vessel charges to (shipowner / charterer)", "ref:clients", null, { required: true }],
  ["CargoBillTo", "Cargo charges (handling, storage) go to - Consignees = each line's shipper / consignee, e.g. 3rd-party cargo on an RMC charter", "sel", ["Shipowner", "Consignees"]],
  ["AgentRef", "Agency / applicant company", "ref:clients"], ["Applicant", "Authorised person"], ["ApplicantPhone", "Phone (day)"], ["ApplicantPhoneAH", "Phone (after hours)"],
  ["Purpose", "What for", "sel", CHOICES.CALL_PURPOSES], ["CallStatus", "Status", "sel", CHOICES.CALL_STATUSES],
  ["ETA", "Arrival (expected)", "dt"], ["ETD", "Departure (expected)", "dt"], ["ATA", "Arrived alongside (actual)", "dt"], ["ATD", "Departed (actual)", "dt"],
  ["LoadFrom", "Loading starts (planned)", "dt"], ["CargoCutoff", "All load cargo at the wharf by (cut-off)", "dt"], ["BriefNote", "Note for the daily brief (e.g. await NMSA dispensation)"],
  ["BerthRef", "Berth allocated", "ref:berths", r => r.Active !== "No"], ["LaydownRef", "Laydown area allocated", "ref:laydowns", r => r.Active !== "No"],
  ["LOA", "LOA for berthage (m)", "num"], ["Voyage", "Voyage no"], ["LastPort", "Last port"], ["NextPort", "Next port"],
  ["DischargeTEU", "Discharge TEU", "num"], ["LoadTEU", "Load TEU", "num"], ["DischargeBB", "Discharge B/B tons", "num"], ["LoadBB", "Load B/B tons", "num"],
  ["DGOnBoard", "Dangerous goods on board", "yn"], ["ShoreCrane", "Shore crane required", "yn"], ["Notes", "Notes / services required", "note"]];
/* The rest of RMC's "Berth Application and Final Arrival Notice", in its sections */
const CALL_MORE = [
  ["Vessel safety and navigation", [["SecurityOfficer", "Ship security officer"], ["SecurityPhone", "Security officer contact no"], ["SecurityLevel", "Current security level", "sel", ["", "1", "2", "3"]],
    ["GasFree", "Tanks gas free", "yn"], ["InertGas", "Inert gas system", "yn"], ["InertGasOK", "Inert gas system operational", "yn"],
    ["BerthSide", "Alongside", "sel", ["", "Ramp", "Starboard side", "Port side"]], ["Tugs", "No of tugs", "num"], ["LineBoats", "Line boats", "yn"],
    ["Pilot", "PNGPCL pilot", "yn"], ["MasterExempt", "Master exempt", "yn"], ["BowThruster", "Bow thruster", "yn"], ["SternThruster", "Stern thruster", "yn"]]],
  ["Cargo information", [["DischargeFEU", "Discharge FEU", "num"], ["LoadFEU", "Load FEU", "num"], ["DischargeLiquidT", "Discharge liquids (t)", "num"], ["LoadLiquidT", "Load liquids (t)", "num"],
    ["OversizeCargo", "Oversize cargo", "yn"]]],
  ["Services and approvals", [["BunkerSupplier", "Bunkers supplier"], ["WaterSupplier", "Water supplier"], ["WasteType", "Waste disposal", "sel", ["", "Domestic", "International"]],
    ["EngineImmob", "Engine immobilisation (approval required)", "yn"], ["HotWorks", "Hot works (approval required)", "yn"], ["OtherServices", "Other port services"],
    ["TermsAgreed", "Applicant agreed to the terms (signed application)", "yn"]]]];
const CALL_MORE_FIELDS = CALL_MORE.flatMap(g => g[1]);
const SERVICES = [["water", "Fresh water"], ["bunkers", "Bunker fuel"], ["waste", "Rubbish removal"], ["stevedores", "Stevedores"],
  ["equipment", "Equipment support"], ["mooring", "Mooring gang"], ["security", "Security at berth (charged per day)"]];
const CALL_TABS = [["", "Berth application"], ["manifest", "Manifest"], ["vor", "Operational report"], ["dockets", "Machinery dockets"], ["labour", "Labour & shifts"], ["provisions", "Water, fuel & waste"], ["charges", "Charges", canMoney]];

PAGES.call = { allowed: () => true, page: () => {
  if (S.param === "new") return callForm(null);
  const c = callOf(S.param); if (!c) { page(`<div class="card empty">That vessel call isn't here (it may have been deleted).</div>`); return; }
  const tabs = CALL_TABS.filter(t => !t[2] || t[2]());
  const head = `<div class="bar"><h2>${esc(c.Title)} · ${esc(vesselOf(c)?.Title || "")}</h2> ${tag(c.CallStatus || "Applied")} ${readyTag(c)}<span class="grow"></span>
      <button class="btn" id="waStatus">Cargo status for WhatsApp</button><a class="btn" href="#/call/${esc(c.ClientRef)}/pack">Billing pack</a>
      ${canOps() && ACTIVE_CALL(c) ? `<a class="btn" href="#/tablet/${esc(c.ClientRef)}">Open on the tablet</a>` : ""}</div>
    <div class="tabs">${tabs.map(([k, l]) => `<a href="#/call/${esc(c.ClientRef)}${k ? "/" + k : ""}" class="${(S.sub || "") === k ? "on" : ""}">${l}</a>`).join("")}</div>`;
  const tab = { "": () => callForm(c, head), manifest: () => manifestTab(c, head), dockets: () => docketsTab(c, head), labour: () => labourTab(c, head),
    provisions: () => provisionsTab(c, head), charges: () => chargesTab(c, head), vor: () => vorTab(c, head), vorprint: () => vorPrint(c), bapprint: () => berthAppPrint(c), pack: () => billingPack(c),
    tallyDischarge: () => tallyPrint(c, "Discharge"), tallyLoad: () => tallyPrint(c, "Load") }[S.sub || ""];
  (tab || (() => callForm(c, head)))();
  const wa = $("#waStatus"); if (wa) wa.onclick = () => statusDialog(c);
} };

function callForm(c, head = "") {
  const row = c || { CallStatus: "Applied", Purpose: "Discharge", Services: JSON.stringify({ security: true }) };
  const svc = (() => { try { return JSON.parse(row.Services || "{}"); } catch { return {}; } })();
  const edit = canOps();
  page(`${head}<div class="card"><h3>${c ? "Berth application and allocation" : "New berth application"}</h3>
    <form id="callForm"><div class="grid3">${CALL_FIELDS.map(f => fieldHTML(f, row[f[0]])).join("")}</div>
    ${CALL_MORE.map(([h, fs]) => `<div class="subhead">${esc(h)}</div><div class="grid3">${fs.map(f => fieldHTML(f, row[f[0]])).join("")}</div>`).join("")}
    <div class="subhead">Services required</div>
    <div class="chips">${SERVICES.map(([k, l]) => `<label class="chk"><input type="checkbox" name="svc_${k}" ${svc[k] ? "checked" : ""}> ${l}</label>`).join("")}</div>
    <div id="callWarn"></div>
    ${edit ? `<p><button class="btn primary">${c ? "Save changes" : "Save application"}</button>
      ${c && isAdmin() ? `<button type="button" class="btn danger" id="delCall">Delete call</button>` : ""}</p>` : ""}
    ${c ? `<p><a class="btn" href="#/call/${esc(c.ClientRef)}/bapprint">Print berth application</a></p>` : ""}</form></div>
    ${c ? checklistCard(c) : ""}${c ? extrasCard(c) : ""}`);
  const form = $("#callForm");
  if (c) wireChecklist(c);
  if (!edit) $$("#callForm input,#callForm select,#callForm textarea").forEach(el => el.disabled = true);
  const check = () => {
    const v = readFields(form, CALL_FIELDS), w = [];
    const ves = byRef("vessels", v.VesselRef), berth = byRef("berths", v.BerthRef);
    const loa = RMCBill.num(v.LOA) || RMCBill.num(ves?.LOA);
    if (berth && RMCBill.num(berth.MaxLOA) && loa > RMCBill.num(berth.MaxLOA)) w.push(`${ves?.Title || "The vessel"} (LOA ${loa} m) is longer than ${berth.Title} takes (${berth.MaxLOA} m).`);
    const a = v.ATA || v.ETA, b = v.ATD || v.ETD;
    if (berth && a && b) for (const o of D.calls) {
      if (o.ClientRef === c?.ClientRef || o.BerthRef !== v.BerthRef || !OPEN_CALL(o)) continue;
      const oa = o.ATA || o.ETA, ob = o.ATD || o.ETD;
      if (oa && ob && oa < b && a < ob) w.push(`${berth.Title} is also allocated to ${callName(o)} (${fmtDT(oa)} to ${fmtDT(ob)}).`);
    }
    $("#callWarn").innerHTML = w.map(x => `<div class="banner">${esc(x)}</div>`).join("");
  };
  form.oninput = form.onchange = e => {
    if (e?.target?.name === "VesselRef") {                         // a vessel brings its owner and LOA
      const ves = byRef("vessels", e.target.value);
      if (ves) { if (!form.OwnerRef.value && ves.OwnerRef) form.OwnerRef.value = ves.OwnerRef; if (!form.LOA.value) form.LOA.value = ves.LOA || ""; }
    }
    check();
  };
  check();
  form.onsubmit = async e => {
    e.preventDefault(); if (!edit) return;
    const v = readFields(form, [...CALL_FIELDS, ...CALL_MORE_FIELDS]);
    if (!v.VesselRef || !v.OwnerRef) return toast("Choose the vessel and who pays the vessel charges");
    const ves = byRef("vessels", v.VesselRef); if (!v.LOA && ves?.LOA) v.LOA = RMCBill.num(ves.LOA);
    const s = Object.fromEntries(SERVICES.map(([k]) => [k, !!form["svc_" + k].checked]).filter(x => x[1]));
    v.Services = JSON.stringify(s);
    if (!c) v.Title = RMCBill.nextNumber(D.calls.map(x => x.Title), "VC" + today().slice(2, 4) + "-", 3);
    if (v.ATA && ["Applied", "Approved"].includes(v.CallStatus)) v.CallStatus = "Berthed";
    if (v.ATD && ["Berthed", "Working", "Completed"].includes(v.CallStatus)) v.CallStatus = "Departed";
    const saved = await save("calls", c?.ClientRef, v, `Vessel call ${v.Title || c?.Title}`);
    if (!c) await logActivity("Berth application", `${v.Title} ${ves?.Title || ""}`, saved.ClientRef);
    toast("Saved"); location.hash = `#/call/${saved.ClientRef}${c ? "" : "/manifest"}`; if (c) route();
  };
  const dc = $("#delCall"); if (dc) dc.onclick = async () => {
    if (D.cargo.some(x => x.CallRef === c.ClientRef) || D.invoices.some(x => x.CallRef === c.ClientRef)) return ask("This call has cargo or invoices. Cancel it instead (Status: Cancelled).", { no: false });
    if (await ask(`Delete ${c.Title}?`, { danger: true, yes: "Delete" })) { await remove("calls", c.ClientRef); location.hash = "#/calls"; }
  };
  wireExtras(c);
}
/* Other charges on the call: anything from the pricebook (crew transfers, after-hours attendance, cancellation ...) */
/* ---------------- Call checklist: pilot, NMSA, berth application, ETA to consignees, final manifest ... ---------------- */
const checksOf = c => RMCStatus.checklist(c, CHOICES.CALL_CHECKS, nowStamp(), RMC_TABLET.CHECK_DUE_HOURS);
function checklistCard(c) {
  const k = checksOf(c), edit = canOps() && c.CallStatus !== "Cancelled";
  const row = i => { const v = i.done;
    return `<label class="chk" style="display:block"><input type="checkbox" data-check="${esc(i.key)}" ${v ? "checked" : ""} ${edit ? "" : "disabled"}> ${esc(i.label)}
      ${v === "n/a" ? tag("not needed", "") : v ? `<span class="small muted">${esc(String(v.by || "").split("@")[0])} ${esc(fmtDT(v.at))}</span>` : k.due.includes(i) ? tag("due", "bad") : ""}
      ${!v && edit ? `<a href="#" class="small" data-na="${esc(i.key)}">not needed</a>` : ""}</label>`; };
  return `<div class="card"><div class="bar"><h3>Call checklist</h3><span class="grow"></span>${tag(`${k.done} of ${k.total} done`, k.due.length ? "bad" : k.open.length ? "warn" : "ok")}</div>
    <div class="grid2"><div><div class="subhead">Before the vessel arrives</div>${k.items.filter(i => i.when === "before").map(row).join("")}</div>
    <div><div class="subhead">After it sails</div>${k.items.filter(i => i.when === "after").map(row).join("")}</div></div></div>`;
}
function wireChecklist(c) {
  const put = async (key, val) => {
    let d = {}; try { d = JSON.parse(callOf(c.ClientRef).Checklist || "{}"); } catch {}
    if (val) d[key] = val; else delete d[key];
    await save("calls", c.ClientRef, { Checklist: JSON.stringify(d) }, "Checklist"); route();
  };
  $$("[data-check]").forEach(b => b.onchange = () => put(b.dataset.check, b.checked ? { by: me(), at: nowStamp() } : null));
  $$("[data-na]").forEach(a => a.onclick = e => { e.preventDefault(); put(a.dataset.na, "n/a"); });
}
/* Today: checklist items that need doing now */
function checklistDue() {
  return D.calls.filter(c => c.CallStatus !== "Cancelled" && c.CallStatus !== "Invoiced" && (!c.ATD || String(c.ATD).slice(0, 10) >= addDays(today(), -14)))
    .map(c => ({ c, k: checksOf(c) })).filter(x => x.k.due.length);
}
function extrasCard(c) {
  let x = []; try { x = JSON.parse(c.Extras || "[]"); } catch {}
  return `<div class="card"><div class="bar"><h3>Other charges for this call</h3><span class="grow"></span>${canMoney() || canOps() ? `<button class="btn" id="addExtra">Add a charge</button>` : ""}</div>
    <p class="small muted">Anything from the pricebook not covered by dockets, timesheets or provisions - after-hours attendance, waiting for vessel, crew transfers, cancellations, cargo inspections. Charged to the shipowner unless you choose someone else.</p>
    ${x.length ? `<table><thead><tr><th>Code</th><th>Description</th><th class="num">Qty</th><th>Charged to</th><th>Note</th><th></th></tr></thead><tbody>
      ${x.map((e, i) => `<tr><td>${esc(e.code)}</td><td>${esc(rateRow(e.code)?.Description || "")}</td><td class="num">${esc(e.qty)}</td><td>${esc(nameOf("clients", e.billTo) || "Shipowner")}</td><td>${esc(e.note)}</td>
        <td>${canOps() ? `<button class="btn sm danger" data-rmx="${i}">Remove</button>` : ""}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">None.</div>`}</div>`;
}
function wireExtras(c) {
  if (!c) return;
  let x = []; try { x = JSON.parse(c.Extras || "[]"); } catch {}
  const b = $("#addExtra"); if (b) b.onclick = async () => {
    const v = await formDialog("Add a charge", [["code", "Pricebook item", "code", null, { required: true, wide: true }], ["qty", "Quantity", "num", null, { required: true }],
      ["billTo", "Charge to (blank = shipowner)", "ref:clients"], ["cost", "Supplier cost (cost-plus items)", "num"], ["note", "Note on the invoice", "text", null, { wide: true }]], { qty: 1 });
    if (!v) return; x.push(v); await save("calls", c.ClientRef, { Extras: JSON.stringify(x) }); route();
  };
  $$("[data-rmx]").forEach(btn => btn.onclick = async () => { x.splice(+btn.dataset.rmx, 1); await save("calls", c.ClientRef, { Extras: JSON.stringify(x) }); route(); });
}

/* ---------------- Manifest ---------------- */
const CARGO_FIELDS = [
  ["Title", "Marks / container number", "text", null, { required: true }], ["Description", "Description"],
  ["Direction", "Discharge or load", "sel", CHOICES.DIRECTIONS], ["CargoKind", "Kind", "sel", CHOICES.CARGO_KINDS],
  ["Size", "Container size (ft)", "sel", ["", "10", "20", "40"]], ["Box", "Container full / empty", "sel", ["", "FCL", "MTY"]],
  ["ContType", "Container type", "sel", CONT_TYPES], ["OOG", "Out of gauge (OOG)", "yn"],
  ["Qty", "Pieces", "num"], ["Kg", "Total weight (kg)", "num"],
  ["LengthM", "Length per piece (m)", "num"], ["WidthM", "Width (m)", "num"], ["HeightM", "Height (m)", "num"], ["M3", "Total m3 (blank = L x W x H x pieces)", "num"],
  ["DG", "Dangerous goods", "yn"], ["Oversize", "Oversize", "yn"],
  ["ConsigneeRef", "Consignee / shipper (charged only on calls set to bill consignees)", "ref:clients"], ["LaydownRef", "Laydown area", "ref:laydowns"],
  ["CargoState", "Where it is", "sel", CHOICES.CARGO_STATES], ["Truck", "Client's truck (rego / driver)"],
  ["DateIn", "On the wharf from", "date"], ["DateOut", "Off the wharf (loaded / collected)", "date"],
  ["DDNo", "Delivery docket no"], ["ReceivedQty", "Pieces received", "num"], ["ReceivedBy", "Received / DD signed by"], ["ReceivedAt", "Received", "dt"],
  ["ShortShipFrom", "Short-shipped from (earlier call)"], ["Fault", "Fault (e.g. reefer not cooling, leaking, damaged) - alerts the office"],
  ["ReceivalNote", "Condition / discrepancies on receival", "note"], ["Notes", "Notes", "note"]];
function cargoFix(v) {
  if (v.CargoKind && v.CargoKind !== "Container") { v.ContType = ""; v.OOG = v.OOG === "Yes" ? "Yes" : "No"; }
  const n = RMCBill.num;
  if (!n(v.M3) && n(v.LengthM) && n(v.WidthM) && n(v.HeightM)) v.M3 = Math.round(n(v.LengthM) * n(v.WidthM) * n(v.HeightM) * (n(v.Qty) || 1) * 1000) / 1000;
  v.RT = v.CargoKind === "Container" ? null : RMCBill.revenueTonnes(v);
  if (v.CargoKind !== "Container") { v.Size = ""; v.Box = ""; }
  return v;
}
function manifestTab(c, head) {
  const rows = D.cargo.filter(x => x.CallRef === c.ClientRef);
  const boxes = rows.filter(x => x.CargoKind === "Container"), bb = rows.filter(x => x.CargoKind !== "Container");
  const rt = bb.reduce((s, x) => s + RMCBill.revenueTonnes(x), 0);
  page(`${head}<div class="card"><div class="bar"><h3>Manifest</h3><span class="grow"></span>
      ${["Discharge", "Load"].filter(d => rows.some(x => tallyDir(x) === d)).map(d => `<a class="btn" href="#/call/${esc(c.ClientRef)}/tally${d}">Stevedore tally (${d.toLowerCase()})</a>`).join("")}
    <a class="btn" href="#/labels/${esc(c.ClientRef)}">Print QR labels</a>
    ${canOps() ? `<button class="btn" id="impMeasure">Import Cargo Measure CSV</button><button class="btn" id="pasteMan">Paste manifest from Excel</button><button class="btn primary" id="addCargo">Add cargo line</button>` : ""}</div>
    <p class="small muted">${boxes.length} container lines (${boxes.reduce((s, x) => s + (RMCBill.num(x.Qty) || 1), 0)} boxes) · ${bb.length} breakbulk / machinery lines, ${rt.toFixed(3)} revenue tonnes ·
      Cargo with a consignee is charged to that consignee; the rest to ${esc(nameOf("clients", c.OwnerRef) || "the shipowner")}.</p>
    ${shortShipBanners(c)}
    ${rows.length ? cargoTable(rows, { call: false }) : `<div class="empty">No cargo yet. Add lines, paste the client's manifest from Excel, or import the Cargo Measure app's CSV.</div>`}</div>`);
  wireCargo(c);
  const a = $("#addCargo"); if (a) a.onclick = () => editCargo(null, c);
  const im = $("#impMeasure"); if (im) im.onclick = () => importMeasure(c);
  const pm = $("#pasteMan"); if (pm) pm.onclick = () => pasteManifest(c);
  const ci = $("#carryIn"); if (ci) ci.onclick = () => carryIn(c);
}
function cargoTable(rows, o = {}) {
  return `<table><thead><tr><th>Marks</th><th>Description</th>${o.call !== false ? "<th>Vessel call</th>" : "<th>Dir</th>"}<th>Kind</th><th class="num">Qty</th><th class="num">m3</th><th class="num">t</th><th class="num">RT</th>
    <th>Consignee / charged to</th><th>Laydown</th><th>Where</th><th>On wharf</th><th>Free storage</th></tr></thead><tbody>
    ${rows.map(x => { const s = freeInfo(x); return `<tr class="go" data-cargo="${esc(x.ClientRef)}">
      <td>${esc(x.Title)}${x._pending ? ' <span class="tag warn">waiting</span>' : ""}${x.MeasureRef ? ' <span class="tag info" title="Measured with the Cargo Measure app">measured</span>' : ""}${RMCBill.yes(x.DG) ? ' <span class="tag bad">DG</span>' : ""}${receivalTags(x)}</td>
      <td>${esc(x.Description)}</td>${o.call !== false ? `<td>${esc(callName(callOf(x.CallRef)))}</td>` : `<td>${esc(x.Direction)}</td>`}
      <td>${esc(x.CargoKind)}${x.CargoKind === "Container" ? ` ${esc(x.Size || "")} ${esc(x.ContType || "")} ${esc(x.Box || "")}` : ""}${RMCBill.yes(x.OOG) ? ' <span class="tag warn">OOG</span>' : ""}${x.TalliedAt ? ' <span class="tag ok" title="Tallied ' + esc(fmtDT(x.TalliedAt)) + '">tallied</span>' : ""}</td><td class="num">${esc(x.Qty ?? "")}</td>
      <td class="num">${x.M3 ? esc(RMCBill.num(x.M3).toFixed(2)) : ""}</td><td class="num">${x.Kg ? (RMCBill.num(x.Kg) / 1000).toFixed(2) : ""}</td>
      <td class="num">${x.CargoKind === "Container" ? "" : RMCBill.revenueTonnes(x).toFixed(2)}</td>
      <td>${x.ConsigneeRef ? esc(nameOf("clients", x.ConsigneeRef)) : ""}${billToOf(x) !== x.ConsigneeRef ? `${x.ConsigneeRef ? "<br>" : ""}<span class="small muted">billed to ${esc(nameOf("clients", billToOf(x)) || "shipowner")}</span>` : ""}</td>
      <td>${esc(nameOf("laydowns", x.LaydownRef))}</td><td>${esc(x.CargoState || "Expected")}</td>
      <td>${x.DateIn ? esc(fmtDate(x.DateIn)) + (x.DateOut ? " - " + esc(fmtDate(x.DateOut)) : "") : ""}</td>
      <td>${x.DateIn ? (s.chargeable ? tag(`${s.chargeable} day${s.chargeable === 1 ? "" : "s"} charged`, "bad") : tag(`free to ${fmtDate(s.freeUntil)}`, s.days >= RULES.FREE_STORAGE_DAYS - 1 ? "warn" : "ok")) : ""}</td></tr>`; }).join("")}
    </tbody></table>`;
}
function wireCargo(c) { $$("[data-cargo]").forEach(tr => tr.onclick = () => { const x = byRef("cargo", tr.dataset.cargo); editCargo(x, c || callOf(x.CallRef)); }); }
async function editCargo(x, c) {
  const row = x || { Direction: c?.Purpose === "Load" ? "Load" : "Discharge", CargoKind: "Container", Size: "20", Box: "FCL", Qty: 1, CargoState: "Expected", LaydownRef: c?.LaydownRef || "" };
  const fields = [...CARGO_FIELDS]; if (!c) fields.unshift(["CallRef", "Vessel call", "ref:calls"]);
  const v = await formDialog(x ? "Cargo line" : "Add cargo line", fields, row, { readOnly: !canOps(),
    intro: (x?.DDPhoto ? `<p class="small muted">Signed delivery docket photo: ${esc(x.DDPhoto)} (in the ${esc(LISTS.docs)} library).</p>` : "") + (x?.MeasureRef ? `<p class="small muted">Measured with the Cargo Measure app${x.MeasuredAt ? " on " + esc(localStamp(x.MeasuredAt)) : ""}${x.PhotoFile ? ", photo " + esc(x.PhotoFile) : ""}${x.Lat ? `, at <a href="https://maps.google.com/?q=${esc(x.Lat)},${esc(x.Lng)}" target="_blank" rel="noopener">${esc(x.Lat)}, ${esc(x.Lng)}</a>` : ""}.</p>` : ""),
    onDelete: x && canOps() ? () => remove("cargo", x.ClientRef).then(() => route()) : null });
  if (!v) return;
  if (v.DateIn && (!v.CargoState || v.CargoState === "Expected")) v.CargoState = "On wharf";
  await save("cargo", x?.ClientRef, cargoFix({ ...(c ? { CallRef: c.ClientRef } : {}), ...v, Source: x?.Source || "Entered" }), `Cargo ${v.Title}`);
  route();
}
/* Consignee names from a manifest -> client records (new consignees are added) */
async function consigneeRef(name) {
  name = String(name || "").trim(); if (!name) return "";
  const hit = D.clients.find(x => String(x.Title).trim().toLowerCase() === name.toLowerCase());
  if (hit) return hit.ClientRef;
  return (await save("clients", null, { Title: name, ClientType: "Consignee", PaymentDays: RULES.INVOICE_DUE_DAYS, DiscountPct: 0 }, `New consignee ${name}`)).ClientRef;
}
function pickFile(accept) {
  return new Promise(res => { const f = $("#filePick"); f.value = ""; f.accept = accept; f.onchange = () => res(f.files[0] || null); f.click(); });
}
/* The RMC Cargo Measure phone app's CSV export (or the web prototype's JSON) -> manifest lines */
async function importMeasure(c) {
  const file = await pickFile(".csv,.json,text/csv,application/json"); if (!file) return;
  const text = await file.text();
  let lines;
  try { lines = RMCImport.fromCargoMeasure(/^\s*[[{]/.test(text) ? [].concat(JSON.parse(text)) : RMCImport.parseCSV(text)); }
  catch (e) { return ask("That file couldn't be read: " + e.message, { no: false }); }
  if (!lines.length) return ask("No measured items were found in that file.", { no: false });
  const known = new Set(D.cargo.map(x => x.MeasureRef).filter(Boolean));
  const fresh = lines.filter(l => !l.MeasureRef || !known.has(l.MeasureRef));
  const callFor = l => c || D.calls.find(k => k.Title && l.RecordRef && k.Title.toLowerCase() === l.RecordRef.toLowerCase());
  const nocall = fresh.filter(l => !callFor(l));
  if (!(await ask(`${fresh.length} measured item${fresh.length === 1 ? "" : "s"} to add${lines.length - fresh.length ? ` (${lines.length - fresh.length} already imported, skipped)` : ""}` +
    (nocall.length ? `.\n${nocall.length} don't name a vessel call number (record ref) and will be left out.` : "") +
    `\nRevenue tonnes: ${fresh.reduce((s, l) => s + l.RT, 0).toFixed(2)}`, { yes: "Add them" }))) return;
  for (const l of fresh) {
    const k = callFor(l); if (!k) continue;
    await save("cargo", null, cargoFix({ ...l, CallRef: k.ClientRef, Direction: k.Purpose === "Load" ? "Load" : "Discharge", CargoState: "On wharf",
      DateIn: String(l.MeasuredAt || "").slice(0, 10) || today(), LaydownRef: k.LaydownRef || "" }), `Measured ${l.Title}`);
  }
  toast("Measured cargo added"); route();
}
async function pasteManifest(c) {
  const v = await formDialog("Paste the client's manifest", [["text", "Copy the rows from Excel, with the heading row, and paste them here", "note", null, { wide: true }]], {}, { cols: 1, ok: "Read it",
    intro: `<p class="small muted">Columns are matched by their headings: container number or marks, description, type (FCL / MTY / BB), size (20 FT), qty, length, width, height (metres, or mm), m3, weight (kg) or tonnes, consignee, hazardous (Y/N).</p>` });
  if (!v?.text) return;
  const lines = RMCImport.fromPastedManifest(RMCImport.parseCSV(v.text));
  if (!lines.length) return ask("No cargo lines were found. Include the heading row.", { no: false });
  const boxes = lines.filter(l => l.CargoKind === "Container").length;
  if (!(await ask(`${lines.length} lines: ${boxes} containers, ${lines.length - boxes} breakbulk. Add them to ${c.Title}?`, { yes: "Add them" }))) return;
  for (const l of lines) {
    const { ConsigneeName, ...f } = l;
    await save("cargo", null, cargoFix({ ...f, CallRef: c.ClientRef, ConsigneeRef: await consigneeRef(ConsigneeName), Direction: c.Purpose === "Load" ? "Load" : "Discharge",
      CargoState: "Expected", LaydownRef: c.LaydownRef || "" }), `Cargo ${l.Title}`);
  }
  toast("Manifest added"); route();
}

/* ---------------- Dockets, labour, provisions on a call ---------------- */
/* The fields of RMC's Daily Plant & Equipment Docket. Repair and breakdown hours are not charged. */
const DOCKET_FIELDS = () => [
  ["EquipRef", "Plant / equipment", "ref:equipment", null, { required: true }], ["Operator", "Operator / driver"],
  ["StartAt", "Start", "dt", null, { required: true }], ["EndAt", "Stop", "dt"], ["Standby", `Standby / delayed (${RULES.STANDBY_EQUIP_PCT}% of the rate)`, "yn"],
  ["Activity", "What it did"], ["BillToRef", "Customer - charge to (blank = shipowner)", "ref:clients"], ["Project", "Project name / number"],
  ["EngineStart", "Engine hours (start)", "num"], ["EngineFinish", "Engine hours (finish)", "num"], ["FuelLitres", "Fuel supplied (litres)", "num"],
  ["RepairHours", "Repair (hours, not charged)", "num"], ["BreakdownHours", "Breakdown (hours, not charged)", "num"], ["Defect", "Defect / damage found (alerts the office)"],
  ["PreHireCheck", "Pre-hire check complete", "yn"], ["OffHireCheck", "Off-hire check complete", "yn"], ["LashingCheck", "Load out / in lashing check", "yn"],
  ["PickUp", "Pick-up from"], ["DeliveryTo", "Delivery to"], ["Location", "Location"],
  ["CompletedBy", "Completed by"], ["CheckedBy", "Checked by (OIC)"], ["SupplierCost", "Subcontractor's cost (cost-plus)", "num"],
  ["Notes", "Remarks / comments (attachments, buckets, grabs or similar)", "note"]];
const engineHours = k => RMCBill.num(k.EngineFinish) > RMCBill.num(k.EngineStart) && RMCBill.num(k.EngineStart) ? Math.round((RMCBill.num(k.EngineFinish) - RMCBill.num(k.EngineStart)) * 10) / 10 : "";
function docketsTab(c, head) {
  const rows = D.dockets.filter(x => x.CallRef === c.ClientRef).sort((a, b) => String(a.StartAt).localeCompare(String(b.StartAt)));
  page(`${head}<div class="card"><div class="bar"><h3>Machinery dockets</h3><span class="grow"></span>${canOps() ? `<button class="btn primary" id="addDk">Add docket</button>` : ""}</div>
    <p class="small muted">RMC machinery is charged per ${RULES.EQUIP_BLOCK_MIN}-minute increment (minimum ${RULES.EQUIP_MIN_HOURS} hour, cranes ${RULES.CRANE_MIN_HOURS} hours). The load master starts and stops these on the tablet.</p>
    ${rows.length ? `<table><thead><tr><th>Docket</th><th>Equipment</th><th>Owner</th><th>Start</th><th>Stop</th><th class="num">Charged hours</th><th>Charge to</th><th>Activity</th><th></th></tr></thead><tbody>
      ${rows.map(k => { const eq = byRef("equipment", k.EquipRef), m = RMCBill.minutesBetween(k.StartAt, k.EndAt);
        return `<tr class="go" data-dk="${esc(k.ClientRef)}"><td>${esc(k.Title)}${k.InvoiceRef ? ' <span class="tag">invoiced</span>' : ""}</td><td>${esc(eq?.Title)}${RMCBill.yes(k.Standby) ? " " + tag("standby", "warn") : ""}</td><td>${esc(eq?.Owner || "")}</td>
        <td>${esc(fmtDT(k.StartAt))}</td><td>${k.EndAt ? esc(fmtDT(k.EndAt)) : tag("running", "ok")}</td>
        <td class="num">${k.EndAt ? RMCBill.equipmentHours(RMCBill.docketMinutes(k), /^CRANE/.test(k.RateCode || eq?.RateCode) ? RULES.CRANE_MIN_HOURS : RULES.EQUIP_MIN_HOURS) : ""}${engineHours(k) !== "" ? `<div class="small muted">meter ${engineHours(k)} h</div>` : ""}</td>
        <td>${esc(nameOf("clients", k.BillToRef || c.OwnerRef))}</td><td>${esc(k.Activity)}</td><td><a class="btn sm" href="#/docket/${esc(k.ClientRef)}">Print</a></td></tr>`; }).join("")}</tbody></table>` : `<div class="empty">No dockets yet.</div>`}</div>`);
  const add = $("#addDk"); if (add) add.onclick = () => editDocket(null, c);
  $$("[data-dk]").forEach(tr => tr.onclick = () => editDocket(byRef("dockets", tr.dataset.dk), c));
}
async function editDocket(k, c) {
  const v = await formDialog(k ? `Docket ${k.Title}` : "New docket", DOCKET_FIELDS(), k || { StartAt: nowStamp(), CompletedBy: me() }, { readOnly: !canOps() || !!k?.InvoiceRef,
    onDelete: k && !k.InvoiceRef && canOps() ? () => remove("dockets", k.ClientRef).then(() => route()) : null });
  if (!v) return;
  v.RateCode = byRef("equipment", v.EquipRef)?.RateCode || "";
  if (!k) { v.Title = RMCBill.nextNumber(D.dockets.map(x => x.Title), "DK", 5); v.CallRef = c?.ClientRef || ""; v.EnteredBy = me(); }
  await save("dockets", k?.ClientRef, v, `Docket ${v.Title || k.Title}`); route();
}
/* ---------------- Daily plant & equipment docket (printout) ---------------- */
PAGES.docket = { allowed: () => true, page: () => {
  const k = byRef("dockets", S.param); if (!k) { page(`<div class="card empty">That docket isn't here.</div>`); return; }   // also yard work with no vessel call
  docketPrint(k);
} };
function docketPrint(k) {
  const c = callOf(k.CallRef), eq = byRef("equipment", k.EquipRef) || {}, cust = nameOf("clients", k.BillToRef || c?.OwnerRef);
  const types = ["Truck", "Excavator", "Telehandler", "Forklift", "Crane"], et = String(eq.EquipType || "");
  const tick = on => `<span class="tick">${on ? "&#10003;" : ""}</span>`;
  const isType = t => t === "Truck" ? /truck/i.test(et) : et === t;
  const m = RMCBill.minutesBetween(k.StartAt, k.EndAt);
  const rem = [k.Activity, ...String(k.Notes || "").split(/\n/)].filter(x => String(x || "").trim());
  const row = (a, b) => `<div>${a}</div><div>${b ?? ""}</div>`;
  $("#main").innerHTML = `<div class="bar noprint"><a class="btn" href="${k.CallRef ? `#/call/${esc(k.CallRef)}/dockets` : "#/report"}">Back</a><button class="btn primary" onclick="print()">Print / save as PDF</button></div>
    <div class="inv docket">
      <div class="ihead"><div><img class="ilogo" src="assets/rmc-png-logo.png" alt=""></div><div class="title">RMC DAILY PLANT &amp; EQUIPMENT DOCKET<div style="font-size:16px">RMC DOCKET# ${esc(k.Title)}</div></div></div>
      <div class="iblocks">
        <div class="kv">${row("Customer", esc(cust))}${row("Plant / equipment ID", esc(eqName(eq)))}${row("Operator / driver", esc(k.Operator))}
          ${row("Project name / number", esc(k.Project || (c ? `${vesselOf(c)?.Title || ""} ${c.Title}` : "")))}${row("Date", esc(fmtDate(k.StartAt)))}
          ${row("Start / stop", `${esc(fmtDT(k.StartAt))} - ${esc(fmtDT(k.EndAt))}`)}${row("Fuel supplied (ltrs)", esc(k.FuelLitres))}${row("Repair (hours)", esc(k.RepairHours))}${row("Break down (hours)", esc(k.BreakdownHours))}</div>
        <div><div class="kv">${row("Engine hours (start)", esc(k.EngineStart))}${row("Engine hours (finish)", esc(k.EngineFinish))}${row("Total hours", engineHours(k))}</div>
          <div class="ititle" style="margin-top:10px">PLANT / EQUIPMENT TYPE &amp; CHECKS</div>
          <div class="checks">${types.map(t => `<div>${tick(isType(t))} ${t}</div>`).join("")}<div>${tick(!types.some(isType))} Other${!types.some(isType) && et ? " (" + esc(et) + ")" : ""}</div>
            <div>${tick(RMCBill.yes(k.PreHireCheck))} Pre hire check complete</div><div>${tick(RMCBill.yes(k.OffHireCheck))} Off hire check complete</div><div>${tick(RMCBill.yes(k.LashingCheck))} Load out / in lashing check</div></div></div>
      </div>
      <div class="ititle">REMARKS / COMMENTS (attachments, buckets, grabs or similar)</div>
      <table class="vt"><tbody>${[0, 1, 2, 3, 4, 5].map(i => `<tr><td style="width:30px">${i + 1}</td><td>${esc(rem[i] || "")}</td></tr>`).join("")}</tbody></table>
      <table class="vt"><thead><tr><th>Pick-up</th><th>Delivery to</th><th>Total time recorded (hrs)</th><th>Location</th></tr></thead>
        <tbody><tr><td>${esc(k.PickUp)}</td><td>${esc(k.DeliveryTo)}</td><td>${k.EndAt ? (m / 60).toFixed(2) : ""}</td><td>${esc(k.Location || nameOf("berths", c?.BerthRef))}</td></tr></tbody></table>
      <table class="vt sigt"><thead><tr><th></th><th>Name</th><th>Signature</th><th>Date</th></tr></thead><tbody>
        <tr><td><b>Completed by</b></td><td>${esc(k.CompletedBy || k.EnteredBy)}</td><td></td><td>${esc(fmtDate(k.EndAt || k.StartAt))}</td></tr>
        <tr><td><b>Checked by (OIC)</b></td><td>${esc(k.CheckedBy)}</td><td></td><td></td></tr></tbody></table>
      <div class="small" style="text-align:center;margin-top:14px">RMC PNG LTD · Terms and conditions of hire as printed on RMC's docket</div>
    </div>`;
}
const TS_FIELDS = () => [
  ["StaffName", "Name", "sel", () => [["", "—"], ...D.staff.filter(s => s.StaffStatus !== "Left").map(s => [s.Title, s.Title]), ["Stevedore gang", "Stevedore gang (shift)"]], { required: true }],
  ["RateCode", "Trade or shift (pricebook)", "code", r => /^(LAB|STV)-/.test(r.Title), { required: true }],
  ["StartAt", "Start", "dt", null, { required: true }], ["EndAt", "Finish", "dt"], ["Standby", "Standby / delayed", "yn"],
  ["Billable", "Charge it to the client", "yn", null, { def: "Yes" }], ["BillToRef", "Charge to (blank = shipowner)", "ref:clients"], ["Notes", "Task / notes", "note"]];
function labourTab(c, head) {
  const rows = D.timesheets.filter(x => x.CallRef === c.ClientRef).sort((a, b) => String(a.StartAt).localeCompare(String(b.StartAt)));
  const hrs = rows.reduce((s, t) => s + (t.EndAt ? RMCBill.minutesBetween(t.StartAt, t.EndAt) / 60 : 0), 0);
  page(`${head}<div class="card"><div class="bar"><h3>Labour and stevedoring shifts</h3><span class="grow"></span>${canOps() ? `<button class="btn primary" id="addTs">Add time</button>` : ""}</div>
    <p class="small muted">From the load master's timesheets. Hourly trades are charged per hour (rounded up to ${RULES.LABOUR_ROUND_MIN} minutes, minimum ${RULES.LABOUR_MIN_HOURS} hour); stevedoring shifts (after hours, Saturday, Sunday, public holiday) once per gang shift. ${hrs.toFixed(2)} hours logged.</p>
    ${rows.length ? `<table><thead><tr><th>Name</th><th>Trade / shift</th><th>Start</th><th>Finish</th><th class="num">Hours</th><th>Charged</th><th>Notes</th></tr></thead><tbody>
      ${rows.map(t => `<tr class="go" data-ts="${esc(t.ClientRef)}"><td>${esc(t.StaffName)}${t.InvoiceRef ? ' <span class="tag">invoiced</span>' : ""}</td><td>${esc(rateRow(t.RateCode)?.Description || t.RateCode)}</td>
        <td>${esc(fmtDT(t.StartAt))}</td><td>${t.EndAt ? esc(fmtDT(t.EndAt)) : tag("on shift", "ok")}</td>
        <td class="num">${t.EndAt ? (RMCBill.minutesBetween(t.StartAt, t.EndAt) / 60).toFixed(2) : ""}</td><td>${t.Billable === "No" ? "No" : esc(nameOf("clients", t.BillToRef || c.OwnerRef))}</td><td>${esc(t.Notes)}</td></tr>`).join("")}
    </tbody></table>` : `<div class="empty">No time recorded yet.</div>`}</div>`);
  const add = $("#addTs"); if (add) add.onclick = () => editTime(null, c);
  $$("[data-ts]").forEach(tr => tr.onclick = () => editTime(byRef("timesheets", tr.dataset.ts), c));
}
async function editTime(t, c) {
  const v = await formDialog(t?.ClientRef ? "Time" : "Add time", TS_FIELDS(), t || { StartAt: nowStamp(), Billable: "Yes" }, { readOnly: !canOps() || !!t?.InvoiceRef,
    onInput: box => { const n = box.querySelector("[name=StaffName]"), r = box.querySelector("[name=RateCode]"); const s = D.staff.find(x => x.Title === n.value); if (s?.RateCode && !r.value) r.value = s.RateCode; },
    onDelete: t?.ClientRef && !t.InvoiceRef && canOps() ? () => remove("timesheets", t.ClientRef).then(() => route()) : null });
  if (!v) return;
  v.WorkDate = String(v.StartAt).slice(0, 10);
  if (!t?.ClientRef) { v.CallRef = c?.ClientRef || ""; v.EnteredBy = me(); }
  await save("timesheets", t?.ClientRef, v, `Time ${v.StaffName}`); route();
}
const PROV_FIELDS = () => [
  ["Kind", "What", "sel", CHOICES.PROVISION_KINDS, { required: true }], ["Qty", "Quantity (litres, or m3 for waste)", "num", null, { required: true }],
  ["DeliveredAt", "Delivered", "dt"], ["DocketNo", "Docket / meter reading"], ["RateCode", "Pricebook item (blank = the usual one)", "code", r => /^(UT|SUB-WATER)/.test(r.Title)],
  ["SupplierCost", "Supplier's cost (cost-plus items e.g. fuel)", "num"], ["BillToRef", "Charge to (blank = shipowner)", "ref:clients"], ["Notes", "Notes", "note"]];
function provisionsTab(c, head) {
  const rows = D.provisions.filter(x => x.CallRef === c.ClientRef);
  page(`${head}<div class="card"><div class="bar"><h3>Fresh water, bunker fuel and waste</h3><span class="grow"></span>${canOps() ? `<button class="btn primary" id="addPv">Add</button>` : ""}</div>
    ${rows.length ? `<table><thead><tr><th>What</th><th class="num">Quantity</th><th>Delivered</th><th>Docket</th><th>Charge to</th><th>Notes</th></tr></thead><tbody>
      ${rows.map(p => `<tr class="go" data-pv="${esc(p.ClientRef)}"><td>${esc(p.Kind)}${p.InvoiceRef ? ' <span class="tag">invoiced</span>' : ""}</td><td class="num">${esc(p.Qty)}</td><td>${esc(fmtDT(p.DeliveredAt))}</td><td>${esc(p.DocketNo)}</td>
        <td>${esc(nameOf("clients", p.BillToRef || c.OwnerRef))}</td><td>${esc(p.Notes)}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">Nothing recorded.</div>`}</div>`);
  const add = $("#addPv"); if (add) add.onclick = () => editProvision(null, c);
  $$("[data-pv]").forEach(tr => tr.onclick = () => editProvision(byRef("provisions", tr.dataset.pv), c));
}
async function editProvision(p, c) {
  const v = await formDialog(p ? p.Kind : "Water, fuel or waste", PROV_FIELDS(), p || { Kind: "Fresh water", DeliveredAt: nowStamp() }, { readOnly: !canOps() || !!p?.InvoiceRef,
    onDelete: p && !p.InvoiceRef && canOps() ? () => remove("provisions", p.ClientRef).then(() => route()) : null });
  if (!v) return;
  if (!p) { v.CallRef = c.ClientRef; v.EnteredBy = me(); }
  v.Title = v.Kind;
  await save("provisions", p?.ClientRef, v, `${v.Kind} ${v.Qty}`); route();
}

/* ---------------- Billing pack: everything the office needs to invoice the call, printed together ----------------
   (the GM's step 8: berth application, finalised manifest, VOR, stevedoring tally, equipment dockets) */
const PACK_PARTS = [["bap", "Berth application"], ["manifest", "Finalised manifest"], ["vor", "Vessel operational report"], ["tally", "Stevedoring tally"], ["dockets", "Equipment dockets"]];
function billingPack(c) {
  const skip = S.packSkip ||= new Set();
  const grab = fn => { fn(); return $("#main .inv")?.outerHTML || ""; };
  const parts = [], dks = D.dockets.filter(k => k.CallRef === c.ClientRef).sort((a, b) => String(a.StartAt).localeCompare(String(b.StartAt)));
  if (!skip.has("bap")) parts.push(grab(() => berthAppPrint(c)));
  if (!skip.has("manifest")) parts.push(manifestPrint(c));
  if (!skip.has("vor")) parts.push(grab(() => vorPrint(c)));
  if (!skip.has("tally")) for (const d of ["Discharge", "Load"]) if (D.cargo.some(x => x.CallRef === c.ClientRef && tallyDir(x) === d)) parts.push(grab(() => tallyPrint(c, d)));
  if (!skip.has("dockets")) for (const k of dks) parts.push(grab(() => docketPrint(k)));
  const open = dks.filter(k => !k.EndAt).length + D.events.filter(e => e.CallRef === c.ClientRef && VOR[e.Kind]?.timed && !e.EndAt).length;
  $("#main").innerHTML = `<div class="bar noprint"><a class="btn" href="#/call/${esc(c.ClientRef)}">Back</a><button class="btn primary" onclick="print()">Print / save as PDF</button>
      ${PACK_PARTS.map(([k, l]) => `<label class="chk"><input type="checkbox" data-part="${k}" ${skip.has(k) ? "" : "checked"}> ${l}</label>`).join("")}</div>
    ${open ? `<div class="banner noprint">${open} docket(s) or report entries are not finished yet.</div>` : ""}
    <div class="pack">${parts.join("") || `<div class="card empty">Choose what goes in the pack.</div>`}</div>`;
  $$("[data-part]").forEach(cb => cb.onchange = () => { cb.checked ? skip.delete(cb.dataset.part) : skip.add(cb.dataset.part); billingPack(c); });
}
function manifestPrint(c) {
  const rows = D.cargo.filter(x => x.CallRef === c.ClientRef).sort((a, b) => String(a.Direction).localeCompare(String(b.Direction)) || String(a.CargoKind).localeCompare(String(b.CargoKind)));
  const n = RMCBill.num, ves = vesselOf(c);
  const box = rows.filter(x => x.CargoKind === "Container"), bb = rows.filter(x => x.CargoKind !== "Container");
  return `<div class="inv tally">
    <div class="ihead"><div><img class="ilogo" src="assets/rmcpkw-logo.png" alt=""><h1>${esc(RMC_ISSUER.NAME)}</h1></div><div class="title">FINALISED MANIFEST<div style="font-size:13px;font-weight:400;letter-spacing:0">${esc(c.Title)}</div></div></div>
    <div class="iblocks"><div class="kv"><div>Vessel / voyage:</div><div>${esc(ves?.Title || "")}${c.Voyage ? " / " + esc(c.Voyage) : ""}</div><div>Shipowner:</div><div>${esc(nameOf("clients", c.OwnerRef))}</div></div>
      <div class="kv"><div>Arrived:</div><div>${esc(fmtDT(c.ATA || c.ETA))}</div><div>Departed:</div><div>${esc(fmtDT(c.ATD || c.ETD))}</div></div></div>
    <table class="vt"><thead><tr><th>#</th><th>Marks / container</th><th>Description</th><th>Dir</th><th>Kind</th><th class="num">Qty</th><th class="num">m3</th><th class="num">t</th><th class="num">RT</th><th>Consignee / charged to</th><th>On / off wharf</th><th>DD / tally</th></tr></thead><tbody>
      ${rows.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.Title)}${RMCBill.yes(x.DG) ? " (DG)" : ""}</td><td>${esc(x.Description)}</td><td>${esc(x.Direction)}</td>
        <td>${esc(x.CargoKind)}${x.CargoKind === "Container" ? ` ${esc(x.Size || "")} ${esc(x.ContType || "")} ${esc(x.Box || "")}` : ""}</td><td class="num">${esc(x.ReceivedQty ?? x.Qty ?? "")}</td>
        <td class="num">${n(x.M3) ? n(x.M3).toFixed(2) : ""}</td><td class="num">${n(x.Kg) ? (n(x.Kg) / 1000).toFixed(2) : ""}</td><td class="num">${x.CargoKind === "Container" ? "" : RMCBill.revenueTonnes(x).toFixed(2)}</td>
        <td>${esc(nameOf("clients", x.ConsigneeRef) || nameOf("clients", c.OwnerRef))}</td><td>${esc(fmtDate(x.DateIn))}${x.DateOut ? " - " + esc(fmtDate(x.DateOut)) : ""}</td>
        <td>${x.DDNo ? "DD " + esc(x.DDNo) : ""}${x.TalliedAt ? (x.DDNo ? " · " : "") + "tallied " + esc(fmtDT(x.TalliedAt)) : ""}</td></tr>`).join("") || `<tr><td colspan="12">No cargo</td></tr>`}</tbody></table>
    <div class="small" style="margin-top:8px">${box.reduce((s, x) => s + (n(x.Qty) || 1), 0)} containers · ${bb.length} break bulk lines, ${bb.reduce((s, x) => s + RMCBill.revenueTonnes(x), 0).toFixed(2)} revenue tonnes</div>
  </div>`;
}

/* ---------------- Berth application and final arrival notice (printout, for signing) ---------------- */
function berthAppPrint(c) {
  const v = vesselOf(c) || {}, svc = (() => { try { return JSON.parse(c.Services || "{}"); } catch { return {}; } })();
  const yn = x => RMCBill.yes(x) ? "Y" : x === "No" ? "N" : "";
  const ynS = k => svc[k] ? "Y" : "N";
  const kv = pairs => `<table class="vt kvt"><tbody>${pairs.map(r => `<tr>${r.map(([a, b]) => `<td class="k">${a}</td><td>${b ?? ""}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const d = s => fmtDate(s), t = s => String(s || "").slice(11, 16);
  const two = (a, b) => (a ?? "") !== "" || (b ?? "") !== "" ? `${esc(a ?? "")} / ${esc(b ?? "")}` : "";
  const arr = c.ATA || c.ETA, dep = c.ATD || c.ETD, berth = byRef("berths", c.BerthRef);
  $("#main").innerHTML = `<div class="bar noprint"><a class="btn" href="#/call/${esc(c.ClientRef)}">Back</a><button class="btn primary" onclick="print()">Print / save as PDF</button></div>
    <div class="inv bap">
      <div class="ihead"><div><img class="ilogo" src="assets/rmcpkw-logo.png" alt=""><h1>${esc(RMC_ISSUER.NAME)}</h1><div>Onshore &amp; Offshore Project Services · Port Moresby, PNG</div></div>
        <div class="title">BERTH APPLICATION AND<br>FINAL ARRIVAL NOTICE<div style="font-size:13px;font-weight:400;letter-spacing:0">${esc(c.Title)}</div></div></div>
      <div class="ititle">VESSEL DETAILS (all information in metres and tons)</div>
      ${kv([[["Vessel name", esc(v.Title)], ["IMO number", esc(v.IMO)]], [["P&amp;I club", esc(v.PIClub)], ["Hull underwriter and location", esc(v.HullUnderwriter)]],
        [["LOA", esc(c.LOA || v.LOA)], ["Beam", esc(v.Beam)]], [["Bridge to bow", esc(v.BridgeToBow)], ["GRT / SDWT", two(v.GRT, v.DWT)]],
        [["Tanks gas free", yn(c.GasFree)], ["Inert gas system / operational", `${yn(c.InertGas)} / ${yn(c.InertGasOK)}`]],
        [["Security officer", esc(c.SecurityOfficer)], ["Contact no", esc(c.SecurityPhone)]], [["Current security level", esc(c.SecurityLevel)], ["", ""]]])}
      <div class="ititle">ARRIVAL / DEPARTURE INFORMATION (at berth, not pilot station)</div>
      ${kv([[["Arrival date", esc(d(arr))], ["Arrival time", esc(t(arr))]], [["Departure date", esc(d(dep))], ["Departure time", esc(t(dep))]],
        [["Berth no", esc(berth?.Title)], ["Alongside", esc(c.BerthSide || (berth?.BerthType === "Ramp" ? "Ramp" : ""))]],
        [["No of tugs", esc(c.Tugs)], ["Line boats", yn(c.LineBoats)]], [["PNGPCL pilot", yn(c.Pilot)], ["Master exempt", yn(c.MasterExempt)]],
        [["Bow thruster", yn(c.BowThruster)], ["Stern thruster", yn(c.SternThruster)]], [["Last port", esc(c.LastPort)], ["Next port", esc(c.NextPort)]]])}
      <div class="ititle">CARGO INFORMATION</div>
      ${kv([[["Discharge TEU / FEU", two(c.DischargeTEU, c.DischargeFEU)], ["Discharge B/B tons / liquids tons", two(c.DischargeBB, c.DischargeLiquidT)]],
        [["Load TEU / FEU", two(c.LoadTEU, c.LoadFEU)], ["Load B/B tons / liquids tons", two(c.LoadBB, c.LoadLiquidT)]],
        [["Oversize cargo", yn(c.OversizeCargo)], ["Stevedores", ynS("stevedores")]], [["Shore crane required", yn(c.ShoreCrane)], ["Dangerous goods on board", yn(c.DGOnBoard) + (RMCBill.yes(c.DGOnBoard) ? " (separate DG notification required)" : "")]]])}
      <div class="ititle">GENERAL SERVICES REQUIRED</div>
      ${kv([[["Bunkers required", ynS("bunkers")], ["Supplier", esc(c.BunkerSupplier)]], [["Water supply", ynS("water")], ["Supplier", esc(c.WaterSupplier)]],
        [["Waste disposal", ynS("waste")], ["Domestic / international", esc(c.WasteType)]], [["Engine immobilisation", yn(c.EngineImmob)], ["Hot works", yn(c.HotWorks)]],
        [["Mooring gang / security", `${ynS("mooring")} / ${ynS("security")}`], ["Other port services", esc(c.OtherServices)]]])}
      <div class="small" style="margin-top:10px">The applicant acknowledges and agrees that: 1. It has the customer's authority to lodge this berth application and bind the customer to the terms and conditions herein.
        2. The information is true and correct. 3. That upon lodgement the applicant agrees to the terms and conditions herein.<br><b>NOTE: Vessels that collide with the wharf structure and cause damage will be billed for damages caused.</b></div>
      <div class="ititle">APPLICANT</div>
      ${kv([[["Name of agency / vessel owner", esc(nameOf("clients", c.AgentRef) || nameOf("clients", c.OwnerRef))], ["Name of authorised person", esc(c.Applicant)]],
        [["Phone no (day)", esc(c.ApplicantPhone)], ["Phone no (A/H)", esc(c.ApplicantPhoneAH)]], [["Signature of authorised person", ""], ["For and on behalf of vessel owner", esc(nameOf("clients", c.OwnerRef))]]])}
    </div>`;
}

/* ---------------- Stevedore tally (RMC's Stevedoring Report Form), one per direction ---------------- */
const tallyDir = x => x.Direction === "Discharge" ? "Discharge" : "Load";          // backloads go on the loading tally
function tallyPrint(c, dir) {
  const all = D.cargo.filter(x => x.CallRef === c.ClientRef && tallyDir(x) === dir);
  const done = all.filter(x => x.TalliedAt || ["Loaded", "Discharged", "Collected"].includes(x.CargoState) || (dir === "Discharge" && x.DateIn));
  const rows = S.tallyAll ? all : done, boxes = rows.filter(x => x.CargoKind === "Container"), bb = rows.filter(x => x.CargoKind !== "Container");
  const stamps = rows.map(x => x.TalliedAt).filter(Boolean).sort();
  const ves = vesselOf(c), n = RMCBill.num, r2 = v => v ? Math.round(v * 100) / 100 : "";
  const kgTxt = x => n(x.Kg) ? `${(n(x.Kg) / 1000).toFixed(2)} t` : "";
  const remark = x => [x.Direction === "Backload" ? "Backload unit" : "", x.ConsigneeRef ? nameOf("clients", x.ConsigneeRef) : "", RMCBill.yes(x.DG) ? "DG" : "", x.ReceivalNote || "", !x.TalliedAt && S.tallyAll && !done.includes(x) ? "not tallied" : ""].filter(Boolean).join(" · ");
  const tick = on => `<span class="tick">${on ? "&#10003;" : ""}</span>`;
  $("#main").innerHTML = `<div class="bar noprint"><a class="btn" href="#/call/${esc(c.ClientRef)}/manifest">Back</a><button class="btn primary" onclick="print()">Print / save as PDF</button>
      <label class="chk"><input type="checkbox" id="tAll" ${S.tallyAll ? "checked" : ""}> Show every manifest line (${all.length}), not only the ${done.length} tallied</label></div>
    <div class="inv tally">
      <div class="ihead"><div><img class="ilogo" src="assets/rmc-png-logo.png" alt=""></div><div class="title">STEVEDORING REPORT FORM</div></div>
      <div class="iblocks">
        <div class="kv"><div>Vessel &amp; voyage:</div><div>${esc(String(ves?.Title || "").toUpperCase())}${c.Voyage ? " / " + esc(c.Voyage) : ""}</div><div>Client:</div><div>${esc(String(nameOf("clients", c.OwnerRef)).toUpperCase())}</div></div>
        <div class="kv"><div>Operation start:</div><div>${esc(fmtDT(stamps[0] || c.ATA))}</div><div>Operation end:</div><div>${esc(fmtDT(stamps[stamps.length - 1] || c.ATD))}</div></div>
      </div>
      <div class="ititle">DETAILS OF CARGO &nbsp; ${tick(dir === "Load")} LOADING &nbsp; ${tick(dir === "Discharge")} DISCHARGE</div>
      <table class="vt"><thead><tr><th>SN</th><th>Container prefixes</th><th>Size</th><th>Type</th><th>Status</th><th>OOG-Y/N</th><th class="num">Weight</th><th>Remarks</th></tr></thead><tbody>
        ${boxes.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.Title)}</td><td>${esc(x.Size)}</td><td>${esc(x.ContType || "GP")}</td><td>${esc(x.Box === "MTY" ? "MT" : x.Box || "")}</td>
          <td>${RMCBill.yes(x.OOG) ? "Y" : "N"}</td><td class="num">${esc(kgTxt(x))}</td><td>${esc(remark(x))}</td></tr>`).join("") || `<tr><td colspan="8" class="muted">No containers</td></tr>`}</tbody></table>
      ${bb.length ? `<table class="vt"><thead><tr><th>SN</th><th>Break bulk details</th><th class="num">Qty</th><th class="num">L</th><th class="num">W</th><th class="num">H</th><th class="num">CBM</th><th class="num">Weight</th><th>Remarks</th></tr></thead><tbody>
        ${bb.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.Description || x.Title)}${x.Description && x.Title !== x.Description ? ` <span class="small">(${esc(x.Title)})</span>` : ""}</td>
          <td class="num">${esc(x.ReceivedQty ?? x.Qty ?? "")}</td><td class="num">${esc(r2(n(x.LengthM)))}</td><td class="num">${esc(r2(n(x.WidthM)))}</td><td class="num">${esc(r2(n(x.HeightM)))}</td>
          <td class="num">${n(x.M3) ? n(x.M3).toFixed(2) : ""}</td><td class="num">${esc(kgTxt(x))}</td><td>${esc(remark(x))}</td></tr>`).join("")}</tbody></table>` : ""}
      <div class="small" style="margin-top:8px">${boxes.length} container${boxes.length === 1 ? "" : "s"} · ${bb.length} break bulk line${bb.length === 1 ? "" : "s"}, ${bb.reduce((s, x) => s + (n(x.ReceivedQty ?? x.Qty) || 0), 0)} pieces</div>
      <div class="sig"><div>Prepared by: <b>${esc(String(c.VORClerk || rows.find(x => x.TalliedBy)?.TalliedBy || "").toUpperCase())}</b><br>RMC PNG WHARF CLERK<br>Signature: ____________________</div>
        <div>Vessel master / client rep: ${esc(c.VORRep || "____________________")}<br><br>Signature: ____________________</div></div>
    </div>`;
  $("#tAll").onchange = e => { S.tallyAll = e.target.checked; route(); };
}

/* =====================================================================
   VESSEL OPERATIONAL REPORT (VOR) - the clerk's timed record of the call,
   in the layout of RMC's own VOR: pre-start (toolbox) meeting, berth and
   unberth times, operations by day (gear fitted, first / last lift, lunch,
   holds, restows), delays D1 / D2 and stevedore delays with their causes,
   signed by the clerk in charge and the vessel master / client rep.
   A delay marked "charge it" is billed as stevedores on standby (STV-STANDBY).
   ===================================================================== */
const VOR = Object.fromEntries(CHOICES.VOR_KINDS.map(([k, text, timed]) => [k, { text, timed }]));
const eventsOf = c => D.events.filter(e => e.CallRef === c.ClientRef).sort((a, b) => String(a.EventAt).localeCompare(String(b.EventAt)));
const vorText = (kind, c) => { const t = VOR[kind]?.text || ""; return /^Load/.test(c?.Purpose || "") ? t.replace("discharge commences", "loading commences").replace("discharge complete", "loading complete") : t; };
const hhmmOf = s => String(s || "").slice(11, 16).replace(":", "");
const vorTime = e => !e.EventAt ? "" : !e.EndAt ? `${hhmmOf(e.EventAt)}hrs`
  : String(e.EndAt).slice(0, 10) === String(e.EventAt).slice(0, 10) ? `${hhmmOf(e.EventAt)}-${hhmmOf(e.EndAt)}hrs` : `${hhmmOf(e.EventAt)}hrs - ${fmtDT(e.EndAt)}`;
const DAYNAME = d => ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay()];
const eventMins = es => es.reduce((m, e) => m + (e.EndAt ? RMCBill.minutesBetween(e.EventAt, e.EndAt) : 0), 0);
const EVENT_FIELDS = () => [
  ["Kind", "What", "sel", CHOICES.VOR_KINDS.map(k => k[0]), { required: true }], ["EventAt", "Time (start)", "dt", null, { required: true }],
  ["Title", "Particulars (as it reads on the report)", "text", null, { required: true, wide: true }],
  ["EndAt", "Finished (toolbox, lunch, hold, restow, delay)", "dt"],
  ["Chargeable", "Delay: charge the client for stevedores on standby", "yn"], ["BillToRef", "Charge to (blank = shipowner)", "ref:clients"], ["Notes", "Notes (not printed)", "note"]];
async function editEvent(e, c, preset = {}) {
  const row = e || { Kind: "Other", EventAt: nowStamp(), Chargeable: "No", ...preset };
  if (!e && !row.Title) row.Title = vorText(row.Kind, c);
  let lastKind = row.Kind;
  const v = await formDialog(e ? "Operational report entry" : `Add to the operational report${preset.Kind ? ": " + preset.Kind : ""}`, EVENT_FIELDS(), row, {
    readOnly: !canOps() || !!e?.InvoiceRef,
    onInput: box => { const k = box.querySelector("[name=Kind]"), t = box.querySelector("[name=Title]");
      if (k.value !== lastKind) { if (!t.value || t.value === vorText(lastKind, c)) t.value = vorText(k.value, c); lastKind = k.value; } },
    onDelete: e && !e.InvoiceRef && canOps() ? () => remove("events", e.ClientRef).then(() => route()) : null });
  if (!v) return;
  if (v.Kind !== "Delay") v.Chargeable = "No";
  if (v.EndAt && v.EndAt < v.EventAt) return ask("The finish time is before the start time.", { no: false });
  if (!e) { v.CallRef = c.ClientRef; v.EnteredBy = me(); }
  await save("events", e?.ClientRef, v, `VOR ${v.Kind}`); route();
}
function vorTab(c, head) {
  const es = eventsOf(c), delays = es.filter(e => e.Kind === "Delay");
  const days = [...new Set(es.map(e => String(e.EventAt).slice(0, 10)))];
  const chMins = eventMins(delays.filter(e => RMCBill.yes(e.Chargeable)));
  page(`${head}<div class="card"><div class="bar"><h3>Vessel operational report</h3><span class="grow"></span>
      ${canOps() ? `<button class="btn primary" id="addEv">Add entry</button>` : ""}<a class="btn" href="#/call/${esc(c.ClientRef)}/vorprint">Print VOR</a></div>
    <p class="small muted">The clerk's record of the call, kept on the load master tablet as it happens or typed in afterwards. Berth and unberth times come from the berth application (arrived / departed).
      ${delays.length ? `Delays: ${(eventMins(delays) / 60).toFixed(2)} h, of which ${(chMins / 60).toFixed(2)} h charged as stevedores on standby.` : ""}</p>
    <form id="vorHead" class="grid3">
      ${fieldHTML(["VORClerk", "Clerk in charge"], c.VORClerk || (canOps() ? me() : ""))}${fieldHTML(["VORRep", "Vessel master / client rep"], c.VORRep)}${fieldHTML(["Voyage", "Voyage no"], c.Voyage)}
      <label>Berth time<input type="text" value="${esc(fmtDT(c.ATA))}" disabled></label><label>Unberth time<input type="text" value="${esc(fmtDT(c.ATD))}" disabled></label>
      ${canOps() ? `<label>&nbsp;<button class="btn">Save</button></label>` : ""}</form>
    ${es.length ? `<table><thead><tr><th>Time</th><th>What</th><th>Particulars</th><th></th></tr></thead><tbody>
      ${days.map(d => `<tr class="sub"><td colspan="4"><b>${esc(DAYNAME(d))} ${esc(fmtDate(d))}</b></td></tr>
        ${es.filter(e => String(e.EventAt).startsWith(d)).map(e => `<tr class="go" data-ev="${esc(e.ClientRef)}"><td class="nowrap">${esc(vorTime(e))}</td><td>${esc(e.Kind)}</td><td>${esc(e.Title)}</td>
          <td>${e._pending ? '<span class="tag warn">waiting</span> ' : ""}${VOR[e.Kind]?.timed && !e.EndAt ? tag("not finished", "warn") : ""}${e.Kind === "Delay" ? (RMCBill.yes(e.Chargeable) ? tag("charged", "bad") : tag("not charged", "")) : ""}${e.InvoiceRef ? ' <span class="tag">invoiced</span>' : ""}</td></tr>`).join("")}`).join("")}
    </tbody></table>` : `<div class="empty">Nothing recorded yet. The load master adds entries from the tablet (toolbox, gear fitted, first lift, lunch, holds, delays, last lift) or you can add them here.</div>`}</div>`);
  if (!canOps()) $$("#vorHead input").forEach(el => el.disabled = true);
  $("#vorHead").onsubmit = async ev => { ev.preventDefault(); if (!canOps()) return;
    const f = ev.target; await save("calls", c.ClientRef, { VORClerk: f.VORClerk.value.trim(), VORRep: f.VORRep.value.trim(), Voyage: f.Voyage.value.trim() }, "Operational report"); toast("Saved"); route(); };
  const a = $("#addEv"); if (a) a.onclick = () => editEvent(null, c);
  $$("[data-ev]").forEach(tr => tr.onclick = () => editEvent(byRef("events", tr.dataset.ev), c));
}
function vorPrint(c) {
  const es = eventsOf(c), ves = vesselOf(c), delays = es.filter(e => e.Kind === "Delay");
  const tool = es.filter(e => e.Kind === "Toolbox"), moves = es.filter(e => e.Kind === "Berth shift");
  const ops = es.filter(e => !["Toolbox", "Delay", "Berth shift"].includes(e.Kind));
  const days = [...new Set(es.map(e => String(e.EventAt).slice(0, 10)))];
  const dshort = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const dateTxt = days.length ? days.map(dshort).join(", ") + "/" + days[days.length - 1].slice(2, 4) : "";
  const dl = i => delays[i] ? [vorTime({ EventAt: delays[i].EventAt }), delays[i].EndAt ? (String(delays[i].EndAt).slice(0, 10) === String(delays[i].EventAt).slice(0, 10) ? `${hhmmOf(delays[i].EndAt)}hrs` : fmtDT(delays[i].EndAt)) : ""] : ["", ""];
  const signed = c.ATD ? fmtDate(c.ATD) : days.length ? fmtDate(days[days.length - 1]) : "";
  $("#main").innerHTML = `<div class="bar noprint"><a class="btn" href="#/call/${esc(c.ClientRef)}/vor">Back</a><button class="btn primary" onclick="print()">Print / save as PDF</button></div>
    <div class="inv vor">
      <div class="ihead"><div><img class="ilogo" src="assets/rmcpkw-logo.png" alt=""><h1>${esc(RMC_ISSUER.NAME)}</h1></div><div class="title">VESSEL OPERATIONAL REPORT</div></div>
      <div class="iblocks">
        <div class="kv"><div>Client:</div><div>${esc(String(nameOf("clients", c.OwnerRef)).toUpperCase())}</div><div>Vessel / voyage:</div><div>${esc(String(ves?.Title || "").toUpperCase())}${c.Voyage ? " / " + esc(c.Voyage) : ""}</div></div>
        <div class="kv"><div>Date:</div><div>${esc(dateTxt)}</div><div>Berth:</div><div>${esc(nameOf("berths", c.BerthRef))}</div><div>Call:</div><div>${esc(c.Title)}</div></div>
      </div>
      <table class="vt"><thead><tr><th></th><th>D1</th><th>D2</th></tr></thead><tbody>
        <tr><td><b>Time delay start</b></td><td>${esc(dl(0)[0])}</td><td>${esc(dl(1)[0])}</td></tr><tr><td><b>Time delay end</b></td><td>${esc(dl(0)[1])}</td><td>${esc(dl(1)[1])}</td></tr></tbody></table>
      <div class="sig"><div><b>Clerk in charge:</b> ${esc(c.VORClerk)}<br>Signature: ____________________<br>Date: ${esc(signed)}</div>
        <div><b>Vessel master / client rep:</b> ${esc(c.VORRep)}${c.VORRep ? "" : "____________________"}<br>Signature: ____________________<br>Date: ____________________</div></div>
      <div class="ititle">BERTH INFORMATION</div>
      <table class="vt"><tbody><tr><td style="width:180px"><b>Berth time</b></td><td>${c.ATA ? `${esc(dshort(c.ATA))} @${esc(hhmmOf(c.ATA))}hrs vessel alongside ${esc(nameOf("berths", c.BerthRef))} and secured.` : ""}</td></tr>
        <tr><td><b>Unberth time</b></td><td>${c.ATD ? `${esc(dshort(c.ATD))} @${esc(hhmmOf(c.ATD))}hrs vessel departed.` : ""}</td></tr>
        <tr><td><b>Vessel movement (berth to berth)</b></td><td>${moves.map(e => `${esc(fmtDT(e.EventAt))} ${esc(e.Title)}`).join("<br>")}</td></tr></tbody></table>
      <div class="ititle">PRE-START MEETING</div>
      <table class="vt"><thead><tr><th style="width:120px">Date</th><th style="width:110px">Start</th><th style="width:110px">Finish</th><th>Particulars</th></tr></thead><tbody>
        ${(tool.length ? tool : [{}]).map(e => `<tr><td>${esc(fmtDate(e.EventAt))}</td><td>${e.EventAt ? esc(hhmmOf(e.EventAt)) + "hrs" : ""}</td><td>${e.EndAt ? esc(hhmmOf(e.EndAt)) + "hrs" : ""}</td><td>${esc(e.Title)}</td></tr>`).join("")}</tbody></table>
      <div class="ititle">OPERATION INFORMATION</div>
      <table class="vt"><thead><tr><th style="width:170px">Time</th><th>Particulars</th></tr></thead><tbody>
        ${days.filter(d => ops.some(e => String(e.EventAt).startsWith(d))).map(d => `<tr class="day"><td>**********</td><td><b>${esc(DAYNAME(d))} ${esc(fmtDate(d))}</b></td></tr>
          ${ops.filter(e => String(e.EventAt).startsWith(d)).map(e => `<tr><td>${esc(vorTime(e))}</td><td>${esc(e.Title)}</td></tr>`).join("")}`).join("") || `<tr><td></td><td></td></tr>`}</tbody></table>
      <div class="ititle">DELAYS / STANDBY - STEVEDORES</div>
      <table class="vt"><thead><tr><th style="width:60px">Delay</th><th style="width:170px">Time</th><th>Causes of delay</th><th class="num" style="width:70px">Hours</th></tr></thead><tbody>
        ${[...delays, ...Array(Math.max(0, 2 - delays.length)).fill(null)].map((e, i) => `<tr><td>${i + 1}</td><td>${e ? esc(fmtDate(e.EventAt).slice(0, 5)) + " " + esc(vorTime(e)) : ""}</td><td>${e ? esc(e.Title) : ""}</td>
          <td class="num">${e?.EndAt ? (RMCBill.minutesBetween(e.EventAt, e.EndAt) / 60).toFixed(2) : ""}</td></tr>`).join("")}</tbody></table>
    </div>`;
}

/* ---------------- Cargo status for the chat group, and the readiness to load ----------------
   The wharf rule: all load cargo at the wharf before loading starts (no loading and
   receiving at the same time). Cargo left on the wharf when a vessel sails is
   short-shipped: it is added to a later call from that call's manifest. */
const callCargo = c => D.cargo.filter(x => x.CallRef === c.ClientRef);
function readyTag(c) {
  const r = RMCStatus.readiness(callCargo(c));
  if (r.none || !OPEN_CALL(c)) return "";
  return r.ok ? tag(`Load cargo all in (${r.total})`, "ok") : tag(`Load cargo in: ${r.ready} of ${r.total}`, "bad");
}
function readyLine(c) {
  const r = RMCStatus.readiness(callCargo(c));
  if (r.none || r.ok || !OPEN_CALL(c)) return "";
  const late = c.CargoCutoff && nowStamp() > c.CargoCutoff;
  return `<div class="banner${late ? " err" : ""}">Not ready to load: ${r.outstanding.length} still to come (${esc(r.outstanding.map(x => x.Title).join(", "))})${c.CargoCutoff ? `. Cut-off ${esc(fmtDT(c.CargoCutoff))}${late ? " has passed" : ""}` : ""}.</div>`;
}
async function loadGate(c) {
  const r = RMCStatus.readiness(callCargo(c));
  if (r.ok || r.none || S.gateOk === c.ClientRef) return true;
  if (!(await ask(`Not all load cargo is at the wharf: ${r.ready} of ${r.total} in.\nStill to come: ${r.outstanding.map(x => x.Title).join(", ")}.\n\nThe wharf rule is all cargo in before loading starts. Start loading anyway? This is noted on the operational report.`, { title: "Cargo not all in", yes: "Load anyway" }))) return false;
  S.gateOk = c.ClientRef;
  raiseAlert({ kind: "loadEarly", text: `${callName(c)}: loading started with ${r.ready} of ${r.total} load units at the wharf (still to come: ${r.outstanding.map(x => x.Title).join(", ")})`, key: `early:${c.ClientRef}`, callRef: c.ClientRef, link: `#/call/${c.ClientRef}/vor` });
  await save("events", null, { Kind: "Other", EventAt: nowStamp(), Chargeable: "No", CallRef: c.ClientRef, EnteredBy: me(),
    Title: `Loading started before all cargo was at the wharf (${r.ready} of ${r.total} in; still to come: ${r.outstanding.map(x => x.Title).join(", ")}).` }, "Noted on the report");
  return true;
}
function statusTextOf(c, o = {}) {
  return RMCStatus.statusText(callCargo(c), { title: RMC_TABLET.STATUS_TITLE || "Cargo at the wharf", vessel: vesselOf(c)?.Title || "", callName: c.Title, purpose: c.Purpose,
    when: c.LoadFrom ? fmtDT(c.LoadFrom) : "", cutoff: c.CargoCutoff ? fmtDT(c.CargoCutoff) : "", asAt: fmtDT(nowStamp()),
    consignee: ref => nameOf("clients", ref), owner: nameOf("clients", c.OwnerRef), breakbulk: o.breakbulk });
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch { const a = $("#waText"); if (!a) return false; a.select(); try { return document.execCommand("copy"); } catch { return false; } }
}
/* A text to copy or share to WhatsApp. make(box) builds it; extra = more inputs above the text.
   keep (the daily briefs) = { key(box), get(key), put(key, text), refresh() }: changes to the text are saved and
   shown again next time. put(key, "") goes back to the live text. */
function shareDialog(title, make, o = {}) {
  const keep = o.keep;
  const p = formDialog(title, [], {}, { ok: "Copy", cols: 1,
    intro: `${o.intro ? `<p class="small muted">${o.intro}</p>` : ""}${o.extra || ""}
      ${keep ? `<p class="small" id="waKept" hidden></p>` : ""}
      <textarea id="waText" rows="${o.rows || 16}" style="width:100%;font-family:inherit"></textarea>
      <p>${keep ? `<button type="button" class="btn" id="waSave">Save changes</button> ` : ""}<button type="button" class="btn" id="waShare">Share to WhatsApp</button> <span class="small muted">${keep ? "Changes are also saved when you copy or share." : "You can change the text before copying."}</span></p>` });
  const box = $("#dlgB"), ta = $("#waText");
  let key = "", shown = "";                                  // what the text was filled for, and with
  const dirty = () => ta.value !== shown;
  const fill = () => {
    key = keep ? keep.key(box) : "";
    const kept = keep?.get(key);
    ta.value = kept ? kept.text : make(box); shown = ta.value;
    if (!keep) return;
    $("#waKept").hidden = !kept;
    $("#waKept").innerHTML = kept ? `Edited by ${esc(kept.by)}, ${esc(fmtDT(kept.at))}. Anything recorded in the app since then isn't in this text. <button type="button" class="btn sm" id="waLive">Start again from live information</button>` : "";
    if (kept) $("#waLive").onclick = async () => {
      if (!(await ask("Replace the edited text with the live information from the app?", { yes: "Replace" }))) return;
      await keep.put(key, ""); fill();
    };
  };
  const keepNow = async () => {
    if (!keep || !dirty()) return false;
    const text = ta.value; shown = text;
    await keep.put(key, text); return true;
  };
  fill();
  $$("#dlgB [data-refill]").forEach(el => el.onchange = async () => {
    if (keep && dirty() && await ask("Save your changes to this text first?", { title: "Changes not saved", yes: "Save", no: "Don't save" })) await keepNow();
    fill();
  });
  if (keep) {
    $("#waSave").onclick = async () => { const did = await keepNow(); if (did) fill(); toast(did ? "Saved" : "No changes to save"); };
    keep.refresh().then(() => { if (ta.isConnected && !dirty()) fill(); }).catch(e => console.warn("saved briefs", e));
  }
  $("#waShare").onclick = async () => {
    const t = ta.value;
    keepNow().then(did => { if (did && ta.isConnected && !dirty()) fill(); });      // not awaited: sharing must follow the tap directly
    if (navigator.share) { try { await navigator.share({ text: t }); return; } catch (e) { if (e?.name === "AbortError") return; } }
    window.open("https://wa.me/?text=" + encodeURIComponent(t), "_blank", "noopener");
  };
  p.then(async v => {
    if (!v) return;
    const copied = await copyText(ta.value);
    await keepNow();
    toast(copied ? "Copied - paste it into the WhatsApp group" : "Select the text and copy it");
  });
}
function statusDialog(c) {
  shareDialog(`Cargo status · ${vesselOf(c)?.Title || ""} ${c.Title}`, box => statusTextOf(c, { breakbulk: box.querySelector("#waBB").checked }), {
    intro: "Live from the manifest, grouped by consignee. Copy it and paste it into the WhatsApp group, or share it straight to WhatsApp.",
    extra: `<label class="chk"><input type="checkbox" id="waBB" data-refill checked> Include break bulk lines</label>` });
}
/* ---------------- Daily wharf brief (morning) and wharf ops today (evening) ---------------- */
const LAYUP = c => /lay-?up/i.test(c.Purpose || "");
function briefCall(c) {
  const rows = callCargo(c);
  return { name: vesselOf(c)?.Title || c.Title, purpose: c.Purpose, status: c.CallStatus, eta: c.ETA, etd: c.ETD, ata: c.ATA, atd: c.ATD, note: c.BriefNote || "",
    owner: nameOf("clients", c.OwnerRef), layup: LAYUP(c), ready: RMCStatus.readiness(rows),
    dischargeLeft: rows.filter(x => x.Direction === "Discharge" && !x.DateIn && !["Collected", "Discharged"].includes(x.CargoState)).length };
}
function briefInput(date) {
  const calls = D.calls.filter(c => c.CallStatus !== "Cancelled" && (OPEN_CALL(c) || (c.ATD && String(c.ATD).slice(0, 10) >= addDays(date, -1))));
  const groups = new Map();
  for (const x of D.cargo.filter(x => x.Direction === "Discharge" && onWharf(x))) {
    const v = vesselOf(callOf(x.CallRef))?.Title || "Other";
    const g = groups.get(v) || { vessel: v, units: 0, past: 0 };
    g.units += RMCBill.num(x.Qty) || 1; if (freeInfo(x).chargeable) g.past += RMCBill.num(x.Qty) || 1; groups.set(v, g);
  }
  const ops = D.opsLog.filter(l => l.LogDate === date && l.OpsStatus !== "Completed").map(l => `${l.Title}${l.OperationType ? ", " + l.OperationType.toLowerCase() : ""}`);
  return { date, calls: calls.map(briefCall), backloads: [...groups.values()], ops };
}
function eveningInput(date) {
  const on = s => String(s || "").slice(0, 10) === date;
  const calls = D.calls.filter(c => c.CallStatus !== "Cancelled").map(c => {
    const rows = callCargo(c);
    return { name: vesselOf(c)?.Title || c.Title, ata: c.ATA, atd: c.ATD,
      events: D.events.filter(e => e.CallRef === c.ClientRef && on(e.EventAt) && !["Toolbox", "Lunch break"].includes(e.Kind)).sort((a, b) => String(a.EventAt).localeCompare(String(b.EventAt))).map(e => ({ at: e.EventAt, text: e.Title || e.Kind })),
      discharged: rows.filter(x => x.Direction === "Discharge" && on(x.DateIn)).length,
      received: rows.filter(x => RMCStatus.isLoadSide(x) && on(x.ReceivedAt || x.DateIn)).length,
      loaded: rows.filter(x => x.CargoState === "Loaded" && on(x.DateOut)).length,
      collected: rows.filter(x => x.CargoState === "Collected" && on(x.DateOut)).length,
      provisions: D.provisions.filter(p => p.CallRef === c.ClientRef && on(p.DeliveredAt)).map(p => `${p.Kind} ${RMCBill.num(p.Qty).toLocaleString("en-AU")}${/waste/i.test(p.Kind) ? " m3" : " L"}`) };
  });
  const nxt = addDays(date, 1), tomorrow = [];
  for (const c of D.calls.filter(OPEN_CALL)) {
    const v = vesselOf(c)?.Title || c.Title;
    if (!c.ATA && String(c.ETA || "").slice(0, 10) === nxt) tomorrow.push(`${v} arriving ${String(c.ETA).slice(11, 16).replace(":", "")}h${c.Purpose ? ", " + c.Purpose.toLowerCase() : ""}`);
    if (String(c.LoadFrom || "").slice(0, 10) === nxt) tomorrow.push(`${v} loading from ${String(c.LoadFrom).slice(11, 16).replace(":", "")}h`);
  }
  return { date, calls, tomorrow };
}
/* A brief edited by hand is kept (RMC_Settings) and shown to everyone for that date */
function briefKeep(kind) {
  return {
    key: box => box.querySelector("#brDate").value || today(),
    get: date => RMCBrief.savedFor(D.settings, kind, date),
    put: (date, text) => save("settings", RMCBrief.slot(kind, date), { Title: `BRIEF_${kind.toUpperCase()}_${RMCBrief.slot(kind, date).slice(-1)}`,
      Value: RMCBrief.pack(date, text, account?.name || me(), nowStamp()) }, `${kind === "evening" ? "Wharf ops today" : "Morning brief"} ${date}`),
    /* Another person may have edited it since the app was opened */
    refresh: async () => {
      if (!online()) return;
      const at = r => RMCBrief.unpack(r)?.at || "";
      for (const r of (await listItems(LISTS.settings)).filter(r => String(r.ClientRef || "").startsWith("brief-"))) {
        const i = D.settings.findIndex(x => x.ClientRef === r.ClientRef);
        if (i < 0) D.settings.push(r);
        else if (!D.settings[i]._pending && at(r) > at(D.settings[i])) D.settings[i] = r;
      }
    }
  };
}
function briefDialog(kind) {
  const evening = kind === "evening";
  shareDialog(evening ? "Wharf ops today" : "Morning wharf brief", box => {
    const d = box.querySelector("#brDate").value || today();
    return evening ? RMCBrief.eveningSummary(eveningInput(d)) : RMCBrief.morningBrief(briefInput(d));
  }, { rows: 20, keep: canOps() ? briefKeep(kind) : null,
    intro: evening ? "What the tablet, operational report and receivals recorded today, per vessel, and what's planned for tomorrow."
      : "From the vessel calls, manifests and ops log. Add a vessel's note (e.g. \"await NMSA dispensation\") as <i>Note for the daily brief</i> on its call. Laid-up vessels are calls with the purpose Lay-up / alongside.",
    extra: `<label>Date<input type="date" id="brDate" data-refill value="${today()}"></label>` });
}

/* Load cargo still on the wharf whose vessel has sailed (or whose call is closed) */
const sailed = o => !o || !!o.ATD || !OPEN_CALL(o);
const leftBehind = c => D.cargo.filter(x => x.CallRef !== c.ClientRef && RMCStatus.isLoadSide(x) && RMCStatus.atWharf(x) && sailed(callOf(x.CallRef)));
function shortShipBanners(c) {
  const out = [];
  if (sailed(c)) {
    const left = callCargo(c).filter(x => RMCStatus.isLoadSide(x) && RMCStatus.atWharf(x));
    if (left.length) out.push(`<div class="banner">${left.length} load unit${left.length === 1 ? " was" : "s were"} not loaded and ${left.length === 1 ? "is" : "are"} still on the wharf (short-shipped): ${esc(left.map(x => x.Title).join(", "))}. Add ${left.length === 1 ? "it" : "them"} to the next call from that call's manifest.</div>`);
  } else if (canOps()) {
    const lb = leftBehind(c);
    if (lb.length) out.push(`<div class="banner">${lb.length} short-shipped unit${lb.length === 1 ? " is" : "s are"} on the wharf from vessels that have sailed. <button class="btn sm" id="carryIn">Add to this call</button></div>`);
  }
  return out.join("");
}
async function carryIn(c) {
  const lb = leftBehind(c).sort((a, b) => String(a.CallRef).localeCompare(String(b.CallRef)));
  const p = formDialog(`Short-shipped cargo for ${vesselOf(c)?.Title || ""} ${c.Title}`, [], {}, { ok: "Add to this call", cols: 1,
    intro: `<p class="small muted">Load cargo still on the wharf after its vessel sailed. Tick what goes on this call. Storage keeps counting from the day it came in; anything already invoiced isn't charged again.</p>
      ${lb.map(x => { const o = callOf(x.CallRef);
        return `<label class="chk" style="display:block"><input type="checkbox" data-carry="${esc(x.ClientRef)}" ${o && o.VesselRef === c.VesselRef ? "checked" : ""}> <b>${esc(x.Title)}</b> ${esc(x.Description || "")} · ${esc(nameOf("clients", x.ConsigneeRef) || "")} · from ${esc(callName(o) || "an earlier call")}, on the wharf since ${esc(fmtDate(x.DateIn))}</label>`; }).join("")}` });
  const v = await p; if (!v) return;
  const picked = $$("[data-carry]").filter(b => b.checked).map(b => byRef("cargo", b.dataset.carry));
  for (const x of picked) { const o = callOf(x.CallRef);
    await save("cargo", x.ClientRef, { CallRef: c.ClientRef, ShortShipFrom: x.ShortShipFrom || callName(o), ShortShipRef: x.ShortShipRef || o?.ClientRef || "", CargoState: "On wharf", TalliedAt: "", TalliedBy: "" }, `${x.Title} added`); }
  toast(`${picked.length} unit${picked.length === 1 ? "" : "s"} added to ${c.Title}`); route();
}

/* ---------------- In-app alerts ----------------
   Raised when something happens (a save, see SAVE_HOOKS) or when a condition is found by the
   check that runs every POLL_SECONDS (cut-off, ready, short-shipped, storage, checklist).
   Shown as banners at the top until someone clears them; the bell opens the history. */
const AK = k => RMC_ALERTS.KINDS[k] || [k, "info", "Admin,Office"];
const myAlerts = () => RMCAlerts.openFor(D.alerts || [], me(), S.role);
async function raiseAlert(a) {
  if (!a || !D.alerts || RMCAlerts.exists(D.alerts, a.key)) return;
  const [, level, roles] = AK(a.kind);
  await save("alerts", null, { Title: String(a.text).slice(0, 250), Body: a.text, Kind: a.kind, Level: level, ForRoles: a.roles || roles, ForUser: a.user || "",
    Link: a.link || "", CallRef: a.callRef || "", DedupKey: a.key || "", RaisedBy: me(), RaisedAt: nowStamp(), AckBy: "", AckAt: "" }, "Alert: " + AK(a.kind)[0]);
  refreshAlerts();
}
SAVE_HOOKS.push((k, before, row, label) => {
  if (k === "alerts" || /^sample /.test(label) || S.busy) return;
  const out = RMCAlerts.changes(k, before, row, { call: ref => callName(callOf(ref)), equip: ref => eqName(byRef("equipment", ref)) });
  out.reduce((p, a) => p.then(() => raiseAlert(a)), Promise.resolve()).catch(e => console.warn("alert", e));
});
async function ackAlert(ref) {
  await save("alerts", ref, { AckBy: me(), AckAt: nowStamp() }, "Alert cleared"); refreshAlerts(true);
}
let ALERT_SIG = "";
function refreshAlerts(force) {
  const sig = myAlerts().map(a => a.ClientRef).join(",");
  if (!force && sig === ALERT_SIG) return;
  ALERT_SIG = sig; renderWho(); route(true);
}
function bellHTML() {
  const n = myAlerts().length;
  return `<a class="bell ${n ? "on" : ""}" href="#/alerts" title="Alerts${n ? ": " + n + " to clear" : ""}">&#128276;${n ? `<b>${n}</b>` : ""}</a>`;
}
function alertBanners() {
  if (!D.alerts || S.route === "alerts") return "";
  const open = myAlerts(); if (!open.length) return "";
  const one = a => { const [label, level] = AK(a.Kind);
    return `<div class="banner alert lvl-${esc(a.Level || level)}"><span>&#128276; <b>${esc(label)}</b> · ${esc(a.Body || a.Title)} <span class="small">${esc(fmtDT(a.RaisedAt))}</span></span>
      <span class="grow"></span>${a.Link ? `<a class="btn sm" href="${esc(a.Link)}">Open</a>` : ""}<button class="btn sm" data-ack="${esc(a.ClientRef)}">Clear</button></div>`; };
  return open.slice(0, 4).map(one).join("") + (open.length > 4 ? `<div class="banner alert">&#128276; ${open.length - 4} more alert${open.length - 4 === 1 ? "" : "s"} · <a href="#/alerts">see them all</a></div>` : "");
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-ack]"); if (b) { e.preventDefault(); ackAlert(b.dataset.ack); return; }
  const all = e.target.closest("[data-ackall]");
  if (all) { e.preventDefault(); (async () => { S.busy = true; try { for (const a of myAlerts()) await save("alerts", a.ClientRef, { AckBy: me(), AckAt: nowStamp() }, "Alert cleared"); } finally { S.busy = false; } refreshAlerts(true); })(); }
});
PAGES.alerts = { allowed: () => true, page: () => {
  const all = (D.alerts || []).filter(a => RMCAlerts.visible(a, me(), S.role)).sort((a, b) => String(b.RaisedAt || "").localeCompare(String(a.RaisedAt || "")));
  const f = S.filter === "all" ? "all" : "open", rows = (f === "open" ? all.filter(a => !a.AckAt) : all).slice(0, 300);
  page(`<div class="card"><div class="bar"><h3>Alerts</h3><span class="grow"></span>
      <div class="chips">${[["open", "To clear"], ["all", "History"]].map(([k, l]) => `<span class="chip ${k === f ? "on" : ""}" data-af="${k}">${l}</span>`).join("")}</div>
      ${f === "open" && rows.length > 1 ? `<button class="btn" data-ackall="1">Clear all</button>` : ""}</div>
    <p class="small muted">Alerts go to the roles set in the config (RMC_ALERTS) and stay at the top of every page until someone clears them; who cleared each one, and when, is kept here.</p>
    ${D.alerts ? "" : `<div class="banner err">The ${esc(LISTS.alerts)} list isn't on the SharePoint site yet. Run the set-up script.</div>`}
    ${rows.length ? `<table><thead><tr><th>Raised</th><th>Alert</th><th>Message</th><th>Raised by</th><th>Cleared</th><th></th></tr></thead><tbody>
      ${rows.map(a => { const [label, level] = AK(a.Kind); return `<tr><td class="nowrap">${esc(fmtDT(a.RaisedAt))}</td><td>${tag(label, { info: "info", ok: "ok", warn: "warn", bad: "bad" }[a.Level || level])}</td>
        <td>${esc(a.Body || a.Title)}${a.Link ? ` <a href="${esc(a.Link)}">open</a>` : ""}</td><td class="small">${esc(String(a.RaisedBy || "").split("@")[0])}</td>
        <td class="small">${a.AckAt ? `${esc(String(a.AckBy || "").split("@")[0])} ${esc(fmtDT(a.AckAt))}` : ""}</td>
        <td>${a.AckAt ? "" : `<button class="btn sm" data-ack="${esc(a.ClientRef)}">Clear</button>`}</td></tr>`; }).join("")}</tbody></table>`
      : `<div class="empty">${f === "open" ? "Nothing to clear." : "No alerts yet."}</div>`}</div>`);
  $$("[data-af]").forEach(c => c.onclick = () => { S.filter = c.dataset.af; route(); });
} };
/* Every POLL_SECONDS while the app is open: fresh alerts, calls and cargo from SharePoint,
   then the time-based checks (only for staff who work the wharf, so Viewers raise nothing). */
let ALERT_T = null, POLLING = false;
function startAlerts() {
  clearInterval(ALERT_T);
  ALERT_T = setInterval(() => { if (!document.hidden) pollAlerts(); }, (RMC_ALERTS.POLL_SECONDS || 60) * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pollAlerts(); });
  setTimeout(pollAlerts, 3000);
}
async function pollAlerts() {
  if (POLLING || S.busy) return; POLLING = true;
  try {
    if (online()) {
      for (const k of ["alerts", "calls", "cargo"]) {
        try { D[k] = await listItems(LISTS[k]); }
        catch (e) { if (k === "alerts" && !isNetErr(e) && isMissingList(e)) D.alerts = null; else if (!isNetErr(e)) console.warn("alerts poll", e); }
      }
      await applyQueue();
    }
    if (canOps() && D.alerts) await checkConditions();
  } finally { POLLING = false; }
  refreshAlerts();
}
async function checkConditions() {
  const t = today(), dueRefs = new Map(checklistDue().map(x => [x.c.ClientRef, x.k.due]));     // same window as the Today list
  const calls = D.calls.filter(c => !["Cancelled", "Invoiced"].includes(c.CallStatus)).map(c => {
    const rows = callCargo(c);
    return { ref: c.ClientRef, name: callName(c), open: OPEN_CALL(c) && !c.ATD, cutoff: c.CargoCutoff || "", ready: RMCStatus.readiness(rows),
      left: c.ATD && String(c.ATD).slice(0, 10) >= addDays(t, -7) ? rows.filter(x => RMCStatus.isLoadSide(x) && RMCStatus.atWharf(x)).map(x => x.Title) : [],
      pastFree: rows.filter(x => onWharf(x) && freeInfo(x).chargeable > 0).length, due: (dueRefs.get(c.ClientRef) || []).map(i => i.label) };
  });
  for (const a of RMCAlerts.conditions(calls, nowStamp())) await raiseAlert(a);
}

/* ---------------- Cargo & laydown ---------------- */
function layCard(l, items) {
  const s = RMCBill.laydownSummary(items, l, today()), n = (v, d = 0) => Number(v).toLocaleString("en-AU", { maximumFractionDigits: d });
  const big = s.pct !== null ? `${s.pct}%` : s.units && !s.bbLines ? `${n(s.teu, 1)} TEU` : s.bbLines && !s.units ? `${n(s.rt, 1)} RT` : s.lines ? `${s.lines} lines` : "Empty";
  const parts = [];
  if (s.units) parts.push(`${n(s.teu, 1)} TEU · ${s.units} unit${s.units === 1 ? "" : "s"} (${s.full} full, ${s.empty} empty)`);
  if (s.bbLines) parts.push(`${n(s.rt, 1)} RT · ${n(s.t, 1)} t · ${n(s.pcs)} pcs · ${s.bbLines} line${s.bbLines === 1 ? "" : "s"}`);
  const cap = [RMCBill.num(l.CapacityTEU) ? `of ${n(l.CapacityTEU)} TEU` : "", RMCBill.num(l.CapacityRT) ? `of ${n(l.CapacityRT)} RT` : ""].filter(Boolean).join(" / ");
  return `<div class="kpi lay"><b>${esc(big)}</b><span>${esc(l.Title)}${cap ? " · " + esc(cap) : ""}</span>
    ${parts.map(p => `<div class="small">${esc(p)}</div>`).join("")}
    ${s.late ? `<div>${tag(`${s.late} past free storage · longest ${s.maxDays} days`, "bad")}</div>` : s.lines ? `<div class="small muted">All within free storage${s.maxDays ? ` · longest ${s.maxDays} days` : ""}</div>` : ""}</div>`;
}
PAGES.cargo = { allowed: () => true, page: () => {
  const f = S.filter && D.laydowns.some(l => l.ClientRef === S.filter) ? S.filter : "";
  const wharf = D.cargo.filter(onWharf);
  const rows = wharf.filter(x => !f || x.LaydownRef === f);
  const lays = D.laydowns.filter(l => l.Active !== "No");
  page(`<div class="kpis">${lays.map(l => layCard(l, wharf.filter(x => x.LaydownRef === l.ClientRef))).join("")}
      <div class="kpi"><b>${wharf.filter(x => !x.LaydownRef).length}</b><span>Not allocated to a laydown</span></div></div>
    <div class="card"><div class="bar"><h3>Cargo on the wharf</h3><span class="grow"></span>${canOps() ? `<button class="btn" id="impAll">Import Cargo Measure CSV</button>` : ""}</div>
      <div class="chips" style="margin-bottom:12px"><span class="chip ${f ? "" : "on"}" data-lay="">All areas</span>${lays.map(l => `<span class="chip ${f === l.ClientRef ? "on" : ""}" data-lay="${esc(l.ClientRef)}">${esc(l.Title)}</span>`).join("")}</div>
      <p class="small muted">Storage is free for the first ${RULES.FREE_STORAGE_DAYS} days (the day it arrives counts as day 1). After that it's charged to the shipowner / operator, or to the consignee on calls set to bill consignees. The cards add up what is on each area: containers in TEU (a 40ft counts 2), other cargo in revenue tonnes. A % full shows once the area has a capacity (Berths &amp; equipment).</p>
      ${rows.length ? cargoTable(rows) : `<div class="empty">No cargo on the wharf${f ? " in this area" : ""}.</div>`}</div>`);
  $$("[data-lay]").forEach(ch => ch.onclick = () => { S.filter = ch.dataset.lay; route(); });
  wireCargo(null);
  const im = $("#impAll"); if (im) im.onclick = () => importMeasure(null);
} };

/* =====================================================================
   LOAD MASTER TABLET
   Big buttons for the wharf: start / stop each machine (a docket), clock
   crew on and off (timesheets), record water, and move cargo on and off
   the wharf (which starts and stops the free-storage clock).
   Everything works offline and is sent when the tablet is back in range.
   ===================================================================== */
let TICK = null;
PAGES.tablet = { allowed: canOps, page: () => {
  clearInterval(TICK);
  const calls = D.calls.filter(ACTIVE_CALL);
  const c = callOf(S.param) || (calls.length === 1 ? calls[0] : null);
  if (!c) {
    page(`<div class="card"><h3>Load master - choose the vessel</h3>${calls.length ? `<div class="tgrid">${calls.map(k => `<a class="tile" href="#/tablet/${esc(k.ClientRef)}" style="text-decoration:none;color:inherit">
      <b>${esc(vesselOf(k)?.Title || "")}</b><span>${esc(k.Title)} · ${esc(k.Purpose || "")}</span><span>${esc(nameOf("berths", k.BerthRef))}</span>${tag(k.CallStatus)}</a>`).join("")}</div>`
      : `<div class="empty">No vessel is approved or alongside. Open the call and set its status to Approved or Berthed.</div>`}</div>`);
    return;
  }
  const docks = D.dockets.filter(k => k.CallRef === c.ClientRef);
  const ts = D.timesheets.filter(t => t.CallRef === c.ClientRef);
  const eqs = D.equipment.filter(e => e.Active !== "No");
  const crew = D.staff.filter(s => s.StaffStatus !== "Left" && s.RateCode);
  const cargo = D.cargo.filter(x => x.CallRef === c.ClientRef && !["Loaded", "Collected"].includes(x.CargoState));
  const timer = s => `<span class="timer" data-since="${esc(s)}"></span>`;
  const evs = eventsOf(c);
  page(`<div class="bar"><h2>${esc(vesselOf(c)?.Title || "")} · ${esc(c.Title)}</h2>${tag(c.CallStatus)}<span class="grow"></span>
      ${!c.ATA ? `<button class="btn primary" id="tbArr">Vessel alongside now</button>` : ""}${c.ATA && !c.ATD ? `<button class="btn" id="tbDep">Vessel departed now</button>` : ""}
      <a class="btn" href="#/tablet">Other vessel</a><a class="btn" href="#/call/${esc(c.ClientRef)}">Full call</a></div>
    <div class="card"><h3>Machinery</h3><div class="tgrid">${eqs.map(e => { const run = docks.find(k => k.EquipRef === e.ClientRef && !k.EndAt);
      return `<div class="tile ${run ? "run" : ""}"><b>${esc(e.Title)}${e.DefectOpen ? ` ${tag(RMCBill.yes(e.OutOfService) ? "out of service" : "defect", "bad")}` : ""}</b><span class="small muted">${esc(e.Owner === "Subcontract" ? "Subcontracted" + (e.Supplier ? " - " + e.Supplier : "") : "RMC")}</span>
        ${run ? `${timer(run.StartAt)}<span class="small">${RMCBill.yes(run.Standby) ? "Standby since " : "Since "}${esc(fmtDT(run.StartAt))}</span><button class="btn primary" data-stop="${esc(run.ClientRef)}">Stop</button>`
              : `<button class="btn primary" data-start="${esc(e.ClientRef)}">Start</button><button class="btn" data-standby="${esc(e.ClientRef)}">Start standby</button>`}</div>`; }).join("")}</div></div>
    <div class="card"><div class="bar"><h3>Crew</h3><span class="grow"></span><button class="btn" id="tbShift">Record a stevedoring shift</button></div>
      <div class="tgrid">${crew.map(s => { const on = ts.find(t => t.StaffName === s.Title && !t.EndAt);
      return `<div class="tile ${on ? "run" : ""}"><b>${esc(s.Title)}</b><span class="small muted">${esc(rateRow(s.RateCode)?.Description || s.RateCode)}</span>
        ${on ? `${timer(on.StartAt)}<button class="btn primary" data-off="${esc(on.ClientRef)}">Clock off</button>` : `<button class="btn primary" data-on="${esc(s.ClientRef)}">Clock on</button>`}</div>`; }).join("") || `<div class="empty">Add crew with their trade under Staff.</div>`}</div></div>
    <div class="card"><div class="bar"><h3>Water, fuel and waste</h3><span class="grow"></span><button class="btn primary" id="tbProv">Record a delivery</button></div>
      ${D.provisions.filter(p => p.CallRef === c.ClientRef).map(p => `<div>${esc(p.Kind)}: <b>${esc(p.Qty)}</b> · ${esc(fmtDT(p.DeliveredAt))}</div>`).join("") || `<div class="muted">Nothing recorded yet.</div>`}</div>
    <div class="card"><div class="bar"><h3>Operational report</h3><span class="grow"></span><a class="btn" href="#/call/${esc(c.ClientRef)}/vor">Full report</a></div>
      <div class="vorbtns">${CHOICES.VOR_KINDS.map(([k]) => { const open = evs.find(e => e.Kind === k && VOR[k].timed && !e.EndAt);
        return open ? `<button class="btn primary" data-evend="${esc(open.ClientRef)}">Finish ${esc(k.toLowerCase())} <span class="timer" data-since="${esc(open.EventAt)}"></span></button>`
          : `<button class="btn" data-evk="${esc(k)}">${esc(k === "Other" ? "Other note" : k)}${VOR[k].timed ? " start" : ""}</button>`; }).join("")}</div>
      ${evs.slice(-5).reverse().map(e => `<div class="small">${esc(fmtDate(e.EventAt).slice(0, 5))} ${esc(vorTime(e))} · ${esc(e.Title)}</div>`).join("") || `<div class="muted small">Nothing recorded yet - start with the toolbox meeting.</div>`}</div>
    <div class="card"><div class="bar"><h3>Cargo</h3> ${readyTag(c)}<span class="grow"></span><a class="btn" href="#/scan">Scan a label</a><button class="btn" id="tbWa">Cargo status for WhatsApp</button></div>${readyLine(c)}${cargo.length ? `<table><thead><tr><th>Marks</th><th>Description</th><th>Dir</th><th>Where</th><th></th></tr></thead><tbody>
      ${cargo.map(x => `<tr><td>${esc(x.Title)}</td><td>${esc(x.Description)}</td><td>${esc(x.Direction)}</td><td>${esc(x.CargoState || "Expected")}${x.DateIn ? " since " + esc(fmtDate(x.DateIn)) : ""}</td>
        <td class="nowrap">${cargoButtons(x)}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">All cargo for this call is loaded or collected.</div>`}</div>`);
  const tick = () => $$(".timer[data-since]").forEach(el => { const m = RMCBill.minutesBetween(el.dataset.since, nowStamp()); el.textContent = `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
    if (m / 60 > RMC_TABLET.TIMER_WARN_HOURS) el.style.color = "var(--bad)"; });
  tick(); TICK = setInterval(() => { if (S.route === "tablet") tick(); else clearInterval(TICK); }, 30000);
  const startDk = async (eref, standby) => {
    const e = byRef("equipment", eref);
    if (RMCBill.yes(e?.OutOfService) && e?.DefectOpen) return ask(`${e.Title} is out of service: ${e.DefectOpen}. Mark the defect fixed (scan its plate) before using it.`, { no: false });
    await save("dockets", null, { Title: RMCBill.nextNumber(D.dockets.map(x => x.Title), "DK", 5), CallRef: c.ClientRef, EquipRef: eref, RateCode: e?.RateCode || "",
      StartAt: nowStamp(), Standby: standby ? "Yes" : "No", EnteredBy: me(), CompletedBy: me() }, `${e?.Title} started`);
    if (c.CallStatus === "Berthed") await save("calls", c.ClientRef, { CallStatus: "Working" });
    route();
  };
  $$("[data-start]").forEach(b => b.onclick = () => startDk(b.dataset.start, false));
  $$("[data-standby]").forEach(b => b.onclick = () => startDk(b.dataset.standby, true));
  $$("[data-stop]").forEach(b => b.onclick = async () => {
    const k = byRef("dockets", b.dataset.stop);
    const v = await formDialog("Stop " + (byRef("equipment", k.EquipRef)?.Title || ""), [["EndAt", "Stopped", "dt"], ["Operator", "Operator / driver"], ["Activity", "What it did"], ["BillToRef", "Charge to (blank = shipowner)", "ref:clients"],
      ["EngineStart", "Engine hours (start)", "num"], ["EngineFinish", "Engine hours (finish)", "num"], ["FuelLitres", "Fuel supplied (litres)", "num"],
      ["BreakdownHours", "Breakdown / repair (hours, not charged)", "num"], ["Defect", "Defect / damage found (alerts the office)"], ["OffHireCheck", "Off-hire check complete", "yn"], ["LashingCheck", "Lashing check", "yn"]],
      { ...k, EndAt: nowStamp() }, { ok: "Stop" });
    if (!v) return; await save("dockets", k.ClientRef, v, "Docket stopped");
    if (v.Defect && v.Defect !== k.Defect) await save("equipment", k.EquipRef, { DefectOpen: String(v.Defect).slice(0, 250), DefectAt: nowStamp(), DefectBy: me() }, "Equipment defect");
    route();
  });
  $$("[data-on]").forEach(b => b.onclick = async () => { const s = byRef("staff", b.dataset.on);
    await save("timesheets", null, { StaffName: s.Title, RateCode: s.RateCode, StartAt: nowStamp(), WorkDate: today(), CallRef: c.ClientRef, Billable: "Yes", EnteredBy: me() }, `${s.Title} on`); route(); });
  $$("[data-off]").forEach(b => b.onclick = async () => { await save("timesheets", b.dataset.off, { EndAt: nowStamp() }, "Clocked off"); route(); });
  $("#tbShift").onclick = () => editTime({ StaffName: "Stevedore gang", StartAt: nowStamp(), Billable: "Yes" }, c).then(() => {});
  $("#tbProv").onclick = () => editProvision(null, c);
  $$("[data-evk]").forEach(b => b.onclick = () => editEvent(null, c, { Kind: b.dataset.evk }));
  $$("[data-evend]").forEach(b => b.onclick = async () => { const e = byRef("events", b.dataset.evend);
    if (e.Kind === "Delay") return editEvent({ ...e, EndAt: nowStamp() }, c);           // check the cause and whether it is charged
    await save("events", e.ClientRef, { EndAt: nowStamp() }, `${e.Kind} finished`); route(); });
  const arr = $("#tbArr"); if (arr) arr.onclick = async () => { await save("calls", c.ClientRef, { ATA: nowStamp(), CallStatus: "Berthed" }); route(); };
  $("#tbWa").onclick = () => statusDialog(c);
  const dep = $("#tbDep"); if (dep) dep.onclick = async () => {
    const running = docks.filter(k => !k.EndAt).length + ts.filter(t => !t.EndAt).length;
    const left = callCargo(c).filter(x => RMCStatus.isLoadSide(x) && RMCStatus.atWharf(x));
    if (!(await ask(`Record ${vesselOf(c)?.Title} as departed now?${running ? `\n${running} machine(s) / crew are still running - stop them first if they've finished.` : ""}${left.length ? `\n${left.length} load unit(s) are still on the wharf and will show as short-shipped: ${left.map(x => x.Title).join(", ")}.` : ""}`))) return;
    await save("calls", c.ClientRef, { ATD: nowStamp(), CallStatus: "Departed" }); route();
  };
  $$("[data-rcv]").forEach(b => b.onclick = () => receiveCargo(byRef("cargo", b.dataset.rcv), c));
  $$("[data-mv]").forEach(b => b.onclick = async () => {
    const [ref, state] = b.dataset.mv.split("|"), x = byRef("cargo", ref), f = { CargoState: state };
    if (state === "Loaded" && RMCStatus.isLoadSide(x) && !(await loadGate(c))) return;
    if (state === "On wharf" && !x.DateIn) f.DateIn = today();
    if ((state === "Loaded" || state === "Collected") && !x.DateOut) f.DateOut = today();
    if (!x.TalliedAt && (state === "Loaded" || x.Direction === "Discharge")) { f.TalliedAt = nowStamp(); f.TalliedBy = me(); }   // over the ship's side
    await save("cargo", ref, f, `${x.Title} ${state}`); route();
  });
} };
function cargoButtons(x) {
  const b = (state, label) => `<button class="btn sm" data-mv="${esc(x.ClientRef)}|${state}">${label}</button> `;
  if (x.Direction === "Discharge") return x.DateIn ? b("Collected", "Collected by truck") : b("On wharf", "Discharged to laydown") + b("Collected", "Straight onto truck");
  return x.DateIn ? b("Loaded", "Loaded on vessel") : `<button class="btn sm primary" data-rcv="${esc(x.ClientRef)}">Receive (delivery docket)</button> ` + b("Loaded", "Straight to vessel");
}
/* Cargo delivered to the wharf by the shipper: the clerk checks it against the delivery docket (DD),
   signs it, notes any damage or short pieces, and can photograph the signed DD. */
const pieces = x => RMCBill.num(x.Qty) || 1;
const receivalTags = x => (x.DDNo ? ` <span class="tag info" title="Delivery docket">DD ${esc(x.DDNo)}</span>` : "") +
  (x.ReceivedQty != null && x.ReceivedQty !== "" && RMCBill.num(x.ReceivedQty) !== pieces(x) ? ` <span class="tag bad" title="Pieces received differ from the manifest">${esc(x.ReceivedQty)} of ${pieces(x)} received</span>` : "") +
  (x.ReceivalNote ? ` <span class="tag warn" title="${esc(x.ReceivalNote)}">receival note</span>` : "");
async function receiveCargo(x, c) {
  const v = await formDialog(`Receive ${x.Title}`, [["DDNo", "Delivery docket no", "text", null, { required: true }], ["ReceivedQty", `Pieces received (manifest: ${pieces(x)})`, "num", null, { required: true }],
    ["Truck", "Truck (rego / driver)"], ["ReceivedBy", "Received / DD signed by", "text", null, { required: true }], ["ReceivedAt", "Received", "dt"],
    ["LaydownRef", "Laydown area", "ref:laydowns"], ["ReceivalNote", "Condition / discrepancies (damage, short or extra pieces)", "note"]],
    { ...x, ReceivedQty: x.ReceivedQty ?? pieces(x), ReceivedBy: x.ReceivedBy || me(), ReceivedAt: x.ReceivedAt || nowStamp(), LaydownRef: x.LaydownRef || c?.LaydownRef || "" },
    { ok: "Received", intro: `<p class="small muted">${esc(x.Description || "")}</p><label>Photo of the signed delivery docket (optional)<input type="file" accept="image/*,application/pdf" capture="environment" id="ddPhoto"></label>` });
  if (!v) return;
  const file = $("#ddPhoto")?.files?.[0];
  const f = { ...v, CargoState: "On wharf", DateIn: x.DateIn || String(v.ReceivedAt || nowStamp()).slice(0, 10) };   // tallied later, when it is loaded
  if (file) f.DDPhoto = await saveDoc(file, { Title: `DD ${v.DDNo} ${x.Title}`, DocType: "Delivery docket", DocDate: f.DateIn, CallRef: x.CallRef,
    DocDescription: `${x.Title} ${x.Description || ""}`.trim() }, c?.Title || callOf(x.CallRef)?.Title, `DD photo ${v.DDNo}`);
  await save("cargo", x.ClientRef, f, `${x.Title} received (DD ${v.DDNo})`);
  if (RMCBill.num(v.ReceivedQty) !== pieces(x)) toast(`${x.Title}: ${v.ReceivedQty} received, the manifest says ${pieces(x)}`);
  if (await ask(`${x.Title} received. Print its QR label now?`, { title: "QR label", yes: "Print label", no: "Not now" })) { location.hash = "#/label/" + x.ClientRef; return; }
  route();
}

/* =====================================================================
   WHARF OPERATIONS REPORT & POB TRACKER (same sections as RMC's own
   fortnightly report): payroll timesheet summary, operational summary per
   day, vessel operations & cargo receivals log, daily POB & shift log.
   Includes yard time that isn't charged to any vessel.
   ===================================================================== */
const OPS_FIELDS = [["LogDate", "Date", "date", null, { required: true }], ["Title", "Vessel name / client", "text", null, { required: true }],
  ["CallRef", "Vessel call (optional)", "ref:calls"], ["Voyage", "Voyage / ref"], ["OperatorRef", "Operator (client)", "ref:clients"],
  ["OperationType", "Operation type", "sel", CHOICES.OPS_TYPES], ["OpsStatus", "Status", "sel", CHOICES.OPS_STATUSES],
  ["CompletionPct", "Completion so far (%) - your estimate of all wharf work done to date", "num"], ["Details", "Cargo details / descriptions", "note"]];
PAGES.report = { allowed: () => true, page: () => {
  const pp = RMCPay.periodOf(today()), to = S.repTo || pp.to, from = S.repFrom || pp.from;
  const inP = d => { const x = String(d || "").slice(0, 10); return x >= from && x <= to; };
  const ts = D.timesheets.filter(t => inP(t.StartAt || t.WorkDate) && t.EndAt).sort((a, b) => String(a.StartAt).localeCompare(String(b.StartAt)));
  const logs = D.opsLog.filter(l => inP(l.LogDate)).sort((a, b) => String(a.LogDate).localeCompare(String(b.LogDate)));
  const hrs = t => RMCPay.paidMinutes(t.StartAt, t.EndAt) / 60;          // paid time: clock time less the unpaid lunch (RMC_PAY)
  const people = [...new Set(ts.map(t => t.StaffName))].sort();
  const staffOf = n => D.staff.find(s => s.Title === n) || {};
  const payOf = n => RMCPay.personDays(ts.filter(t => t.StaffName === n).map(t => ({ ...t, task: payTask(t) })), from, to);
  const days = [...new Set([...ts.map(t => String(t.StartAt).slice(0, 10)), ...logs.map(l => l.LogDate)])].sort();
  const task = t => t.CallRef ? `${vesselOf(callOf(t.CallRef))?.Title || ""} ${callOf(t.CallRef)?.Title || ""}` : (t.Notes || "Yard");
  const dks = D.dockets.filter(k => inP(k.StartAt) && k.EndAt).sort((a, b) => String(a.StartAt).localeCompare(String(b.StartAt)));
  const eqs = D.equipment.filter(e => e.Active !== "No").sort((a, b) => String(a.Title).localeCompare(String(b.Title)));
  const useHrs = k => RMCBill.minutesBetween(k.StartAt, k.EndAt) / 60;    // clock time, as charged; the hour meter is for servicing
  /* Max completion rate: the Ops Manager's own estimate of overall progress (cargo receivals, collections and
     vessel loading), typed in each day - not worked out from hours. The day shows the highest entered that day. */
  const pctOf = d => { const v = logs.filter(l => l.LogDate === d && l.CompletionPct !== null && l.CompletionPct !== undefined && l.CompletionPct !== "").map(l => RMCBill.num(l.CompletionPct)); return v.length ? Math.max(...v) : null; };
  const dkTask = k => [k.Activity, k.CallRef ? callName(callOf(k.CallRef)) : "", !k.CallRef && k.BillToRef ? nameOf("clients", k.BillToRef) : ""].filter(Boolean).join(" · ") || "Yard";
  page(`<div class="oprep"><div class="rephead print-only"><img src="assets/rmcpkw-logo.png" alt=""><div><h1>RMCPK WHARF OPERATIONS REPORT &amp; POB TRACKER</h1>
      <div>Period ${esc(fmtDate(from))} - ${esc(fmtDate(to))} · printed ${esc(fmtDT(nowStamp()))} by ${esc(me())}</div></div></div>
    <div class="card noprint"><div class="bar"><h3>Wharf operations report &amp; POB tracker</h3><span class="grow"></span>
      <label style="margin:0">From <input type="date" id="rf" value="${from}"></label><label style="margin:0">To <input type="date" id="rt" value="${to}"></label>
      <button class="btn" data-pp="-1" title="Previous pay period">&laquo; Pay period</button><button class="btn" data-pp="0">This pay period</button><button class="btn" data-pp="1">Pay period &raquo;</button>
      <a class="btn" href="#/paysheet/${from}_${to}">Timesheets to sign</a>${canMoney() ? `<button class="btn" id="payCsv">Payroll export (CSV)</button>` : ""}
      ${canOps() ? `<button class="btn" id="addLog">Add to the ops log</button><button class="btn" id="addYard">Add yard time (no vessel)</button><button class="btn" id="addEquip">Add equipment use (no vessel)</button>` : ""}<button class="btn primary" onclick="print()">Print</button></div></div>
    <div class="card"><h3>Payroll timesheet summary · ${esc(fmtDate(from))} - ${esc(fmtDate(to))}</h3>
      ${people.length ? `<table><thead><tr><th>Staff name</th><th>Position</th><th class="num">Paid hours</th><th class="num">Ordinary</th><th class="num">Overtime</th><th class="num">Double time</th><th class="num">Days worked</th><th class="num">Charged to clients (h)</th><th>Verified status</th><th class="noprint"></th></tr></thead><tbody>
        ${people.map(n => { const mine = ts.filter(t => t.StaffName === n), p = payOf(n), b = mine.filter(t => t.Billable !== "No").reduce((s, t) => s + hrs(t), 0);
          const ver = mine.filter(t => RMCBill.yes(t.Verified)).length, st = ver === mine.length ? "Verified" : ver ? "Part verified" : "Pending";
          return `<tr><td>${esc(n)}</td><td>${esc(staffOf(n).Position || "")}</td><td class="num">${p.total.toFixed(2)}</td><td class="num">${p.ord.toFixed(2)}</td><td class="num">${p.ot ? p.ot.toFixed(2) : ""}</td><td class="num">${p.dbl ? p.dbl.toFixed(2) : ""}</td><td class="num">${p.worked}</td><td class="num">${b.toFixed(2)}</td>
            <td>${tag(st, { Verified: "ok", "Part verified": "warn", Pending: "" }[st])}${st !== "Verified" && canMoney() ? ` <button class="btn sm noprint" data-verify="${esc(n)}">Verify</button>` : ""}</td>
            <td class="noprint"><a class="btn sm" href="#/paysheet/${from}_${to}/${encodeURIComponent(n)}">Timesheet</a></td></tr>`; }).join("")}
        <tr class="sub"><td colspan="2">Grand total</td>${["total", "ord", "ot", "dbl"].map(k => `<td class="num">${people.reduce((s, n) => s + payOf(n)[k], 0).toFixed(2)}</td>`).join("")}<td></td><td></td><td></td><td class="noprint"></td></tr></tbody></table>
        <p class="small muted">Paid hours leave out the unpaid lunch (${esc(RMC_PAY.LUNCH_FROM)}-${esc(RMC_PAY.LUNCH_TO)}) when a shift covers it. Ordinary time is up to ${RMC_PAY.ORD_HOURS_PER_DAY} h a day, the rest overtime${RMC_PAY.DOUBLE_WEEKDAYS.length || RMC_PAY.PUBLIC_HOLIDAYS.length ? "; double time on the days set in RMC_PAY" : ""}. Pay rates, tax and bank details stay in the payroll workbook.</p>` : `<div class="empty">No time recorded in this period.</div>`}</div>
    <div class="card"><h3>Operational summary</h3>${days.length ? `<table><thead><tr><th>Date</th><th class="num">Personnel on board</th><th class="num">Tasks logged</th><th class="num">Max completion rate</th><th>Vessel / status highlight</th></tr></thead><tbody>
      ${days.map(d => `<tr><td>${esc(fmtDate(d))}</td><td class="num">${new Set(ts.filter(t => String(t.StartAt).startsWith(d)).map(t => t.StaffName)).size}</td>
        <td class="num">${logs.filter(l => l.LogDate === d).length}</td>
        <td class="num nowrap">${pctOf(d) === null ? "" : pctOf(d) + "%"}${canOps() ? ` <button class="btn sm noprint" data-pct="${d}">${pctOf(d) === null ? "Set" : "Change"}</button>` : ""}</td><td>${esc([...new Set(logs.filter(l => l.LogDate === d).map(l => l.Title))].join(", "))}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">Nothing in this period.</div>`}</div>
    <div class="card"><h3>Vessel operations &amp; cargo receivals log</h3>${logs.length ? `<table><thead><tr><th>Date</th><th>Vessel name / client</th><th>Voyage / ref</th><th>Operator</th><th>Operation type</th><th>Cargo details</th><th class="num">Completion</th><th>Status</th></tr></thead><tbody>
      ${logs.map(l => `<tr class="go" data-log="${esc(l.ClientRef)}"><td>${esc(fmtDate(l.LogDate))}</td><td>${esc(l.Title)}</td><td>${esc(l.Voyage || callOf(l.CallRef)?.Title || "")}</td><td>${esc(nameOf("clients", l.OperatorRef))}</td>
        <td>${esc(l.OperationType)}</td><td>${esc(l.Details)}</td><td class="num">${l.CompletionPct === null || l.CompletionPct === undefined || l.CompletionPct === "" ? "" : esc(l.CompletionPct) + "%"}</td><td>${tag(l.OpsStatus || "Ongoing", { Completed: "ok", Hold: "bad", Ongoing: "info" }[l.OpsStatus] || "info")}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">No log entries in this period.</div>`}</div>
    <div class="card"><h3>Daily wharf personnel on board (POB) &amp; shift log</h3>${ts.length ? `<table><thead><tr><th>Date</th><th>Staff name</th><th>Assigned vessel / task</th><th>Start</th><th>End</th><th class="num">Total hours</th></tr></thead><tbody>
      ${ts.map(t => `<tr><td>${esc(fmtDate(t.StartAt))}</td><td>${esc(t.StaffName)}</td><td>${esc(task(t))}</td><td>${esc(String(t.StartAt).slice(11, 16))}</td><td>${esc(String(t.EndAt).slice(11, 16))}</td><td class="num">${hrs(t).toFixed(2)}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">No shifts in this period.</div>`}</div>
    <div class="card"><h3>Equipment usage log</h3>${dks.length ? `<table><thead><tr><th>Date</th><th>Equipment ID</th><th>Assigned vessel / task allocation</th><th class="num">Start hours (meter)</th><th class="num">End hours (meter)</th><th class="num">Total hours (clock)</th></tr></thead><tbody>
      ${dks.map(k => `<tr class="go" data-dku="${esc(k.ClientRef)}"><td>${esc(fmtDate(k.StartAt))}</td><td>${esc(eqName(byRef("equipment", k.EquipRef)))}</td><td>${esc(dkTask(k))}</td>
        <td class="num">${esc(k.EngineStart ?? "")}</td><td class="num">${esc(k.EngineFinish ?? "")}</td><td class="num">${useHrs(k).toFixed(1)}</td></tr>`).join("")}
      <tr class="sub"><td colspan="5">Total logged hours</td><td class="num">${dks.reduce((s, k) => s + useHrs(k), 0).toFixed(1)}</td></tr></tbody></table>` : `<div class="empty">No equipment use in this period.</div>`}</div>
    <div class="card"><h3>Equipment log summary</h3><table><thead><tr><th>Equipment ID / description</th><th class="num">Total hours this period</th><th class="num">Active operational days</th><th>Utilisation status</th></tr></thead><tbody>
      ${eqs.map(e => { const mine = dks.filter(k => k.EquipRef === e.ClientRef), h = mine.reduce((s, k) => s + useHrs(k), 0), d = new Set(mine.map(k => String(k.StartAt).slice(0, 10))).size;
        return `<tr><td>${esc(eqName(e))}</td><td class="num">${h.toFixed(1)}</td><td class="num">${d}</td><td>${d ? tag("Active", "ok") : tag("Standby", "")}</td></tr>`; }).join("")}
      <tr class="sub"><td>Grand total fleet hours</td><td class="num">${dks.reduce((s, k) => s + useHrs(k), 0).toFixed(1)}</td><td></td><td></td></tr></tbody></table></div>
    <div class="repsign print-only"><div>Compiled by: ____________________</div><div>Verified by (Ops Manager): ____________________</div><div>Date: ______________</div></div></div>`);
  $$("[data-verify]").forEach(b => b.onclick = async () => {
    const mine = ts.filter(t => t.StaffName === b.dataset.verify && !RMCBill.yes(t.Verified));
    if (!(await ask(`Mark ${mine.length} timesheet${mine.length === 1 ? "" : "s"} for ${b.dataset.verify} (${fmtDate(from)} - ${fmtDate(to)}) as verified?`, { yes: "Verify" }))) return;
    for (const t of mine) await save("timesheets", t.ClientRef, { Verified: "Yes", VerifiedBy: me(), VerifiedAt: nowStamp() }, `Verified ${t.StaffName}`);
    route();
  });
  $$("[data-dku]").forEach(tr => tr.onclick = () => { const k = byRef("dockets", tr.dataset.dku); editDocket(k, callOf(k.CallRef)); });
  const ae = $("#addEquip"); if (ae) ae.onclick = () => editDocket(null, null);
  $$("[data-pp]").forEach(b => b.onclick = () => { const n = +b.dataset.pp, p = n ? RMCPay.periodOf(addDays(n < 0 ? from : to, n)) : RMCPay.periodOf(today()); S.repFrom = p.from; S.repTo = p.to; route(); });
  const pc = $("#payCsv"); if (pc) pc.onclick = () => payrollCsv(from, to);
  $("#rf").onchange = e => { S.repFrom = e.target.value; route(); };
  $("#rt").onchange = e => { S.repTo = e.target.value; route(); };
  const editLog = async l => {
    const v = await formDialog(l ? "Ops log entry" : "Add to the ops log", OPS_FIELDS, l || { LogDate: today(), OpsStatus: "Ongoing" }, { readOnly: !canOps(),
      onDelete: l && canOps() ? () => remove("opsLog", l.ClientRef).then(() => route()) : null });
    if (v) { await save("opsLog", l?.ClientRef, v, `Ops log ${v.Title}`); route(); }
  };
  const al = $("#addLog"); if (al) al.onclick = () => editLog(null);
  const ay = $("#addYard"); if (ay) ay.onclick = () => editTime({ StartAt: nowStamp(), Billable: "No" }, null);
  $$("[data-log]").forEach(tr => tr.onclick = () => editLog(byRef("opsLog", tr.dataset.log)));
  $$("[data-pct]").forEach(b => b.onclick = async () => {
    const d = b.dataset.pct, mine = logs.filter(l => l.LogDate === d), last = mine[mine.length - 1];
    const v = await formDialog(`Max completion rate · ${fmtDate(d)}`, [["CompletionPct", "Completion so far (%)", "num", null, { required: true }]], { CompletionPct: pctOf(d) }, { cols: 1,
      intro: `<p class="small muted">Your estimate of how much of the overall wharf work (cargo receivals, collections and vessel loading) is done, as at the end of this day.${last ? "" : " There's no ops log entry for this day, so one is added for it."}</p>` });
    if (!v) return;
    const pct = RMCBill.num(v.CompletionPct);
    if (pct < 0 || pct > 100) return ask("Enter a percentage from 0 to 100.", { no: false });
    if (last) await save("opsLog", last.ClientRef, { CompletionPct: pct }, `Completion ${fmtDate(d)}`);
    else await save("opsLog", null, { LogDate: d, Title: "Daily completion", OperationType: "Other", OpsStatus: "Ongoing", CompletionPct: pct }, `Completion ${fmtDate(d)}`);
    route();
  });
} };

/* ---------------- Pay: fortnightly timesheets and the payroll export (hours only) ---------------- */
const payTask = t => [t.Notes, t.CallRef ? vesselOf(callOf(t.CallRef))?.Title || callOf(t.CallRef)?.Title : ""].map(x => String(x || "").trim()).filter(Boolean).join(" - ") || "Wharf R&D";
const dmy = d => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "";
function payPeople(from, to) {
  const ts = D.timesheets.filter(t => t.EndAt && t.StaffName && t.StaffName !== "Stevedore gang" && String(t.StartAt).slice(0, 10) >= from && String(t.StartAt).slice(0, 10) <= to);
  return [...new Set(ts.map(t => t.StaffName))].sort().map(n => { const s = D.staff.find(x => x.Title === n) || {};
    return { name: n, position: s.Position || "", crew: s.Crew || "", rows: ts.filter(t => t.StaffName === n).map(t => ({ ...t, task: payTask(t) })) }; });
}
function payrollCsv(from, to) {
  const rows = RMCPay.payrollRows(payPeople(from, to), from, to);
  const head = ["No", "Employee Name", "Position", "From", "To", "Ordinary hours", "Overtime hours", "Double time hours", "Total paid hours", "Days worked", "Crew"];
  const q = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  const out = [head, ...rows.map(r => [r.no, r.name, r.position, dmy(r.from), dmy(r.to), r.ord, r.ot, r.dbl, r.total, r.worked, r.crew])];
  const blob = new Blob(["﻿" + out.map(r => r.map(q).join(",")).join("\r\n")], { type: "text/csv" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `RMCPKW-payroll-hours-${from}-to-${to}.csv`; a.click();
  toast(`${rows.length} people - paste Ordinary hours into "No. of Days" and Overtime hours into the OT formula`);
}
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
PAGES.paysheet = { allowed: canOps, page: () => {
  const [from, to] = String(S.param || "").split("_"); if (!from || !to) { location.hash = "#/report"; return; }
  const hhmm = s => String(s || "").slice(11, 16), h = v => v ? (+v).toFixed(1).replace(/\.0$/, "") : "";
  const people = payPeople(from, to).filter(p => !S.sub || p.name === S.sub);
  const sheet = p => { const r = RMCPay.personDays(p.rows, from, to);
    return `<div class="inv paysheet"><div class="pshead"><img src="assets/rmcpkw-logo.png" alt=""><h2>RMCPK WHARF SUPPORT PERS TIMESHEET</h2></div>
      <div class="psmeta"><div>EMPLOYEE NAME: <b>${esc(p.name.toUpperCase())}</b></div><div>DESIGNATION: <b>${esc((p.position || "").toUpperCase())}</b></div><div>PPE: <b>${esc(dmy(to))}</b></div></div>
      <table class="pst"><thead><tr><th>Day</th><th>Date</th><th>Description of jobs carried out daily</th><th>Time in</th><th>Time out</th><th class="num">Total hrs</th><th class="num">Ord.</th><th class="num">O/time</th><th class="num">Double time</th><th>Signature</th><th>Remarks</th></tr></thead><tbody>
      ${r.days.map(d => `<tr><td>${DAYS[d.weekday]}</td><td>${d.total ? esc(dmy(d.date)) : ""}</td><td>${esc(d.jobs.join(", "))}</td><td>${esc(hhmm(d.in))}</td><td>${esc(hhmm(d.out))}</td>
        <td class="num">${h(d.total)}</td><td class="num">${h(d.ord)}</td><td class="num">${h(d.ot)}</td><td class="num">${h(d.dbl)}</td><td></td><td></td></tr>`).join("")}
      <tr class="sub"><td colspan="5"></td><td class="num">${h(r.total)}</td><td class="num">${h(r.ord)}</td><td class="num">${h(r.ot)}</td><td class="num">${h(r.dbl)}</td><td></td><td></td></tr></tbody></table>
      <div class="pssign"><div>RMC REP NAME: ______________________</div><div>SIGNATURE: ______________________</div><div>DATE: ______________</div></div></div>`; };
  $("#main").innerHTML = `<div class="bar noprint"><a class="btn" href="#/report">Back</a><button class="btn primary" onclick="print()">Print / save as PDF</button>
      <span class="small muted">${people.length} timesheet${people.length === 1 ? "" : "s"} for ${esc(fmtDate(from))} - ${esc(fmtDate(to))}, one page each.</span></div>
    ${people.length ? people.map(sheet).join("") : `<div class="card empty">No time recorded for ${S.sub ? esc(S.sub) + " in " : ""}this period.</div>`}`;
} };
