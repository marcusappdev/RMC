/* =====================================================================
   RMC Wharf - the phone view.
   A screen under PHONE_MAX_PX wide (a phone held upright) gets a short
   menu at the bottom and only the pages that help out on the wharf:
     Today   - alerts, vessels in port and expected, checklist, briefs
     Calls   - one card per call; a call opens as a summary with quick
               events (arrived, first / last lift, delay, sailed...)
     Cargo   - search the wharf by container number, marks or consignee
     Scan    - QR labels and equipment plates (rmc-qr.js)
     More    - alerts, contacts, not yet invoiced, sync, sign out
   Desk work (invoices, pricebook, set-up, manifests, the load master
   tablet) stays on computers and tablets; "Open the full site" in More
   shows everything on this phone until "Back to the phone view".
   Tablets and computers are wider, so they never see this.
   ===================================================================== */
const PHONE_MAX_PX = 600;
const fullSite = () => localStorage.getItem("rmcFullSite") === "1";
const isPhone = () => innerWidth < PHONE_MAX_PX && !fullSite();
let PHONE_LAST = null;
const PHONE = {};                                       // route -> page, used in place of PAGES on a phone
const PHONE_NAV = [["", "Today", "&#9728;"], ["calls", "Calls", "&#9875;"], ["cargo", "Cargo", "&#9638;"], ["scan", "Scan", "&#9635;"], ["more", "More", "&#9776;"]];
const PHONE_TAB = { call: "calls", q: "scan", alerts: "more", contacts: "more" };
const PHONE_OK = new Set(["", "calls", "call", "cargo", "scan", "q", "alerts", "more", "contacts"]);

/* Called by route(): the page to show on a phone, or null for the normal page */
function phoneRoute(next) {
  document.body.classList.toggle("phone", isPhone());
  if (!isPhone()) return null;
  if (next !== PHONE_LAST) { PHONE_LAST = next; scrollTo(0, 0); }
  if (PHONE[next]) return PHONE[next];
  if (PHONE_OK.has(next)) return null;                  // scan, q: the normal page already fits a phone
  return { allowed: () => true, page: deskOnly };
}
function phoneNav() {
  const cur = PHONE_TAB[S.route] ?? S.route, n = typeof myAlerts === "function" ? myAlerts().length : 0;
  return PHONE_NAV.map(([k, label, icon]) => `<a href="#/${k}" class="${k === cur ? "on" : ""}"><span class="pi">${icon}</span>${label}${k === "more" && n ? `<b class="pn">${n}</b>` : ""}</a>`).join("");
}
function phoneBanner() {
  return innerWidth < PHONE_MAX_PX && fullSite() ? `<div class="banner info">Showing the full site on this phone. <a href="#" data-phoneview="1"><b>Back to the phone view</b></a></div>` : "";
}
document.addEventListener("click", e => {
  const a = e.target.closest("[data-phoneview]"); if (!a) return;
  e.preventDefault();
  if (a.dataset.phoneview === "full") localStorage.setItem("rmcFullSite", "1"); else localStorage.removeItem("rmcFullSite");
  location.hash = "#/"; route();
});
let PHONE_WAS = null;
window.addEventListener("resize", () => {
  if ($("#hdr").hidden) return;
  const now = isPhone(); if (PHONE_WAS !== null && now !== PHONE_WAS) route();
  PHONE_WAS = now;
});
function deskOnly() {
  page(`<div class="card empty"><h3>Open this on a computer or tablet</h3>
    <p>This page is set up for a bigger screen. On a phone you have Today, Calls, Cargo and Scan.</p>
    <p><a class="btn primary" href="#/">Back to Today</a> <a class="btn" href="#" data-phoneview="full">Open the full site</a></p></div>`);
}

