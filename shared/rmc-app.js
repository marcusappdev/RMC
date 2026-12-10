/* =====================================================================
   RMC Wharf - the app shell: start-up, data, roles, menus, forms.
   Screens are in rmc-ops.js (calls, manifest, cargo, load master tablet)
   and rmc-money.js (charges, invoices, quotes, pricebook).

   Roles come from the RMC_Staff list (HubRole):
     Admin      - everything, incl. pricebook rates, staff, setup, settings
     Office     - calls, cargo, clients, charges, quotes and invoices
     LoadMaster - calls, manifests, cargo, the tablet (dockets, timesheets,
                  provisions). Sees no money.
     Viewer     - looks only
   The role only decides which screens open - SharePoint permissions on
   the lists (the OFFICE_GROUP) still decide who can read or change data.
   ===================================================================== */
const ROLES = RMC_ROLES;
const S = { role: "", roleSource: "", route: "", param: "", sub: "", missing: [], loadErr: null, filter: "", q: "" };
let D = { at: "", offlineCopy: false };
const KINDS = ["staff", "clients", "vessels", "berths", "laydowns", "equipment", "calls", "cargo", "dockets", "timesheets", "provisions",
  "rates", "clientRates", "invoices", "settings", "opsLog", "events", "alerts", "moves"];
KINDS.forEach(k => D[k] = []);
const is = (...r) => r.includes(S.role);
const canOps = () => is("Admin", "Office", "LoadMaster");
const canMoney = () => is("Admin", "Office");
const isAdmin = () => is("Admin");
const nowStamp = () => { const d = new Date(); return `${ymd(d)} ${hhmm(d)}`; };
const kindOfList = list => KINDS.find(k => LISTS[k] === list);
const byRef = (kind, ref) => ref ? D[kind].find(r => r.ClientRef === ref) : null;
const nameOf = (kind, ref) => byRef(kind, ref)?.Title || "";
const money = n => (Math.round(RMCBill.num(n) * 100) / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDT = s => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(s || "")); return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}${m[4] ? " " + m[4] + ":" + m[5] : ""}` : ""; };
const qs = o => Object.entries(o).filter(([, v]) => v).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
const setting = key => D.settings.find(s => s.Title === key)?.Value || "";

/* ---------------- start ---------------- */
document.addEventListener("DOMContentLoaded", () => start());     // after rmc-ops.js and rmc-money.js have loaded
async function start() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(e => console.warn("offline support unavailable", e));
  try { await initAuth(); }
  catch (e) { return fatal("Microsoft sign-in couldn't start: " + esc(e.message)); }
  if (!DEMO && !account) return renderSignIn();
  SYNC.onChange = renderWho;
  SENT_HOOKS.push((op, saved) => {                       // sent: the row is no longer "waiting to send"
    const k = kindOfList(op.list), row = k && D[k].find(r => r.ClientRef === op.ref);
    if (row && saved) { row.id = saved.id; delete row._pending; }
  });
  await loadData();
  if (S.loadErr && !D.at) return fatal(isForbidden(S.loadErr)
    ? `You don't have access to the ${esc(BRAND.SHORT)} wharf site. Ask an administrator to add you to the <b>${esc(BRAND.OFFICE_GROUP)}</b> group.`
    : "Couldn't load from SharePoint: " + esc(S.loadErr.message), true);
  if (DEMO) await seedDemo();
  resolveRole();
  if (S.role === "None") return fatal(`You're signed in as <b>${esc(me())}</b>, but you're not on the ${esc(BRAND.SHORT)} staff list. Ask an administrator to add you under <b>Staff</b>.`, true);
  document.body.classList.toggle("tablet", matchMedia("(pointer:coarse)").matches);
  $("#hdr").hidden = false;
  const after = sessionStorage.getItem("rmcAfter");
  if (after) { sessionStorage.removeItem("rmcAfter"); if (!location.hash || location.hash === "#/") history.replaceState(null, "", after); }
  window.addEventListener("hashchange", () => route());
  route();
  flushSoon(800);
  if (typeof startAlerts === "function") startAlerts();
}

const LOGOS = `<div class="logos"><img src="assets/rmcpkw-logo.png" alt="RMC Port Kennedy Wharf"><img src="assets/rmc-png-logo.png" alt="RMC PNG Ltd"></div>`;
function fatal(html, withSignOut) {
  $("#main").innerHTML = `<div class="card signin">${LOGOS}<h1>${esc(BRAND.COMPANY)}</h1><p>${html}</p>
    ${withSignOut || !DEMO ? `<button class="btn" id="so">Sign out</button>` : ""}</div>`;
  const b = $("#so"); if (b) b.onclick = signOut;
}
function renderSignIn() {
  $("#main").innerHTML = `<div class="card signin">${LOGOS}<h1>${esc(BRAND.COMPANY)}</h1>
    <p class="muted">Wharf operations: berths, manifests, laydown, equipment, stevedoring and invoices</p>
    <p><button class="btn primary" id="si">Sign in with Microsoft</button></p></div>`;
  $("#si").onclick = () => { if (location.hash.length > 2) sessionStorage.setItem("rmcAfter", location.hash); signIn(); };   // back to the scanned label after sign-in
}

