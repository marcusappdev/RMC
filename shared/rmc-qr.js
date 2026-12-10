/* =====================================================================
   RMC Wharf - QR codes.
     Cargo labels   #/labels/<call>  (A4 sheet, 2 x 4)  #/label/<cargo> (one
                    100 x 75 mm label for a label printer). Printed at
                    receival, stuck on the unit.
     Cargo card     #/q/c/<cargo> - what a scan opens: the unit, storage days,
                    charges so far, and Moved / Loaded / Released / Damaged
                    buttons that log each movement with who and when
                    (RMC_CargoMoves). A move can be marked chargeable.
     Scanner        #/scan - the tablet's camera reads the label (or type the
                    container number). A phone's own camera app also opens the
                    link on the label.
   A label's QR holds a link to this app, so it only shows anything to
   people who can sign in.
   ===================================================================== */
const qrLink = (kind, ref) => `${location.origin}${location.pathname}#/q/${kind}/${encodeURIComponent(ref)}`;
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Couldn't load " + src)); document.head.appendChild(s); });
}
async function qrSvg(text) {
  if (typeof qrcode === "undefined") await loadScript("shared/vendor/qrcode.js?v=2.0.4");
  const q = qrcode(0, "M"); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}
/* fill every <span data-qr="link"> on the page */
async function fillQRs() {
  for (const el of $$("[data-qr]")) { try { el.innerHTML = await qrSvg(el.dataset.qr); } catch (e) { el.textContent = "QR couldn't be made: " + e.message; } }
}

/* ---------------- labels ---------------- */
function labelHTML(x) {
  const c = callOf(x.CallRef);
  const kind = x.CargoKind === "Container" ? `${x.Size || ""}ft ${x.ContType || ""} ${x.Box || ""}`.replace(/\s+/g, " ").trim() : (x.CargoKind || "");
  return `<div class="qlabel"><div class="qcode" data-qr="${esc(qrLink("c", x.ClientRef))}"></div>
    <div class="qtext"><div class="qco">${esc(BRAND.COMPANY)}</div><div class="qmarks">${esc(x.Title)}</div>
      <div>${esc(x.Description || "")}</div>
      <div><b>${esc(nameOf("clients", x.ConsigneeRef) || nameOf("clients", c?.OwnerRef) || "")}</b></div>
      <div>${esc(callName(c))} · ${esc(x.Direction || "")}</div>
      <div>${esc(kind)}${x.Qty ? ` · ${esc(x.Qty)} pc${RMCBill.num(x.Qty) === 1 ? "" : "s"}` : ""}${x.Kg ? ` · ${esc(x.Kg)} kg` : ""}
        ${RMCBill.yes(x.DG) ? ' <span class="qdg">DG</span>' : ""}${RMCBill.yes(x.OOG) ? ' <span class="qdg">OOG</span>' : ""}</div>
      <div class="small">${x.DateIn ? "In " + esc(fmtDate(x.DateIn)) : "Expected"}${x.LaydownRef ? " · " + esc(nameOf("laydowns", x.LaydownRef)) : ""}</div></div></div>`;
}
PAGES.labels = { allowed: () => true, page: () => {
  const c = callOf(S.param);
  const only = S.sub ? S.sub.split(",") : null;
  const rows = D.cargo.filter(x => only ? only.includes(x.ClientRef) : x.CallRef === S.param).filter(x => !["Loaded", "Collected"].includes(x.CargoState) || only);
  $("#main").innerHTML = `<div class="bar noprint"><a class="btn" href="${c ? `#/call/${esc(c.ClientRef)}/manifest` : "#/cargo"}">Back</a>
      <span>${rows.length} label${rows.length === 1 ? "" : "s"} on A4 (2 across, 4 down) - stick one on each unit.</span><span class="grow"></span><button class="btn primary" onclick="print()">Print</button></div>
    <div class="qsheet">${rows.map(labelHTML).join("") || `<div class="empty">No cargo to label.</div>`}</div>`;
  document.body.dataset.print = "labels"; fillQRs();
} };
PAGES.label = { allowed: () => true, page: () => {
  const x = byRef("cargo", S.param); if (!x) { page(`<div class="card empty">That cargo isn't here.</div>`); return; }
  $("#main").innerHTML = `<div class="bar noprint"><a class="btn" href="#/q/c/${esc(x.ClientRef)}">Back</a><span>One 100 x 75 mm label (label printer). For A4 use the manifest's <b>Print QR labels</b>.</span>
      <span class="grow"></span><button class="btn primary" onclick="print()">Print</button></div>${labelHTML(x)}`;
  document.body.dataset.print = "label"; fillQRs();
} };
window.addEventListener("hashchange", () => { delete document.body.dataset.print; });