/* ---------------- cards ---------------- */
const pWhen = c => c.ATD ? `Sailed ${fmtDT(c.ATD)}` : c.ATA ? `In ${fmtDT(c.ATA)}${c.ETD ? " · ETD " + fmtDT(c.ETD) : ""}` : `ETA ${fmtDT(c.ETA) || "not set"}`;
function pCallCard(c) {
  const berth = nameOf("berths", c.BerthRef);
  return `<a class="pcard" href="#/call/${esc(c.ClientRef)}"><div class="pt"><b>${esc(vesselOf(c)?.Title || c.Title)}</b><span class="grow"></span>${tag(c.CallStatus || "Applied")}</div>
    <div>${esc(c.Title)} · ${esc(c.Purpose || "")} · ${berth ? esc(berth) : tag("not allocated", "warn")}${c._pending ? " " + tag("waiting to send", "warn") : ""}</div>
    <div class="small muted">${esc(pWhen(c))}${c.OwnerRef ? " · " + esc(nameOf("clients", c.OwnerRef)) : ""}</div></a>`;
}
function pCargoCard(x) {
  const s = freeInfo(x), gone = ["Loaded", "Collected"].includes(x.CargoState);
  const kind = x.CargoKind === "Container" ? `${x.Size || ""}ft ${x.Box || ""}` : `${x.Qty || ""} pcs`;
  return `<a class="pcard" href="#/q/c/${esc(x.ClientRef)}"><div class="pt"><b>${esc(x.Title || x.Description)}</b><span class="grow"></span>${tag(x.CargoState || "Expected", gone ? "" : x.DateIn ? "ok" : "info")}</div>
    <div>${esc(x.Description || "")}${x.Description ? " · " : ""}${esc(kind)}${RMCBill.yes(x.DG) ? " " + tag("DG", "bad") : ""}${x.Fault ? " " + tag("Fault", "bad") : ""}</div>
    <div class="small muted">${esc(nameOf("clients", billToOf(x)) || "")}${x.LaydownRef ? " · " + esc(nameOf("laydowns", x.LaydownRef)) : ""}
      ${x.DateIn && !x.DateOut ? " · " + (s.chargeable ? tag(`${s.chargeable} day${s.chargeable === 1 ? "" : "s"} charged`, "bad") : tag(`free to ${fmtDate(s.freeUntil)}`, s.days >= RULES.FREE_STORAGE_DAYS - 1 ? "warn" : "ok")) : ""}</div></a>`;
}
const pList = (rows, card, none) => rows.length ? `<div class="plist">${rows.map(card).join("")}</div>` : `<div class="empty">${none}</div>`;

/* ---------------- Today ---------------- */
PHONE[""] = { allowed: () => true, page: () => {
  const t = today(), soon = addDays(t, 7), byTime = (a, b) => String(a.ATA || a.ETA).localeCompare(String(b.ATA || b.ETA));
  const along = D.calls.filter(c => ["Berthed", "Working", "Completed"].includes(c.CallStatus)).sort(byTime);
  const expected = D.calls.filter(c => ["Applied", "Approved"].includes(c.CallStatus) && String(c.ETA || "").slice(0, 10) <= soon).sort(byTime);
  const late = D.cargo.filter(onWharf).filter(x => freeInfo(x).chargeable > 0);
  const due = checklistDue();
  page(`<div class="ptoday"><b>${esc(fmtDate(t))}</b> · ${along.length ? along.length + " vessel" + (along.length > 1 ? "s" : "") + " in port" : "No vessels in port"}</div>
    <div class="pbtns"><button class="btn" id="briefAm">Morning brief</button><button class="btn" id="briefPm">Wharf ops today</button></div>
    <div class="card"><h3>In port</h3>${pList(along, pCallCard, "No vessels alongside.")}</div>
    <div class="card"><h3>Expected in 7 days</h3>${pList(expected, pCallCard, "Nothing expected.")}</div>
    ${due.length ? `<div class="card"><h3>Checklist - still to do</h3><div class="plist">${due.map(({ c, k }) => `<a class="pcard" href="#/call/${esc(c.ClientRef)}">
      <div class="pt"><b>${esc(callName(c))}</b></div><div>${k.due.map(i => tag(i.label, "bad")).join(" ")}</div></a>`).join("")}</div></div>` : ""}
    <a class="card pkpi" href="#/cargo"><b>${D.cargo.filter(onWharf).length}</b> cargo lines on the wharf${late.length ? ` · ${tag(late.length + " past free storage", "bad")}` : ""}</a>`);
  $("#briefAm").onclick = () => briefDialog("morning"); $("#briefPm").onclick = () => briefDialog("evening");
} };