/* ---------------- data: SharePoint, or the copy saved on this device ---------------- */
async function loadData() {
  S.missing = []; S.loadErr = null;
  const soft = (p, name) => p.catch(e => { if (!isNetErr(e) && isMissingList(e)) { S.missing.push(name); return []; } throw e; });
  try {
    if (!online()) throw Object.assign(new Error("offline"), { kind: "offline" });
    if (!DEMO) await getSite();
    const got = await Promise.all(KINDS.map(k => soft(listItems(LISTS[k]), LISTS[k])));
    D = { at: new Date().toISOString(), offlineCopy: false };
    KINDS.forEach((k, i) => D[k] = got[i]);
    await kvSet("snap", Object.fromEntries([["at", D.at], ...KINDS.map(k => [k, D[k].filter(r => !String(r.id).startsWith("local-")).map(clean)])])).catch(() => {});
  } catch (e) {
    if (!isNetErr(e)) S.loadErr = e;
    const snap = await kvGet("snap").catch(() => null);
    if (snap && (isNetErr(e) || !isForbidden(e))) { D = { ...snap, offlineCopy: true }; KINDS.forEach(k => D[k] ||= []); }
  }
  await applyQueue();
}
const clean = r => Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith("_")));
/* Put changes still waiting in the queue on screen, marked "waiting to send". */
async function applyQueue() {
  for (const op of await qMine()) {
    const k = kindOfList(op.list); if (!k) continue;
    if (op.kind === "delete") { D[k] = D[k].filter(r => r.ClientRef !== op.ref); continue; }
    if (op.kind === "upsert") mergeLocal(k, op.ref, op.fields);
  }
}
function mergeLocal(k, ref, fields) {
  let row = D[k].find(r => r.ClientRef === ref);
  if (row) Object.assign(row, fields, { _pending: true });
  else { row = { id: "local-" + ref, ...fields, ClientRef: ref, Created: new Date().toISOString(), _pending: true }; D[k].push(row); }
  return row;
}
/* Save: on screen at once, to SharePoint through the queue */
const SAVE_HOOKS = [];   // (kind, row before, row after, label) - used by the in-app alerts
async function save(k, ref, fields, label) {
  ref ||= newRef();
  const before = { ...(D[k].find(r => r.ClientRef === ref) || {}) };
  const f = { ...fields, ClientRef: ref };
  if (!f.Title && !D[k].find(r => r.ClientRef === ref)?.Title) f.Title = f.StaffName || f.Description || f.Kind || "-";   // SharePoint's Title is required
  const row = mergeLocal(k, ref, f);
  await enqueue({ kind: "upsert", list: LISTS[k], ref, fields: f, label: label || `${k}: ${fields.Title || ""}` });
  for (const h of SAVE_HOOKS) { try { h(k, before, row, label || ""); } catch (e) { console.warn("save hook", e); } }
  return row;
}
async function remove(k, ref, label) {
  D[k] = D[k].filter(r => r.ClientRef !== ref);
  await enqueue({ kind: "delete", list: LISTS[k], ref, label: label || `delete ${k}` });
}
/* A file for the RMC_Documents library (signed delivery dockets, photos), sent through the queue so it
   works offline. Photos are shrunk to 1600 px first so they go over a slow connection. */
async function saveDoc(file, fields, folder, label) {
  const blob = /^image\//.test(file.type) ? await shrinkImage(file, 1600) : file, ref = newRef();
  let name = `${ref.slice(0, 8)}-${String(file.name || "photo.jpg").replace(/[^\w.-]+/g, "_")}`;
  if (blob !== file) name = name.replace(/\.\w+$/, "") + ".jpg";
  const path = `${String(folder || "General").replace(/[^\w .-]+/g, "_")}/${name}`;
  await enqueue({ kind: "doc", list: LISTS.docs, ref, label: label || "document " + name, file: { path, blob, type: blob.type || file.type },
    fields: { Title: fields.Title || name, ...fields, OriginalName: file.name || "", UploadedBy: me(), UploadedAt: nowStamp() } });
  return path;
}
function shrinkImage(file, max) {
  return new Promise(res => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); const k = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement("canvas"); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); cv.toBlob(b => res(b || file), "image/jpeg", 0.8); };
    img.onerror = () => { URL.revokeObjectURL(url); res(file); };
    img.src = url;
  });
}
async function logActivity(action, details, callRef) {
  await enqueue({ kind: "upsert", list: LISTS.activity, ref: newRef(), label: "activity",
    fields: { Title: action, Details: details || "", CallRef: callRef || "", ActivityBy: me(), ActivityAt: nowStamp() } });
}