/* ---------------- what a cargo scan opens ---------------- */
const MOVE_TAG = { Received: "ok", Moved: "info", Loaded: "ok", Released: "ok", Damaged: "bad", Note: "" };
function itemCharges(x) {
  const c = callOf(x.CallRef);
  if (!c || !canMoney()) return null;
  return RMCBill.callCharges({ ...rateCtx(), call: { OwnerRef: c.OwnerRef, VesselInvoiceRef: "-" }, cargo: [x], moves: D.moves.filter(m => m.CargoRef === x.ClientRef),
    laydowns: mapOf("laydowns"), equipment: {}, today: today(), now: nowStamp() });
}
PAGES.q = { allowed: () => true, page: () => {
  if (S.param === "e" && typeof equipCard === "function") return equipCard(S.sub);
  const x = byRef("cargo", S.sub);
  if (S.param !== "c" || !x) { page(`<div class="card empty">That code isn't for anything in this app (it may have been deleted).<p><a class="btn" href="#/scan">Scan again</a></p></div>`); return; }
  const c = callOf(x.CallRef), s = freeInfo(x), ch = itemCharges(x), ops = canOps();
  const moves = D.moves.filter(m => m.CargoRef === x.ClientRef).sort((a, b) => String(b.MovedAt).localeCompare(String(a.MovedAt)));
  const gone = ["Loaded", "Collected"].includes(x.CargoState);
  const kv = (a, b) => b ? `<div><span class="small muted">${a}</span><br><b>${b}</b></div>` : "";
  page(`<div class="bar"><h2>${esc(x.Title)}</h2> ${tag(x.CargoState || "Expected", gone ? "" : x.DateIn ? "ok" : "info")}${RMCBill.yes(x.DG) ? tag("DG", "bad") : ""}${x.Fault ? tag("Fault", "bad") : ""}
      <span class="grow"></span><a class="btn" href="#/scan">Scan another</a><a class="btn" href="#/label/${esc(x.ClientRef)}">Print label</a></div>
    ${x.Fault ? `<div class="banner err">Fault: ${esc(x.Fault)}</div>` : ""}
    <div class="card"><div class="grid3 qinfo">
      ${kv("Description", esc(x.Description))}${kv("Vessel call", c ? `<a href="#/call/${esc(c.ClientRef)}/manifest">${esc(callName(c))}</a>` : "")}${kv("Direction", esc(x.Direction))}
      ${kv("Consignee / charged to", esc(nameOf("clients", billToOf(x))))}${kv("Laydown", esc(nameOf("laydowns", x.LaydownRef)) || "-")}
      ${kv("Kind", esc(`${x.CargoKind || ""} ${x.CargoKind === "Container" ? `${x.Size || ""}ft ${x.ContType || ""} ${x.Box || ""}` : `${x.Qty || ""} pcs`}`))}
      ${kv("On the wharf", x.DateIn ? esc(fmtDate(x.DateIn)) + (x.DateOut ? " to " + esc(fmtDate(x.DateOut)) : "") : "not yet")}
      ${x.DateIn ? kv("Storage", `${s.days} day${s.days === 1 ? "" : "s"} · ${s.chargeable ? tag(`${s.chargeable} charged`, "bad") : `free until ${esc(fmtDate(s.freeUntil))}`}`) : ""}
      ${x.Truck ? kv("Truck", esc(x.Truck)) : ""}</div></div>
    ${ops && !gone ? `<div class="card"><h3>Record a movement</h3><div class="qbtns">
      ${!x.DateIn && x.Direction !== "Discharge" ? `<button class="btn primary" data-qm="Received">Received (delivery docket)</button>` : ""}
      ${!x.DateIn && x.Direction === "Discharge" ? `<button class="btn primary" data-qm="Discharged">Discharged to laydown</button>` : ""}
      <button class="btn" data-qm="Moved">Moved</button>
      ${x.Direction !== "Discharge" ? `<button class="btn primary" data-qm="Loaded">Loaded on vessel</button>` : ""}
      ${x.Direction === "Discharge" || x.DateIn ? `<button class="btn" data-qm="Released">Released to truck</button>` : ""}
      <button class="btn danger" data-qm="Damaged">Damaged / fault</button><button class="btn" data-qm="Note">Note</button></div></div>` : ""}
    ${ch ? `<div class="card"><h3>Charges so far for this unit</h3>${ch.lines.length ? linesTable(ch.lines) + `<p class="small">Ex GST: <b>${money(ch.lines.reduce((t, l) => t + RMCBill.num(l.amount), 0))}</b>. Handling already invoiced isn't shown.</p>` : `<div class="empty">Nothing charged yet.</div>`}</div>` : ""}
    <div class="card"><h3>Movements</h3>${moves.length ? `<table><thead><tr><th>When</th><th>Movement</th><th>Where</th><th>By</th><th>Notes</th></tr></thead><tbody>
      ${moves.map(m => `<tr><td class="nowrap">${esc(fmtDT(m.MovedAt))}</td><td>${tag(m.Move, MOVE_TAG[m.Move] ?? "")}${RMCBill.yes(m.Chargeable) ? tag("charged" + (m.InvoiceRef ? ", invoiced" : ""), "warn") : ""}</td>
        <td>${esc([nameOf("laydowns", m.FromLaydown), nameOf("laydowns", m.ToLaydown)].filter(Boolean).join(" to "))}${m.Truck ? esc(" truck " + m.Truck) : ""}</td>
        <td class="small">${esc(String(m.MovedBy || "").split("@")[0])}</td><td>${esc(m.Notes || "")}${m.Photo ? ` <span class="small muted">photo ${esc(m.Photo)}</span>` : ""}</td></tr>`).join("")}</tbody></table>`
      : `<div class="empty">No movements scanned yet.</div>`}</div>`);
  $$("[data-qm]").forEach(b => b.onclick = () => cargoMove(x, b.dataset.qm));
} };
/* One movement: updates the cargo line and logs who / when / where in RMC_CargoMoves */
async function cargoMove(x, move) {
  const c = callOf(x.CallRef), log = async (extra) => save("moves", null, { Title: `${move} ${x.Title}`, Move: move, CargoRef: x.ClientRef, CallRef: x.CallRef || "",
    MovedAt: nowStamp(), MovedBy: me(), Chargeable: "No", ...extra }, `${x.Title} ${move.toLowerCase()}`);
  if (move === "Received") {
    await receiveCargo(x, c);
    const y = byRef("cargo", x.ClientRef); if (y?.DateIn) await log({ ToLaydown: y.LaydownRef || "", Notes: y.DDNo ? "DD " + y.DDNo : "" });
    return route();
  }
  if (move === "Discharged") {
    const v = await formDialog(`Discharged ${x.Title}`, [["LaydownRef", "Laydown area", "ref:laydowns"]], { LaydownRef: x.LaydownRef || c?.LaydownRef || "" }, { ok: "Discharged" });
    if (!v) return;
    const f = { CargoState: "On wharf", DateIn: today(), LaydownRef: v.LaydownRef }; if (!x.TalliedAt) { f.TalliedAt = nowStamp(); f.TalliedBy = me(); }
    await save("cargo", x.ClientRef, f, `${x.Title} discharged`); await log({ Move: "Discharged", ToLaydown: v.LaydownRef }); return route();
  }
  if (move === "Moved") {
    const v = await formDialog(`Moved ${x.Title}`, [["ToLaydown", "Moved to (laydown area)", "ref:laydowns", null, { required: true }], ["Notes", "Notes", "note"],
      ["Chargeable", "Charge the client for this move", "yn"], ["RateCode", "Pricebook item for the move", "code"]], { Chargeable: "No" }, { ok: "Moved" });
    if (!v) return;
    if (v.Chargeable === "Yes" && !v.RateCode) return ask("Choose the pricebook item to charge for the move.", { no: false });
    const from = x.LaydownRef || "";
    await save("cargo", x.ClientRef, { LaydownRef: v.ToLaydown }, `${x.Title} moved`);
    await log({ ...v, FromLaydown: from, BillToRef: billToOf(x) || "" }); return route();
  }
  if (move === "Loaded") {
    if (c && RMCStatus.isLoadSide(x) && !(await loadGate(c))) return;
    const f = { CargoState: "Loaded", DateOut: today() }; if (!x.TalliedAt) { f.TalliedAt = nowStamp(); f.TalliedBy = me(); }
    await save("cargo", x.ClientRef, f, `${x.Title} loaded`); await log({ FromLaydown: x.LaydownRef || "" }); return route();
  }
  if (move === "Released") {
    const v = await formDialog(`Release ${x.Title} to a truck`, [["Truck", "Truck (rego / driver)", "text", null, { required: true }], ["Notes", "Released to / notes", "note"]], { Truck: x.Truck || "" }, { ok: "Released" });
    if (!v) return;
    const f = { CargoState: "Collected", DateOut: today(), Truck: v.Truck }; if (!x.TalliedAt && x.Direction === "Discharge") { f.TalliedAt = nowStamp(); f.TalliedBy = me(); }
    await save("cargo", x.ClientRef, f, `${x.Title} released`); await log({ Truck: v.Truck, Notes: v.Notes || "", FromLaydown: x.LaydownRef || "" }); return route();
  }
  if (move === "Damaged" || move === "Note") {
    const dmg = move === "Damaged";
    const v = await formDialog(dmg ? `Damage or fault on ${x.Title}` : `Note on ${x.Title}`, [["Notes", dmg ? "What's wrong (e.g. reefer not cooling, dented door, leaking)" : "Note", "note", null, { required: true }]], {},
      { ok: "Save", intro: `<label>Photo (optional)<input type="file" accept="image/*" capture="environment" id="qmPhoto"></label>` });
    if (!v) return;
    const file = $("#qmPhoto")?.files?.[0]; let photo = "";
    if (file) photo = await saveDoc(file, { Title: `${move} ${x.Title}`, DocType: dmg ? "Damage photo" : "Cargo photo", DocDate: today(), CallRef: x.CallRef || "" }, callName(c) || "Cargo", `${move} photo ${x.Title}`);
    if (dmg) await save("cargo", x.ClientRef, { Fault: String(v.Notes).slice(0, 250) }, `${x.Title} damaged`);      // raises the "cargo fault" alert
    await log({ Notes: v.Notes, Photo: photo, ToLaydown: x.LaydownRef || "" }); return route();
  }
}