/* ---------------- Calls ---------------- */
PHONE.calls = { allowed: () => true, page: () => {
  const f = S.filter === "all" ? "all" : "open";
  const rows = D.calls.filter(c => f === "all" || OPEN_CALL(c))
    .sort((a, b) => f === "all" ? String(b.ATA || b.ETA).localeCompare(String(a.ATA || a.ETA)) : String(a.ATA || a.ETA).localeCompare(String(b.ATA || b.ETA))).slice(0, 100);
  page(`<div class="card"><div class="bar"><h3>Vessel calls</h3></div>
    <div class="chips" style="margin-bottom:10px">${[["open", "Open"], ["all", "All, newest first"]].map(([k, l]) => `<span class="chip ${k === f ? "on" : ""}" data-pf="${k}">${l}</span>`).join("")}</div>
    ${pList(rows, pCallCard, "No vessel calls.")}</div>`);
  $$("[data-pf]").forEach(c => c.onclick = () => { S.filter = c.dataset.pf; route(); });
} };

/* ---------------- One call: a summary with quick events ---------------- */
const PHONE_EVENTS = ["Toolbox", "First lift", "Last lift", "Hold", "Resume", "Delay", "Berth shift", "Ceased"];
PHONE.call = { allowed: () => true, page: () => {
  const c = callOf(S.param);
  if (!c) { page(`<div class="card empty">That vessel call isn't here${S.param === "new" ? " - new berth applications are made on a computer or tablet" : " (it may have been deleted)"}.<p><a class="btn" href="#/calls">All calls</a></p></div>`); return; }
  const ops = canOps() && !["Cancelled", "Invoiced"].includes(c.CallStatus);
  const cargo = D.cargo.filter(x => x.CallRef === c.ClientRef);
  const n = st => cargo.filter(st).length;
  const evs = eventsOf(c).slice(-8).reverse();
  const kv = (a, b) => b ? `<div><span class="small muted">${a}</span><br><b>${b}</b></div>` : "";
  page(`<div class="pcall"><h2>${esc(vesselOf(c)?.Title || "")}</h2><div>${esc(c.Title)} ${tag(c.CallStatus || "Applied")} ${readyTag(c)}</div></div>
    <div class="card"><div class="pkv">
      ${kv("Purpose", esc(c.Purpose))}${kv("Berth", esc(nameOf("berths", c.BerthRef)) || tag("not allocated", "warn"))}
      ${kv(c.ATA ? "Arrived" : "Expected", esc(fmtDT(c.ATA || c.ETA)))}${kv(c.ATD ? "Sailed" : "Departs (expected)", esc(fmtDT(c.ATD || c.ETD)))}
      ${kv("Shipowner", esc(nameOf("clients", c.OwnerRef)))}${kv("Loading from", c.LoadFrom ? esc(fmtDT(c.LoadFrom)) : "")}${kv("Cargo cut-off", c.CargoCutoff ? esc(fmtDT(c.CargoCutoff)) : "")}</div>
      ${c.BriefNote ? `<p class="small">${esc(c.BriefNote)}</p>` : ""}</div>
    ${ops ? `<div class="card"><h3>Record</h3><div class="pbtns">
      ${!c.ATA ? `<button class="btn primary" data-pmark="arrived">Arrived alongside now</button>` : ""}
      ${c.ATA && !c.ATD ? `<button class="btn primary" data-pmark="sailed">Sailed now</button>` : ""}
      ${PHONE_EVENTS.map(k => `<button class="btn" data-pev="${esc(k)}">${esc(k)}</button>`).join("")}<button class="btn" data-pev="Other">Other…</button></div></div>` : ""}
    <div class="card"><div class="bar"><h3>Cargo</h3><span class="grow"></span>${cargo.length ? `<button class="btn" id="waStatus">Share status</button>` : ""}</div>
      <p>${cargo.length} line${cargo.length === 1 ? "" : "s"} · ${n(x => !x.DateIn)} expected · ${n(onWharf)} on the wharf · ${n(x => ["Loaded", "Collected"].includes(x.CargoState))} loaded or collected</p>
      ${cargo.length ? `<details><summary>Show the cargo lines</summary>${pList(cargo, pCargoCard, "")}</details>` : ""}</div>
    ${checklistCard(c)}
    <div class="card"><h3>Operational report - latest</h3>${evs.length ? `<div class="plist">${evs.map(e => `<div class="pcard"><div class="pt"><b>${esc(e.Kind)}</b><span class="grow"></span><span class="small muted">${esc(fmtDT(e.EventAt))}${e.EndAt ? " - " + esc(hhmmOf(e.EndAt)) : ""}</span></div>
      <div>${esc(e.Title || "")}${RMCBill.yes(e.Chargeable) ? " " + tag("charged", "warn") : ""}</div></div>`).join("")}</div>` : `<div class="empty">Nothing recorded yet.</div>`}</div>`);
  wireChecklist(c);
  const wa = $("#waStatus"); if (wa) wa.onclick = () => statusDialog(c);
  $$("[data-pev]").forEach(b => b.onclick = () => editEvent(null, c, b.dataset.pev === "Other" ? {} : { Kind: b.dataset.pev }));
  $$("[data-pmark]").forEach(b => b.onclick = async () => {
    const arrived = b.dataset.pmark === "arrived";
    if (!(await ask(arrived ? `${vesselOf(c)?.Title || c.Title} arrived alongside now (${fmtDT(nowStamp())})?` : `${vesselOf(c)?.Title || c.Title} sailed now (${fmtDT(nowStamp())})?`, { yes: arrived ? "Arrived" : "Sailed" }))) return;
    const v = arrived ? { ATA: nowStamp() } : { ATD: nowStamp() };
    if (arrived && ["Applied", "Approved"].includes(c.CallStatus)) v.CallStatus = "Berthed";
    if (!arrived && ["Berthed", "Working", "Completed"].includes(c.CallStatus)) v.CallStatus = "Departed";
    await save("calls", c.ClientRef, v, arrived ? "Arrived" : "Sailed"); route();
  });
} };