/* DEMO: the starting berths, laydown areas and equipment, and one fictional client and vessel */
async function seedDemo() {
  if (D.berths.length || await kvGet("demo:seeded")) return;
  for (const [t, ty, m] of CHOICES.DEMO_BERTHS) await save("berths", null, { Title: t, BerthType: ty, MaxLOA: m, Active: "Yes" });
  for (const [t, ty, a] of CHOICES.DEMO_LAYDOWNS) await save("laydowns", null, { Title: t, AreaType: ty, AreaM2: a, Active: "Yes" });
  for (const [t, ty, o, c] of CHOICES.DEMO_EQUIPMENT) await save("equipment", null, { Title: t, EquipType: ty, Owner: o, RateCode: c, Active: "Yes" });
  const owner = await save("clients", null, { Title: "Sample Shipping Ltd (demo)", ClientType: "Shipowner", PaymentDays: 30, DiscountPct: 0 });
  await save("clients", null, { Title: "Sample Consignee (demo)", ClientType: "Consignee", PaymentDays: 30, DiscountPct: 5 });
  await save("vessels", null, { Title: "MV Sample Trader (demo)", VesselType: "Landing craft", LOA: 45.8, Beam: 12.5, GRT: 498, OwnerRef: owner.ClientRef });
  await kvSet("demo:seeded", true);
}

/* ---------------- roles ---------------- */
function resolveRole() {
  if (DEMO) { const r = new URLSearchParams(location.search).get("role"); S.role = ROLES.includes(r) ? r : "Admin"; S.roleSource = "demo"; return; }
  const mine = D.staff.find(s => String(s.Email || "").trim().toLowerCase() === me() && s.StaffStatus !== "Left");
  if (mine && ROLES.includes(mine.HubRole)) { S.role = mine.HubRole; S.roleSource = "staff"; return; }
  if (!D.staff.some(s => s.HubRole === "Admin" && s.StaffStatus !== "Left")) { S.role = "Admin"; S.roleSource = "setup"; return; }
  S.role = "None";
}

/* ---------------- header, routing ---------------- */
const NAV = [
  ["", "Today", () => true], ["calls", "Vessel calls", () => true], ["cargo", "Cargo & laydown", () => true],
  ["tablet", "Load master", canOps], ["scan", "Scan", canOps], ["report", "Ops report", () => true], ["invoices", "Quotes & invoices", canMoney], ["pricebook", "Pricebook", canMoney],
  ["clients", "Clients", () => true], ["vessels", "Vessels", () => true], ["setup", "Berths & equipment", isAdmin],
  ["staff", "Staff", isAdmin], ["settings", "Settings", () => true]];
const PAGES = {};      // filled by rmc-ops.js and rmc-money.js: route -> { page, allowed }
function renderNav() {
  $("#logo").innerHTML = `<img src="assets/lighthouse.png" alt=""><span><b>${esc(BRAND.COMPANY)}${DEMO ? "<small>DEMO</small>" : ""}</b><i>Wharf operations</i></span>`;
  const cur = { call: "calls", invoice: "invoices" }[S.route] ?? S.route;
  if (typeof isPhone === "function" && isPhone()) { $("#nav").innerHTML = phoneNav(); renderWho(); return; }
  $("#nav").innerHTML = NAV.filter(n => n[2]()).map(([k, label]) => `<a href="#/${k}" class="${k === cur ? "on" : ""}">${label}</a>`).join("");
  renderWho();
}
function renderWho() {
  const el = $("#who"); if (!el || $("#hdr").hidden) return;
  const on = online(), w = SYNC.waiting;
  const txt = SYNC.error ? `Sync problem${w ? " · " + w : ""}` : on ? (w ? `Sending ${w}…` : "Online") : `Offline${w ? " · " + w + " waiting" : ""}`;
  el.innerHTML = `<button class="sync ${SYNC.error ? "err" : on ? "" : "off"}" id="syncBtn" title="Changes waiting to go to SharePoint">${txt}</button>
    ${typeof bellHTML === "function" ? bellHTML() : ""}<span>${esc(account?.name || me())}</span><span class="pill">${esc(S.role)}</span><button id="soBtn">Sign out</button>`;
  $("#syncBtn").onclick = openSyncPanel; $("#soBtn").onclick = signOut;
}
window.addEventListener("online", () => renderWho());
window.addEventListener("offline", () => renderWho());
function route(quiet) {
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  const next = parts[0] || "", param = decodeURIComponent(parts[1] || ""), sub = decodeURIComponent(parts[2] || "");
  if (quiet && (document.querySelector("dialog[open]") || S.busy)) return;          // don't redraw under an open form
  if (quiet && S.route === "invoice" && S.dirty) return;
  S.route = next; S.param = param; S.sub = sub;
  const p = (typeof phoneRoute === "function" && phoneRoute(next)) || PAGES[next];
  if (!p || !p.allowed()) { if (next) { location.hash = "#/"; return; } }
  renderNav();
  p.page();
}
function banners() {
  let h = (typeof phoneBanner === "function" ? phoneBanner() : "") + (typeof alertBanners === "function" ? alertBanners() : "");
  if (DEMO) h += `<div class="banner info"><b>Demo mode</b> - nothing goes to Microsoft or SharePoint; everything stays in this browser. Add <code>?role=Office</code>, <code>?role=LoadMaster</code> or <code>?role=Viewer</code> to the address to try other roles.</div>`;
  if (S.roleSource === "setup") h += `<div class="banner">First-run set-up: nobody is an Admin yet, so you have the Admin view. Open <a href="#/staff"><b>Staff</b></a>, add yourself as <b>Admin</b>, then add everyone else.</div>`;
  if (canMoney() && !(typeof isPhone === "function" && isPhone()) && !D.rates.some(r => RMCBill.num(r.Rate) > 0)) h += `<div class="banner">The pricebook has no rates yet. An Admin loads them on the <a href="#/pricebook"><b>Pricebook</b></a> page with <b>Import rates (CSV)</b>.</div>`;
  if (SKIPPED.size) h += `<div class="banner err">SharePoint doesn't have these columns yet, so they were <b>not saved</b>: <b>${[...SKIPPED].map(esc).join(", ")}</b>. Run the set-up script (setup/Setup-RMC-Wharf.ps1), then re-enter them.</div>`;
  if (S.missing.length) h += `<div class="banner err">Not set up on the SharePoint site yet: <b>${S.missing.map(esc).join(", ")}</b>. Run the set-up script (setup/Setup-RMC-Wharf.ps1).</div>`;
  if (D.offlineCopy) h += `<div class="banner">Working offline - showing the copy saved on this device${D.at ? " at " + esc(localStamp(D.at)) : ""}. New work is kept on this device and sent when the connection is back.</div>`;
  return h;
}
function page(html) { $("#main").innerHTML = banners() + html; }