/* ---------------- scanner ---------------- */
let SCAN = null;
function stopScan() { if (SCAN) { SCAN.stop = true; SCAN.stream?.getTracks().forEach(t => t.stop()); SCAN = null; } }
window.addEventListener("hashchange", () => { if (!location.hash.startsWith("#/scan")) stopScan(); });
const normMarks = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
function scanResult(text) {
  text = String(text || "").trim();
  const i = text.indexOf("#/q/");
  if (i >= 0) { stopScan(); location.hash = text.slice(i); return true; }
  const n = normMarks(text); if (!n) return false;
  const hits = D.cargo.filter(x => normMarks(x.Title).includes(n)).sort((a, b) => (["Loaded", "Collected"].includes(a.CargoState) - ["Loaded", "Collected"].includes(b.CargoState)));
  if (hits.length === 1) { stopScan(); location.hash = "#/q/c/" + hits[0].ClientRef; return true; }
  const eq = D.equipment.filter(e => normMarks(e.AssetId) === n || normMarks(e.Title) === n);
  if (eq.length === 1 && typeof equipCard === "function") { stopScan(); location.hash = "#/q/e/" + eq[0].ClientRef; return true; }
  $("#scanHits").innerHTML = hits.length ? `<table><tbody>${hits.slice(0, 30).map(x => `<tr class="go" data-href="#/q/c/${esc(x.ClientRef)}"><td>${esc(x.Title)}</td><td>${esc(x.Description || "")}</td><td>${esc(callName(callOf(x.CallRef)))}</td><td>${esc(x.CargoState || "Expected")}</td></tr>`).join("")}</tbody></table>`
    : `<div class="empty">Nothing matches "${esc(text)}".</div>`;
  wireHref(); return false;
}
PAGES.scan = { allowed: () => true, page: () => {
  stopScan();
  page(`<div class="card"><div class="bar"><h3>Scan a QR label</h3><span class="grow"></span><button class="btn" id="scanStart">Start camera</button></div>
    <div class="scanbox"><video id="scanVideo" playsinline muted></video><canvas id="scanCanvas" hidden></canvas></div>
    <p class="small muted" id="scanMsg">Point the camera at a cargo label or an equipment plate. A phone's own camera app opens the label's link too.</p>
    <form id="scanForm" class="bar"><label style="flex:1">Or type a container number / marks<input name="q" autocomplete="off" placeholder="e.g. ABCU 123 4567"></label><button class="btn primary">Find</button></form>
    <div id="scanHits"></div></div>`);
  $("#scanForm").onsubmit = e => { e.preventDefault(); scanResult(e.target.q.value); };
  $("#scanStart").onclick = startScan;
  startScan();
} };
async function startScan() {
  stopScan();
  const msg = t => { const m = $("#scanMsg"); if (m) m.textContent = t; };
  if (!navigator.mediaDevices?.getUserMedia) return msg("This browser can't use the camera here - type the container number instead.");
  const me_ = SCAN = { stop: false };
  try { me_.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }); }
  catch (e) { SCAN = null; return msg("The camera couldn't start (" + (e.name === "NotAllowedError" ? "permission was refused - allow the camera for this site" : e.message) + "). Type the container number instead."); }
  if (me_.stop) { me_.stream.getTracks().forEach(t => t.stop()); return; }
  const v = $("#scanVideo"); v.srcObject = me_.stream; await v.play().catch(() => {});
  let detector = null;
  if ("BarcodeDetector" in window) { try { detector = new BarcodeDetector({ formats: ["qr_code"] }); } catch { detector = null; } }
  if (!detector && typeof jsQR === "undefined") { try { await loadScript("shared/vendor/jsQR.js?v=1.4.0"); } catch (e) { return msg("The QR reader couldn't load - type the container number instead."); } }
  msg("Looking for a QR code…");
  const cv = $("#scanCanvas"), cx = cv.getContext("2d", { willReadFrequently: true });
  const tickScan = async () => {
    if (me_.stop || SCAN !== me_ || !document.body.contains(v)) return;
    try {
      if (v.readyState >= 2) {
        let text = "";
        if (detector) { const r = await detector.detect(v); text = r[0]?.rawValue || ""; }
        else { cv.width = v.videoWidth; cv.height = v.videoHeight; cx.drawImage(v, 0, 0); const img = cx.getImageData(0, 0, cv.width, cv.height); text = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data || ""; }
        if (text && scanResult(text)) return;
      }
    } catch (e) { console.warn("scan", e); }
    setTimeout(tickScan, 250);
  };
  tickScan();
}