/* ---------------- Cargo: search the wharf ---------------- */
PHONE.cargo = { allowed: () => true, page: () => {
  const lays = D.laydowns.filter(l => l.Active !== "No");
  const f = S.filter && lays.some(l => l.ClientRef === S.filter) ? S.filter : "";
  page(`<div class="card"><div class="bar"><h3>Cargo on the wharf</h3></div>
    <input id="pq" type="search" placeholder="Container no., marks, consignee…" value="${esc(S.pq || "")}" style="width:100%;margin-bottom:8px" autocomplete="off">
    <select id="play" style="width:100%;margin-bottom:10px"><option value="">All laydown areas</option>${lays.map(l => `<option value="${esc(l.ClientRef)}" ${f === l.ClientRef ? "selected" : ""}>${esc(l.Title)}</option>`).join("")}<option value="*" ${S.filter === "*" ? "selected" : ""}>Everything, including expected and gone</option></select>
    <div id="pres"></div></div>`);
  const draw = () => {
    const q = normMarks(S.pq || ""), words = String(S.pq || "").toLowerCase().split(/\s+/).filter(Boolean);
    const base = S.filter === "*" ? D.cargo : D.cargo.filter(onWharf).filter(x => !f || x.LaydownRef === f);
    const hits = !words.length ? base : base.filter(x => (q && normMarks(x.Title).includes(q)) ||
      words.every(w => `${x.Title} ${x.Description} ${nameOf("clients", billToOf(x))} ${nameOf("laydowns", x.LaydownRef)}`.toLowerCase().includes(w)));
    const shown = hits.slice(0, 60);
    $("#pres").innerHTML = `<p class="small muted">${hits.length} line${hits.length === 1 ? "" : "s"}${hits.length > shown.length ? `, showing the first ${shown.length} - search to narrow it down` : ""}</p>` + pList(shown, pCargoCard, "Nothing matches.");
  };
  $("#pq").oninput = e => { S.pq = e.target.value; draw(); };
  $("#play").onchange = e => { S.filter = e.target.value; route(); };
  draw();
} };