/* ---------------- dialogs ---------------- */
function ask(text, o = {}) {
  return new Promise(res => {
    const d = $("#ask"); $("#askT").textContent = o.title || "Please confirm"; $("#askB").textContent = text;
    $("#askYes").textContent = o.yes || "OK"; $("#askNo").textContent = o.no || "Cancel"; $("#askNo").hidden = o.no === false;
    $("#askYes").className = "btn primary" + (o.danger ? " danger" : "");
    $("#askYes").onclick = () => { d.close(); res(true); }; $("#askNo").onclick = () => { d.close(); res(false); };
    d.showModal();
  });
}
/* A form in the dialog. fields: [key, label, type, options]. Resolves with the values, or null.
   types: text, num, date, dt (date + time), sel, ref:<kind>, yn, note, code (pricebook code) */
function formDialog(title, fields, row = {}, o = {}) {
  return new Promise(res => {
    const d = $("#dlg"); $("#dlgT").textContent = title;
    $("#dlgB").innerHTML = (o.intro || "") + `<div class="${o.cols === 1 ? "" : "grid2"}">${fields.map(f => fieldHTML(f, row[f[0]])).join("")}</div>`;
    $("#dlgOk").textContent = o.ok || "Save"; $("#dlgDel").hidden = !o.onDelete;
    $("#dlgOk").hidden = !!o.readOnly;
    if (o.readOnly) $$("#dlgB input,#dlgB select,#dlgB textarea").forEach(el => el.disabled = true);
    const done = v => { d.close(); res(v); };
    $("#dlgX").onclick = () => done(null);
    $("#dlgDel").onclick = async () => { if (await ask("Delete this record? This can't be undone.", { yes: "Delete", danger: true })) { d.close(); await o.onDelete(); res(null); } };
    $("#dlgForm").onsubmit = e => {
      e.preventDefault();
      const v = readFields($("#dlgB"), fields);
      const bad = fields.find(f => f[4]?.required && !String(v[f[0]] ?? "").trim());
      if (bad) { toast(`${bad[1]} is needed`); return; }
      done(v);
    };
    if (o.onInput) $("#dlgB").oninput = () => o.onInput($("#dlgB"));
    d.showModal();
  });
}
const codeOptions = (filter) => {
  const rows = ratesList().filter(r => !filter || filter(r));
  return rows.map(r => [r.Title, `${r.Title} - ${r.Description}`]);
};
function optionsFor(f) {
  const [, , type, opts] = f;
  if (type.startsWith("ref:")) {
    const k = type.slice(4); let rows = D[k];
    if (typeof opts === "function") rows = rows.filter(opts);
    return [["", "—"], ...rows.filter(r => r.Active !== "No").slice().sort((a, b) => String(a.Title).localeCompare(String(b.Title))).map(r => [r.ClientRef, r.Title])];
  }
  if (type === "code") return [["", "—"], ...codeOptions(opts)];
  if (type === "yn") return [["No", "No"], ["Yes", "Yes"]];
  return (typeof opts === "function" ? opts() : opts || []).map(x => Array.isArray(x) ? x : [x, x]);
}
function fieldHTML(f, v) {
  const [k, label, type = "text", , o = {}] = f;
  const id = "f_" + k, wide = o.wide || type === "note" ? ' style="grid-column:1/-1"' : "";
  if (type === "note") return `<label${wide}>${esc(label)}<textarea name="${k}" id="${id}">${esc(v)}</textarea></label>`;
  if (type === "sel" || type === "yn" || type === "code" || type.startsWith("ref:")) {
    const opts = optionsFor(f); const cur = v ?? (type === "yn" ? (o.def || "No") : o.def || "");
    if (cur && !opts.some(x => x[0] === cur)) opts.push([cur, type.startsWith("ref:") ? "(removed)" : cur]);
    return `<label${wide}>${esc(label)}<select name="${k}" id="${id}">${opts.map(([val, t]) => `<option value="${esc(val)}" ${String(val) === String(cur) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  }
  if (type === "dt") return `<label${wide}>${esc(label)}<input type="datetime-local" name="${k}" id="${id}" value="${esc(String(v || "").replace(" ", "T").slice(0, 16))}"></label>`;
  if (type === "date") return `<label${wide}>${esc(label)}<input type="date" name="${k}" id="${id}" value="${esc(String(v || "").slice(0, 10))}"></label>`;
  if (type === "num") return `<label${wide}>${esc(label)}<input type="number" step="any" name="${k}" id="${id}" value="${v == null ? "" : esc(v)}"></label>`;
  return `<label${wide}>${esc(label)}<input type="text" name="${k}" id="${id}" value="${esc(v)}" ${o.readonly ? "readonly" : ""}></label>`;
}
function readFields(box, fields) {
  const out = {};
  for (const [k, , type = "text"] of fields) {
    const el = box.querySelector(`[name="${k}"]`); if (!el) continue;
    let v = el.value;
    if (type === "num") v = v === "" ? null : Number(v);
    if (type === "dt") v = v ? v.replace("T", " ").slice(0, 16) : "";
    out[k] = typeof v === "string" ? v.trim() : v;
  }
  return out;
}

/* ---------------- record types: the form fields and table columns ---------------- */
const SCHEMA = {
  clients: { label: "Client", list: "clients", fields: [
    ["Title", "Name", "text", null, { required: true }], ["ClientType", "Type", "sel", CHOICES.CLIENT_TYPES],
    ["Contact", "Attention / contact"], ["Email", "Email"], ["Phone", "Phone"], ["TIN", "TIN / GST number"],
    ["PaymentDays", "Payment terms (days, 0 = due on receipt)", "num"], ["DiscountPct", "Discount on all rates (%)", "num"],
    ["Address", "Postal address", "note"], ["Notes", "Notes", "note"]],
    cols: [["Title", "Name"], ["ClientType", "Type"], ["Contact", "Contact"], ["Phone", "Phone"], ["DiscountPct", "Discount %", "num"]] },
  vessels: { label: "Vessel", list: "vessels", fields: [
    ["Title", "Vessel name", "text", null, { required: true }], ["IMO", "IMO number"], ["VesselType", "Type", "sel", ["Landing craft", "Barge", "Tug", "General cargo", "Tanker", "Other"]],
    ["OwnerRef", "Owner (bill vessel charges to)", "ref:clients"], ["LOA", "Length overall (m)", "num", null, { required: true }], ["Beam", "Beam (m)", "num"],
    ["GRT", "GRT (t)", "num"], ["DWT", "SDWT (t)", "num"], ["BridgeToBow", "Bridge to bow (m)", "num"], ["PIClub", "P&I club"], ["HullUnderwriter", "Hull underwriter and location"],
    ["Notes", "Notes", "note"]],
    cols: [["Title", "Vessel"], ["VesselType", "Type"], ["LOA", "LOA m", "num"], ["OwnerRef", "Owner", "ref:clients"]] },
  berths: { label: "Berthing point", list: "berths", fields: [
    ["Title", "Name", "text", null, { required: true }], ["BerthType", "Type", "sel", ["Wharf", "Ramp"]], ["MaxLOA", "Longest vessel (LOA m)", "num"], ["Active", "In use", "yn", null, { def: "Yes" }], ["Notes", "Notes", "note"]],
    cols: [["Title", "Berth"], ["BerthType", "Type"], ["MaxLOA", "Max LOA m", "num"], ["Active", "In use"]] },
  laydowns: { label: "Laydown area", list: "laydowns", fields: [
    ["Title", "Name", "text", null, { required: true }], ["AreaType", "Type", "sel", ["Open", "Covered", "DG"]], ["AreaM2", "Area (m2)", "num"],
    ["CapacityTEU", "Holds (TEU) - for the % full on the Cargo page; blank = no %", "num"], ["CapacityRT", "Holds (revenue tonnes) - for the % full; blank = no %", "num"],
    ["Active", "In use", "yn", null, { def: "Yes" }], ["Notes", "Notes", "note"]],
    cols: [["Title", "Area"], ["AreaType", "Type"], ["AreaM2", "m2", "num"], ["CapacityTEU", "Holds TEU", "num"], ["CapacityRT", "Holds RT", "num"], ["Active", "In use"]] },
  equipment: { label: "Equipment", list: "equipment", fields: [
    ["Title", "Name", "text", null, { required: true }], ["AssetId", "Equipment ID (e.g. FK01)"], ["EquipType", "Type", "sel", CHOICES.EQUIP_TYPES], ["Owner", "Owned by", "sel", ["RMC", "Subcontract"]],
    ["Supplier", "Subcontractor (when subcontracted)"], ["RateCode", "Pricebook code", "code"], ["Active", "In use", "yn", null, { def: "Yes" }], ["Notes", "Notes", "note"]],
    cols: [["Title", "Equipment"], ["AssetId", "ID"], ["EquipType", "Type"], ["Owner", "Owner"], ["Supplier", "Subcontractor"], ["RateCode", "Code"], ["Active", "In use"]] },
  staff: { label: "Staff member", list: "staff", fields: [
    ["Title", "Name", "text", null, { required: true }], ["Email", "Microsoft sign-in (blank = timesheets only, no app access)"], ["HubRole", "Role in the app", "sel", [["", "No app access"], ...ROLES.map(r => [r, r])]],
    ["RateCode", "Usual trade (labour code)", "code", r => /^LAB-/.test(r.Title)], ["Position", "Position (designation on the timesheet)"], ["Crew", "Crew (as in the payroll workbook, e.g. Wharf Crew, Casual Wharf)"],
    ["StaffStatus", "Status", "sel", ["Active", "Left"]]],
    cols: [["Title", "Name"], ["Position", "Position"], ["Crew", "Crew"], ["Email", "Sign-in"], ["HubRole", "Role"], ["RateCode", "Trade"], ["StaffStatus", "Status"]] }
};
function cell(row, [k, , t]) {
  const v = row[k];
  if (t && t.startsWith("ref:")) return esc(nameOf(t.slice(4), v));
  if (t === "num") return v === "" || v == null ? "" : esc(v);
  if (t === "dt") return esc(fmtDT(v));
  if (t === "date") return esc(fmtDate(v));
  return esc(v);
}
/* A simple list screen for one record type: table + New + edit on click */
function tablePage(kind, o = {}) {
  const sc = SCHEMA[kind], canEdit = (o.canEdit || canMoney)();
  const rows = D[kind].filter(r => !S.q || JSON.stringify(r).toLowerCase().includes(S.q.toLowerCase()))
    .sort((a, b) => String(a.Title).localeCompare(String(b.Title)));
  return `<div class="card"><div class="bar"><h3>${esc(o.title || sc.label + "s")}</h3><span class="grow"></span>
      ${o.search ? `<input type="search" placeholder="Search" id="q_${kind}" value="${esc(S.q)}" style="max-width:240px">` : ""}
      ${canEdit ? `<button class="btn primary" data-new="${kind}">New ${esc(sc.label.toLowerCase())}</button>` : ""}</div>
    ${o.intro || ""}
    ${rows.length ? `<table><thead><tr>${sc.cols.map(c => `<th class="${c[2] === "num" ? "num" : ""}">${esc(c[1])}</th>`).join("")}</tr></thead><tbody>
      ${rows.map(r => `<tr class="go" data-edit="${kind}" data-ref="${esc(r.ClientRef)}">${sc.cols.map(c => `<td class="${c[2] === "num" ? "num" : ""}">${cell(r, c)}${c === sc.cols[0] && r._pending ? ' <span class="tag warn">waiting to send</span>' : ""}</td>`).join("")}</tr>`).join("")}
    </tbody></table>` : `<div class="empty">None yet.</div>`}</div>`;
}
function wireTables(o = {}) {
  $$("[data-new]").forEach(b => b.onclick = () => editRecord(b.dataset.new, null, o));
  $$("[data-edit]").forEach(tr => tr.onclick = () => editRecord(tr.dataset.edit, tr.dataset.ref, o));
  $$("input[type=search][id^=q_]").forEach(i => i.oninput = () => { S.q = i.value; const pos = i.selectionStart; route(); const n = $("#" + i.id); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
}
async function editRecord(kind, ref, o = {}) {
  const sc = SCHEMA[kind], row = byRef(kind, ref) || {};
  const canEdit = (o.canEdit || canMoney)();
  const v = await formDialog((ref ? "" : "New ") + sc.label.toLowerCase(), sc.fields, row, { readOnly: !canEdit,
    onDelete: ref && isAdmin() ? () => remove(kind, ref).then(() => route()) : null });
  if (!v) return;
  await save(kind, ref, v); toast("Saved"); route();
}

/* ---------------- simple screens ---------------- */
PAGES.clients = { allowed: () => true, page: () => { page(tablePage("clients", { search: true, title: "Clients - shipowners, charterers, agents and consignees",
  intro: `<p class="small muted">Vessel charges go to the vessel's owner; cargo with a consignee is charged to that consignee. A client's discount applies to every rate unless the Pricebook has a special rate for them.</p>` })); wireTables(); } };
PAGES.vessels = { allowed: () => true, page: () => { page(tablePage("vessels", { search: true, canEdit: canOps })); wireTables({ canEdit: canOps }); } };
PAGES.setup = { allowed: isAdmin, page: () => {
  page(tablePage("berths", { canEdit: isAdmin, title: "Berthing points" }) + tablePage("laydowns", { canEdit: isAdmin, title: "Laydown areas" }) +
    tablePage("equipment", { canEdit: isAdmin, title: "Equipment (RMC and subcontracted)",
      intro: `<p class="small muted">Each piece of equipment points at its pricebook code. RMC machinery is charged per ${RULES.EQUIP_BLOCK_MIN}-minute increment from the docket's start and stop times. Subcontracted equipment is charged at its pricebook rate, or at the subcontractor's cost on the docket plus the markup.</p>` }));
  wireTables({ canEdit: isAdmin });
  const eqBar = [...document.querySelectorAll(".card .bar h3")].find(h => /^Equipment/.test(h.textContent));
  if (eqBar) eqBar.insertAdjacentHTML("afterend", `<a class="btn" href="#/plates" style="margin-left:auto">Print QR plates</a>`);
} };
PAGES.staff = { allowed: isAdmin, page: () => { page(tablePage("staff", { canEdit: isAdmin, title: "Staff and roles",
  intro: `<p class="small muted">Everyone who signs in needs a row here with a role. Wharf crew who only appear on timesheets need a name and trade, no sign-in.</p>` })); wireTables({ canEdit: isAdmin }); } };

/* Settings: invoice details kept in SharePoint (not in the public code), and this device */
const SETTING_KEYS = [
  ["CONTACT_NAME", "Contact name on invoices"], ["CONTACT_EMAIL", "Contact email on invoices"],
  ["SIGNATORY", "Signed by (name)"], ["SIGNATORY_TITLE", "Signatory's title"],
  ["BANK_1", "Pay to - bank account 1 (name, account, branch, BSB, SWIFT)", "note"], ["BANK_2", "Pay to - bank account 2", "note"],
  ["TERMS_NOTE", "Extra note printed on invoices", "note"],
  ["LAST_INVOICE_NO", "Last invoice number issued before this app (e.g. RMCPKW0156) - numbering carries on from it"]];
PAGES.settings = { allowed: () => true, page: () => {
  page(`<div class="card"><h3>Invoice details</h3>
      <p class="small muted">Kept in SharePoint (RMC_Settings), not in the app's public code. Printed on every quotation and tax invoice.</p>
      ${SETTING_KEYS.map(([k, l]) => `<div class="grid2"><div><b>${esc(l)}</b></div><div style="white-space:pre-line">${esc(setting(k)) || '<span class="muted">not set</span>'}</div></div>`).join("")}
      ${isAdmin() ? `<p><button class="btn primary" id="editSettings">Change</button></p>` : ""}</div>
    <div class="card"><h3>This device</h3>
      <p>Changes waiting to send: <b>${SYNC.waiting}</b> <button class="btn sm" id="syncNow">Show / send</button></p>
      ${DEMO ? `<label class="chk"><input type="checkbox" id="fakeOff" ${FORCE_OFFLINE ? "checked" : ""}> Pretend to be offline (demo)</label>
        <p><button class="btn danger" id="clearDemo">Clear the demo data on this device</button></p>` : ""}
      <p class="small muted">Version 0.1 · ${esc(RMC_TENANT.SP_HOST + RMC_TENANT.SITE_PATH)}</p></div>
    ${isAdmin() ? `<div class="card"><h3>Sample data</h3>
      <p class="small muted">Loads a sample data file (JSON) of clients, vessels, vessel calls, manifests, dockets, timesheets and ops log entries, so there is something to look at.
        Berths, laydown areas and equipment with the same name as ones already here are used instead of being added again. Loading the same file twice adds nothing new.</p>
      <p>Sample records in the app now: <b>${sampleCount()}</b></p>
      <p><button class="btn primary" id="loadSample">Load sample data…</button> <button class="btn danger" id="dropSample" ${sampleCount() ? "" : "disabled"}>Remove sample data</button></p></div>` : ""}`);
  const ls = $("#loadSample"); if (ls) ls.onclick = loadSampleData;
  const ds = $("#dropSample"); if (ds) ds.onclick = removeSampleData;
  $("#syncNow").onclick = openSyncPanel;
  const es = $("#editSettings"); if (es) es.onclick = async () => {
    const row = Object.fromEntries(SETTING_KEYS.map(([k]) => [k, setting(k)]));
    const v = await formDialog("Invoice details", SETTING_KEYS.map(([k, l, t]) => [k, l, t || "text"]), row, { cols: 1 }); if (!v) return;
    for (const [k] of SETTING_KEYS) { if ((v[k] || "") === row[k]) continue; const ex = D.settings.find(s => s.Title === k); await save("settings", ex?.ClientRef, { Title: k, Value: v[k] || "" }); }
    toast("Saved"); route();
  };
  const fo = $("#fakeOff"); if (fo) fo.onchange = () => { FORCE_OFFLINE = fo.checked; renderWho(); if (!FORCE_OFFLINE) flushSoon(0); };
  const cd = $("#clearDemo"); if (cd) cd.onclick = async () => { if (await ask("Remove all demo records from this browser?", { danger: true, yes: "Clear" })) { indexedDB.deleteDatabase(storeKey("rmc-wharf")); setTimeout(() => location.reload(), 300); } };
} };

/* Sample data: every sample record's ClientRef starts with "sample-", so it can be taken out again */
const SAMPLE_KINDS = ["clients", "vessels", "berths", "laydowns", "equipment", "calls", "cargo", "dockets", "timesheets", "provisions", "opsLog", "events"];
const isSample = r => String(r?.ClientRef || "").startsWith("sample-");
const sampleCount = () => SAMPLE_KINDS.reduce((n, k) => n + D[k].filter(isSample).length, 0);
async function loadSampleData() {
  const f = await pickFile(".json,application/json"); if (!f) return;
  let j; try { j = JSON.parse(await f.text()); } catch { j = null; }
  if (!j || j.kind !== "rmc-wharf-sample" || typeof j.lists !== "object") return ask("That file isn't an RMC Wharf sample data file.", { no: false });
  const total = SAMPLE_KINDS.reduce((n, k) => n + (Array.isArray(j.lists[k]) ? j.lists[k].filter(isSample).length : 0), 0);
  const days = RMCImport.daysBetween(j.made || "2026-12-09", today());   // sample dates move so the data looks current
  if (!(await ask(`Load ${total} sample records${DEMO ? "" : " into SharePoint"}? Their dates are moved${days ? ` ${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ${days > 0 ? "forward" : "back"}` : ""} so the data looks current as of today. You can remove them again here.`, { yes: "Load" }))) return;
  const map = {}, fix = v => typeof v === "string" && map[v] ? map[v] : v;
  let added = 0, kept = 0; S.busy = true;
  try {
    for (const k of SAMPLE_KINDS) for (const r of (Array.isArray(j.lists[k]) ? j.lists[k] : [])) {
      if (!isSample(r)) continue;
      if (byRef(k, r.ClientRef)) { kept++; continue; }
      if (["berths", "laydowns", "equipment"].includes(k)) {        // use the site's own berth / area / machine of the same name
        const same = D[k].find(x => !isSample(x) && String(x.Title || "").trim().toLowerCase() === String(r.Title || "").trim().toLowerCase());
        if (same) { map[r.ClientRef] = same.ClientRef; kept++; continue; }
      }
      const fields = {};
      for (const [key, v] of Object.entries(r)) if (key !== "ClientRef" && !key.startsWith("_")) fields[key] = /Ref$/.test(key) ? fix(v) : RMCImport.shiftDates(v, days);
      await save(k, r.ClientRef, fields, `sample ${k}: ${fields.Title || ""}`); added++;
    }
    await logActivity("Sample data loaded", `${added} records added`);
  } finally { S.busy = false; }
  toast(`${added} sample records added${kept ? `, ${kept} already here` : ""}`); flushSoon(0); route();
}
async function removeSampleData() {
  const n = sampleCount(); if (!n) return;
  if (!(await ask(`Remove all ${n} sample records${DEMO ? "" : " from SharePoint"}? Records you added yourself stay.`, { danger: true, yes: "Remove" }))) return;
  S.busy = true;
  try { for (const k of [...SAMPLE_KINDS].reverse()) for (const r of D[k].filter(isSample)) await remove(k, r.ClientRef, `remove sample ${k}`); await logActivity("Sample data removed", `${n} records`); }
  finally { S.busy = false; }
  toast(`${n} sample records removed`); flushSoon(0); route();
}

/* Changes waiting to send */
async function openSyncPanel() {
  const ops = await qMine();
  const v = await formDialog("Changes waiting to go to SharePoint", [], {}, { ok: online() ? "Send now" : "Close", cols: 1,
    intro: ops.length ? `<ul class="plain">${ops.map(o => `<li><span class="grow">${esc(o.label || o.list)}<br><span class="small muted">${esc(localStamp(o.created))}</span>${o.error ? `<br><span class="small" style="color:var(--bad)">${esc(o.error)}</span>` : ""}</span>
      <button type="button" class="btn sm danger" data-drop="${o.qid}">Discard</button></li>`).join("")}</ul>` : `<p class="muted">Nothing waiting - everything is in SharePoint.</p>` });
  if (v && online()) flushQueue();
}
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-drop]"); if (!b) return;
  if (!(await ask("Discard this change? It will never reach SharePoint."))) return;
  await qDel(Number(b.dataset.drop)); await qCount(); $("#dlg").close(); await loadData(); route();
});