/* ---------------- equipment QR plates ----------------
   #/plates prints a plate for each machine (A4, 2 x 3); scanning one opens #/q/e/<machine>:
   start a docket (vessel call or yard work, hour meter, operator, pre-hire check), stop it
   (hour meter, fuel, breakdown hours, off-hire check), or report a defect (raises an alert;
   "out of service" stops it being started until the defect is cleared). */
PAGES.plates = { allowed: () => true, page: () => {
  const rows = D.equipment.filter(e => e.Active !== "No").sort((a, b) => String(a.AssetId || a.Title).localeCompare(String(b.AssetId || b.Title)));
  $("#main").innerHTML = `<div class="bar noprint"><a class="btn" href="#/setup">Back</a><span>${rows.length} equipment plate${rows.length === 1 ? "" : "s"} on A4 - laminate and fix one in each cab.</span><span class="grow"></span><button class="btn primary" onclick="print()">Print</button></div>
    <div class="qsheet plates">${rows.map(e => `<div class="qplate"><div class="qco">${esc(BRAND.COMPANY)}</div><div class="qcode" data-qr="${esc(qrLink("e", e.ClientRef))}"></div>
      <div class="qmarks">${esc(e.AssetId || "")}</div><div><b>${esc(e.Title)}</b></div><div class="small">${esc(e.EquipType || "")}${e.Owner === "Subcontract" ? " · " + esc(e.Supplier || "subcontracted") : ""}</div>
      <div class="small">Scan to start / stop the docket or report a defect</div></div>`).join("") || `<div class="empty">No equipment yet.</div>`}</div>`;
  document.body.dataset.print = "labels"; fillQRs();
} };
const lastMeter = ref => { const k = D.dockets.filter(d => d.EquipRef === ref && RMCBill.num(d.EngineFinish) > 0).sort((a, b) => String(b.EndAt || "").localeCompare(String(a.EndAt || "")))[0]; return k ? RMCBill.num(k.EngineFinish) : ""; };
function equipCard(ref) {
  const e = byRef("equipment", ref);
  if (!e) { page(`<div class="card empty">That machine isn't in the app (it may have been deleted).<p><a class="btn" href="#/scan">Scan again</a></p></div>`); return; }
  const run = D.dockets.find(k => k.EquipRef === e.ClientRef && k.StartAt && !k.EndAt), ops = canOps();
  const recent = D.dockets.filter(k => k.EquipRef === e.ClientRef).sort((a, b) => String(b.StartAt || "").localeCompare(String(a.StartAt || ""))).slice(0, 10);
  const off = RMCBill.yes(e.OutOfService);
  page(`<div class="bar"><h2>${esc(eqName(e))}</h2> ${run ? tag(RMCBill.yes(run.Standby) ? "On standby" : "Running", "ok") : tag("Idle", "")}${e.DefectOpen ? tag(off ? "Out of service" : "Defect", "bad") : ""}
      <span class="grow"></span><a class="btn" href="#/scan">Scan another</a></div>
    ${e.DefectOpen ? `<div class="banner err"><b>Defect reported</b> ${esc(fmtDT(e.DefectAt))} by ${esc(String(e.DefectBy || "").split("@")[0])}: ${esc(e.DefectOpen)}${off ? " - out of service" : ""}${e.DefectPhoto ? ` (photo ${esc(e.DefectPhoto)})` : ""}</div>` : ""}
    <div class="card"><div class="grid3 qinfo">
      <div><span class="small muted">Type</span><br><b>${esc(e.EquipType || "-")}</b></div><div><span class="small muted">Owned by</span><br><b>${esc(e.Owner === "Subcontract" ? "Subcontracted - " + (e.Supplier || "") : "RMC")}</b></div>
      <div><span class="small muted">Last hour meter</span><br><b>${esc(lastMeter(e.ClientRef) || "-")}</b></div>
      ${run ? `<div><span class="small muted">Docket</span><br><b><a href="#/docket/${esc(run.ClientRef)}">${esc(run.Title)}</a></b></div><div><span class="small muted">Working on</span><br><b>${esc(run.CallRef ? callName(callOf(run.CallRef)) : "Yard work" + (run.Project ? " - " + run.Project : ""))}</b></div>
        <div><span class="small muted">Since</span><br><b>${esc(fmtDT(run.StartAt))}</b>${run.Operator ? ` · ${esc(run.Operator)}` : ""}</div>` : ""}</div></div>
    ${ops ? `<div class="card"><div class="qbtns">${run ? `<button class="btn primary" id="eqStop">Stop docket ${esc(run.Title)}</button>` : `<button class="btn primary" id="eqStart" ${off ? "disabled" : ""}>Start a docket</button><button class="btn" id="eqStandby" ${off ? "disabled" : ""}>Start on standby</button>`}
      ${e.DefectOpen ? `<button class="btn" id="eqFixed">Defect fixed</button>` : ""}<button class="btn danger" id="eqDefect">Report a defect</button></div>
      ${off && !run ? `<p class="small muted">Out of service: it can't be started until the defect is marked fixed.</p>` : ""}</div>` : ""}
    <div class="card"><h3>Recent dockets</h3>${recent.length ? `<table><thead><tr><th>Docket</th><th>Vessel call / work</th><th>Start</th><th>Stop</th><th class="num">Hours</th><th>Operator</th></tr></thead><tbody>
      ${recent.map(k => `<tr class="go" data-href="#/docket/${esc(k.ClientRef)}"><td>${esc(k.Title)}</td><td>${esc(k.CallRef ? callName(callOf(k.CallRef)) : "Yard work")}</td><td>${esc(fmtDT(k.StartAt))}</td><td>${esc(fmtDT(k.EndAt))}</td>
        <td class="num">${k.EndAt ? (RMCBill.docketMinutes(k) / 60).toFixed(1) : ""}</td><td>${esc(k.Operator || "")}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">No dockets yet.</div>`}</div>`);
  wireHref();
  const st = $("#eqStart"), sb = $("#eqStandby"); if (st) st.onclick = () => equipStart(e, false); if (sb) sb.onclick = () => equipStart(e, true);
  const sp = $("#eqStop"); if (sp) sp.onclick = () => equipStop(run, e);
  $("#eqDefect") && ($("#eqDefect").onclick = () => equipDefect(e));
  const fx = $("#eqFixed"); if (fx) fx.onclick = async () => { const v = await formDialog(`Defect fixed - ${eqName(e)}`, [["DefectFixNote", "What was done", "note"]], {}, { ok: "Fixed" }); if (!v) return;
    await save("equipment", e.ClientRef, { DefectOpen: "", OutOfService: "No", DefectFixedAt: nowStamp(), DefectFixedBy: me(), DefectFixNote: v.DefectFixNote || "" }, `${e.Title} defect fixed`); route(); };
}
async function equipStart(e, standby) {
  const calls = D.calls.filter(ACTIVE_CALL);
  const v = await formDialog(`${standby ? "Standby" : "Start"} - ${eqName(e)}`, [
    ["CallRef", "Vessel call (blank = yard work, no vessel)", "sel", [["", "Yard work (no vessel)"], ...calls.map(c => [c.ClientRef, callName(c)])]],
    ["Project", "Yard work / project (if no vessel)"], ["Operator", "Operator / driver", "text", null, { required: true }],
    ["EngineStart", "Hour meter now", "num"], ["Activity", "What it's doing"], ["PreHireCheck", "Pre-start check done", "yn"], ["BillToRef", "Charge to (blank = shipowner)", "ref:clients"]],
    { CallRef: calls.length === 1 ? calls[0].ClientRef : "", EngineStart: lastMeter(e.ClientRef), PreHireCheck: "Yes" }, { ok: "Start" });
  if (!v) return;
  await save("dockets", null, { ...v, Title: RMCBill.nextNumber(D.dockets.map(x => x.Title), "DK", 5), EquipRef: e.ClientRef, RateCode: e.RateCode || "", StartAt: nowStamp(),
    Standby: standby ? "Yes" : "No", EnteredBy: me(), CompletedBy: me() }, `${e.Title} started`);
  const c = callOf(v.CallRef); if (c?.CallStatus === "Berthed") await save("calls", c.ClientRef, { CallStatus: "Working" });
  route();
}
async function equipStop(k, e) {
  const v = await formDialog(`Stop ${k.Title} - ${eqName(e)}`, [["EndAt", "Stopped", "dt"], ["EngineFinish", `Hour meter now${k.EngineStart ? " (started at " + k.EngineStart + ")" : ""}`, "num"], ["Activity", "What it did"],
    ["FuelLitres", "Fuel supplied (litres)", "num"], ["BreakdownHours", "Breakdown / repair (hours, not charged)", "num"], ["Defect", "Defect / damage found (alerts the office)"],
    ["OffHireCheck", "Off-hire check complete", "yn"]], { ...k, EndAt: nowStamp() }, { ok: "Stop" });
  if (!v) return;
  if (RMCBill.num(v.EngineFinish) && RMCBill.num(k.EngineStart) && RMCBill.num(v.EngineFinish) < RMCBill.num(k.EngineStart)) return ask("The hour meter now is less than when it started - check the reading.", { no: false });
  await save("dockets", k.ClientRef, v, `${k.Title} stopped`);
  if (v.Defect) await save("equipment", e.ClientRef, { DefectOpen: v.Defect, DefectAt: nowStamp(), DefectBy: me() }, `${e.Title} defect`);
  route();
}
async function equipDefect(e) {
  const v = await formDialog(`Report a defect - ${eqName(e)}`, [["DefectOpen", "What's wrong", "note", null, { required: true }], ["OutOfService", "Out of service (can't be used)", "yn"]], { OutOfService: "No" },
    { ok: "Report", intro: `<label>Photo (optional)<input type="file" accept="image/*" capture="environment" id="eqPhoto"></label>` });
  if (!v) return;
  const file = $("#eqPhoto")?.files?.[0]; let photo = "";
  if (file) photo = await saveDoc(file, { Title: `Defect ${eqName(e)}`, DocType: "Equipment defect", DocDate: today() }, "Equipment", `Defect photo ${e.Title}`);
  await save("equipment", e.ClientRef, { DefectOpen: String(v.DefectOpen).slice(0, 250), OutOfService: v.OutOfService, DefectAt: nowStamp(), DefectBy: me(), DefectPhoto: photo }, `${e.Title} defect`);
  route();
}