/* ---------------- More ---------------- */
PHONE.more = { allowed: () => true, page: () => {
  const n = typeof myAlerts === "function" ? myAlerts().length : 0;
  let owed = "";
  if (canMoney() && typeof notInvoiced === "function") {
    try { const r = notInvoiced(), sum = r.reduce((t, x) => t + RMCBill.num(x.sub), 0);
      owed = `<div class="pcard"><div class="pt"><b>Not yet invoiced</b><span class="grow"></span><b>${esc(money(sum))}</b></div><div class="small muted">${r.length} client${r.length === 1 ? "" : "s"} on ${new Set(r.map(x => x.c.ClientRef)).size} calls, ex GST. Invoice them on a computer.</div></div>`; } catch {}
  }
  page(`<div class="card"><h3>More</h3><div class="plist">
      <a class="pcard" href="#/alerts"><div class="pt"><b>Alerts</b><span class="grow"></span>${n ? tag(n + " to clear", "bad") : tag("none", "ok")}</div></a>
      <a class="pcard" href="#/contacts"><div class="pt"><b>Contacts</b></div><div class="small muted">Shipowners, agents and consignees: phone and email</div></a>
      ${owed}
      <div class="pcard"><div class="pt"><b>${esc(account?.name || me())}</b><span class="grow"></span><span class="pill">${esc(S.role)}</span></div>
        <div class="pbtns" style="margin-top:8px"><button class="btn" id="pSync">Sync: ${esc(SYNC.error ? "problem" : online() ? (SYNC.waiting ? SYNC.waiting + " waiting" : "up to date") : "offline")}</button><button class="btn" id="pOut">Sign out</button></div></div>
      <a class="pcard" href="#" data-phoneview="full"><div class="pt"><b>Open the full site</b></div><div class="small muted">Every page, as on a computer. Come back from the banner at the top.</div></a></div></div>`);
  $("#pSync").onclick = openSyncPanel; $("#pOut").onclick = signOut;
} };

/* ---------------- Alerts (cards) ---------------- */
PHONE.alerts = { allowed: () => true, page: () => {
  const rows = (D.alerts || []).filter(a => RMCAlerts.visible(a, me(), S.role) && !a.AckAt).sort((a, b) => String(b.RaisedAt || "").localeCompare(String(a.RaisedAt || "")));
  page(`<div class="card"><div class="bar"><h3>Alerts to clear</h3><span class="grow"></span>${rows.length > 1 ? `<button class="btn" data-ackall="1">Clear all</button>` : ""}</div>
    ${rows.length ? `<div class="plist">${rows.map(a => { const [label, level] = AK(a.Kind); return `<div class="pcard"><div class="pt">${tag(label, a.Level || level)}<span class="grow"></span><span class="small muted">${esc(fmtDT(a.RaisedAt))}</span></div>
      <div>${esc(a.Body || a.Title)}</div><div class="pbtns" style="margin-top:6px">${a.Link ? `<a class="btn" href="${esc(a.Link)}">Open</a>` : ""}<button class="btn primary" data-ack="${esc(a.ClientRef)}">Clear</button></div></div>`; }).join("")}</div>`
      : `<div class="empty">Nothing to clear.</div>`}</div>`);
} };

/* ---------------- Contacts (read only) ---------------- */
PHONE.contacts = { allowed: () => true, page: () => {
  page(`<div class="card"><div class="bar"><h3>Contacts</h3></div>
    <input id="pcq" type="search" placeholder="Search name or contact…" value="${esc(S.pcq || "")}" style="width:100%;margin-bottom:10px" autocomplete="off"><div id="pcres"></div></div>`);
  const draw = () => {
    const w = String(S.pcq || "").toLowerCase().split(/\s+/).filter(Boolean);
    const rows = D.clients.filter(c => w.every(x => `${c.Title} ${c.Contact} ${c.ClientType}`.toLowerCase().includes(x))).sort((a, b) => String(a.Title).localeCompare(String(b.Title)));
    $("#pcres").innerHTML = pList(rows, c => `<div class="pcard"><div class="pt"><b>${esc(c.Title)}</b><span class="grow"></span><span class="small muted">${esc(c.ClientType || "")}</span></div>
      ${c.Contact ? `<div>${esc(c.Contact)}</div>` : ""}
      <div class="pbtns">${c.Phone ? `<a class="btn" href="tel:${esc(String(c.Phone).replace(/[^\d+]/g, ""))}">Call ${esc(c.Phone)}</a>` : ""}${c.Email ? `<a class="btn" href="mailto:${esc(c.Email)}">Email</a>` : ""}</div></div>`, "No contacts match.");
  };
  $("#pcq").oninput = e => { S.pcq = e.target.value; draw(); };
  draw();
} };
