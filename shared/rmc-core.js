/* =====================================================================
   RMC Wharf - shared helpers (no build step, plain script)
   Load order: shared/rmc-config.js -> rmc-pricebook.js -> rmc-billing.js
               -> rmc-import.js -> rmc-core.js -> app (index.html)

   Copied from ZD Licensing (same patterns as the CG HUBS and MJE Hubs):
     - Microsoft sign-in with MSAL (PKCE, redirect only - no popups)
     - SharePoint through Microsoft Graph, unknown columns skipped on save
     - Local-date helpers (never toISOString for dates - UTC+10)
     - An offline queue (IndexedDB) for everything that is saved. Each row
       carries a ClientRef made on this device; before sending, SharePoint
       is checked for that ClientRef, so a retry can never make a duplicate.
   No client, invoice or rate data in this file - the repo is public.
   ===================================================================== */

/* ---------------- settings derived from rmc-config.js ---------------- */
const BRAND = (() => {
  const b = Object.assign({ COMPANY: "RMC", SHORT: "RMC", LIST_PREFIX: "RMC_", OFFICE_GROUP: "RMC Wharf Office" }, typeof RMC_BRAND === "object" ? RMC_BRAND : {});
  if (b.STORE_TAG == null) b.STORE_TAG = (RMC_TENANT.SP_HOST + RMC_TENANT.SITE_PATH).toLowerCase();
  return b;
})();
const RULES = RMCBill.RULES;
const CHOICES = RMC_CHOICES;
const DEMO = String(RMC_TENANT.CLIENT_ID).startsWith("<<");
const L = n => BRAND.LIST_PREFIX + n;
/* Every SharePoint list and library the app uses (setup/Setup-RMC-Wharf.ps1 makes them) */
const LISTS = {
  staff: L("Staff"), clients: L("Clients"), vessels: L("Vessels"), berths: L("Berths"), laydowns: L("Laydowns"), equipment: L("Equipment"),
  calls: L("Calls"), cargo: L("Cargo"), dockets: L("Dockets"), timesheets: L("Timesheets"), provisions: L("Provisions"),
  rates: L("Rates"), clientRates: L("ClientRates"), invoices: L("Invoices"), settings: L("Settings"), opsLog: L("OpsLog"), events: L("CallEvents"), alerts: L("Alerts"), moves: L("CargoMoves"), activity: L("Activity"),
  docs: L("Documents")
};
const SCOPES = ["Sites.ReadWrite.All", "User.Read"];
const storeKey = k => BRAND.STORE_TAG ? `${k}|${BRAND.STORE_TAG}` : k;

/* ---------------- small helpers ---------------- */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;   // local date
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const today = () => ymd(new Date());
const addYears = (s, n) => { const [y, m, d] = s.split("-").map(Number); const t = new Date(y + n, m - 1, d); t.setDate(t.getDate() - 1); return ymd(t); };
const addDays = (s, n) => { const [y, m, d] = s.split("-").map(Number); return ymd(new Date(y, m - 1, d + n)); };
const fmtDate = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
const localStamp = iso => { const d = new Date(iso); return isNaN(d) ? "" : `${fmtDate(ymd(d))} ${hhmm(d)}`; };
const newRef = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/-/g, "").slice(0, 20);
const isNetErr = e => e instanceof TypeError || e?.kind === "offline" || /failed to fetch|networkerror|load failed|network request failed|offline/i.test(e?.message || "");
const isForbidden = e => e?.status === 403 || /access denied|forbidden|not authori[sz]ed/i.test(e?.message || "");
const isMissingList = e => e?.status === 404 || /not (be )?found|does not exist/i.test(e?.message || "");
let FORCE_OFFLINE = false;                      // DEMO only: "Pretend offline" switch for testing
const online = () => navigator.onLine && !FORCE_OFFLINE;
function toast(msg) { const t = $("#toast"); if (!t) return; t.textContent = msg; t.classList.add("on"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 2800); }
const blobToB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
const loadImage = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Image couldn't be loaded")); i.src = src; });
async function blobImage(blob) { const u = URL.createObjectURL(blob); try { return await loadImage(u); } finally { setTimeout(() => URL.revokeObjectURL(u), 10000); } }

/* ---------------- browser database: queue + offline copies ----------------
   "queue" - changes waiting to go to SharePoint (attached files included)
   "kv"    - offline copies: the snapshot of every list, and (DEMO only)
             the pretend SharePoint lists                 */
let DBP = null;
function db() {
  return DBP ||= new Promise((res, rej) => {
    const r = indexedDB.open(storeKey("rmc-wharf"), 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("queue", { keyPath: "qid", autoIncrement: true });
      r.result.createObjectStore("kv");
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idb(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const st = d.transaction(store, mode).objectStore(store), r = fn(st); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
const kvGet = k => idb("kv", "readonly", s => s.get(k));
const kvSet = (k, v) => idb("kv", "readwrite", s => s.put(v, k));
const kvDel = k => idb("kv", "readwrite", s => s.delete(k));

/* ---------------- Microsoft sign-in (MSAL 3, redirect only) ---------------- */
let msalApp = null, account = null;
const me = () => String(account?.username || (DEMO ? "demo@rmc.local" : "")).toLowerCase();
async function initAuth() {
  if (DEMO) { account = { username: "demo@rmc.local", name: "Demo User" }; return; }
  msalApp = new msal.PublicClientApplication({
    auth: { clientId: RMC_TENANT.CLIENT_ID, authority: `https://login.microsoftonline.com/${RMC_TENANT.TENANT_ID}`,
            redirectUri: location.origin + location.pathname },
    cache: { cacheLocation: "localStorage" }
  });
  await msalApp.initialize();
  const r = await msalApp.handleRedirectPromise().catch(e => { console.warn(e); return null; });
  account = r?.account || msalApp.getAllAccounts()[0] || null;
  if (account) msalApp.setActiveAccount(account);
}
const signIn = () => msalApp.loginRedirect({ scopes: SCOPES });
const signOut = () => { sessionStorage.clear(); return DEMO ? location.reload() : msalApp.logoutRedirect({ account }); };
/* A token without ever leaving the page; offline or expired sign-in just throws. */
async function quietToken() {
  try { return (await msalApp.acquireTokenSilent({ scopes: SCOPES, account })).accessToken; }
  catch (e) { const err = new Error(isNetErr(e) || /network|timed_out|no_network/i.test(e.errorCode || e.message) ? "offline" : "signin"); err.kind = err.message; throw err; }
}
async function token() {
  try { return await quietToken(); }
  catch (e) { if (e.kind === "signin") { await msalApp.acquireTokenRedirect({ scopes: SCOPES, account }); } throw e; }
}
/* ---------------- Microsoft Graph / SharePoint ---------------- */
let siteId = null;
async function graph(path, opts = {}, tries = 0) {
  if (!online()) { const e = new Error("offline"); e.kind = "offline"; throw e; }
  const r = await fetch(path.startsWith("http") ? path : "https://graph.microsoft.com/v1.0" + path, {
    ...opts, headers: { Authorization: "Bearer " + await token(), "Content-Type": "application/json", ...(opts.headers || {}) }
  });
  if ((r.status === 429 || r.status === 503) && tries < 3) {           // SharePoint busy: wait and retry
    await new Promise(s => setTimeout(s, (Number(r.headers.get("Retry-After")) || 2 ** tries) * 1000));
    return graph(path, opts, tries + 1);
  }
  if (!r.ok) { let m = r.status + " " + r.statusText; try { m = (await r.json()).error.message; } catch {} const e = new Error(m); e.status = r.status; throw e; }
  return r.status === 204 ? null : r.json();
}
async function getSite() { siteId = (await graph(`/sites/${RMC_TENANT.SP_HOST}:${RMC_TENANT.SITE_PATH}`)).id; }
/* Column names: SharePoint gives some columns an internal name that differs from the name the
   set-up script asked for - a name that looks like a spreadsheet cell (M3) is one. The app keeps
   using its own names and translates them, list by list, from the list's columns. */
const COLS = {};
async function colsOf(list) {
  if (DEMO) return null;
  if (COLS[list] === undefined) {
    try {
      const j = await graph(`/sites/${siteId}/lists/${list}/columns?$select=name,displayName,readOnly&$top=500`);
      COLS[list] = RMCImport.columnMap(j.value);
    } catch (e) { if (isNetErr(e)) throw e; COLS[list] = null; }
  }
  return COLS[list];
}
const rename = (o, m) => { if (!m || !Object.keys(m).length) return o; const r = {}; for (const [k, v] of Object.entries(o)) r[m[k] || k] = v; return r; };
async function listItems(list) {
  if (DEMO) return (await kvGet("demo:" + list)) || [];
  const cm = await colsOf(list);
  let url = `/sites/${siteId}/lists/${list}/items?expand=fields&$top=999`, out = [];
  while (url) { const j = await graph(url); out.push(...j.value.map(i => ({ id: i.id, ...rename(i.fields, cm?.fromSP) }))); url = j["@odata.nextLink"]; }
  return out;
}
async function findByRef(list, ref) {
  if (DEMO) return ((await kvGet("demo:" + list)) || []).find(x => x.ClientRef === ref) || null;
  const j = await graph(`/sites/${siteId}/lists/${list}/items?$filter=fields/ClientRef eq '${ref}'&expand=fields&$top=1`,
    { headers: { Prefer: "HonorNonIndexedQueriesWarningMayFailRandomly" } });
  const it = j.value?.[0]; return it ? { id: it.id, ...rename(it.fields, (await colsOf(list))?.fromSP) } : null;
}
/* Create or update with field fallback: strip columns SharePoint doesn't know and retry.
   Any column that had a value is remembered in SKIPPED, and the app shows a red warning. */
const SKIPPED = new Set();
async function saveItem(list, id, fields) {
  if (DEMO) {
    const rows = (await kvGet("demo:" + list)) || [];
    let row = id ? rows.find(r => r.id === id) : null;
    if (row) Object.assign(row, fields); else { row = { id: "d" + Date.now() + Math.random().toString(36).slice(2, 6), ...fields, Created: new Date().toISOString() }; rows.push(row); }
    await kvSet("demo:" + list, rows); return { ...row };
  }
  const base = `/sites/${siteId}/lists/${list}/items`;
  let cm = await colsOf(list), fresh = false;
  const twinTried = new Set();
  let f = rename(fields, cm?.toSP);
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      const res = id ? await graph(`${base}/${id}/fields`, { method: "PATCH", body: JSON.stringify(f) })
                     : await graph(base, { method: "POST", body: JSON.stringify({ fields: f }) });
      return id ? { id, ...rename(res, cm?.fromSP) } : { id: res.id, ...rename(res.fields, cm?.fromSP) };
    } catch (e) {
      const m = /Field '([^']+)' is not recognized/i.exec(e.message);
      if (m && m[1] in f) {
        // An encoded name (_x004d_3) may need its other spelling (OData__x004d_3): try that once.
        const twin = RMCImport.odataTwin(m[1]);
        if (twin && !(twin in f) && !twinTried.has(m[1])) {
          twinTried.add(m[1]); twinTried.add(twin); f[twin] = f[m[1]]; delete f[m[1]];
          if (cm) for (const k in cm.toSP) if (cm.toSP[k] === m[1]) cm.toSP[k] = twin;
          continue;
        }
        // The column list may be out of date (set-up script run since the app read it): read it again once.
        if (!fresh) {
          fresh = true; delete COLS[list]; cm = await colsOf(list);
          if (cm?.toSP[m[1]]) { f = rename(f, { [m[1]]: cm.toSP[m[1]] }); continue; }
        }
        console.warn("Column not on list, skipped:", list, m[1]);
        const nm = cm?.fromSP[m[1]] || m[1];
        if (f[m[1]] !== "" && f[m[1]] != null) { SKIPPED.add(`${list}.${nm}`); SYNC.onChange(); toast(`Not saved: ${nm} - SharePoint has no such column (run the set-up script)`); }
        delete f[m[1]]; continue;
      }
      throw e;
    }
  }
}
async function deleteItem(list, id) {
  if (DEMO) { await kvSet("demo:" + list, ((await kvGet("demo:" + list)) || []).filter(r => r.id !== id)); return; }
  await graph(`/sites/${siteId}/lists/${list}/items/${id}`, { method: "DELETE" });
}

/* ---------------- document library (berth applications, manifests, photos) ---------------- */
const DRIVES = {};
async function driveOf(list) {
  if (DEMO) return "demo";
  if (DRIVES[list] === undefined) { try { DRIVES[list] = (await graph(`/sites/${siteId}/lists/${list}/drive`)).id; } catch (e) { if (isNetErr(e)) throw e; DRIVES[list] = null; } }
  return DRIVES[list];
}
async function uploadFile(list, path, blob, type = "image/jpeg") {
  if (DEMO) { const key = `demofile:${list}/${path}`; await kvSet(key, blob); return { id: key, webUrl: "#demo", name: path.split("/").pop() }; }
  const drive = await driveOf(list);
  if (!drive) throw Object.assign(new Error(`The ${list} library isn't set up`), { status: 404 });
  const r = await fetch(`https://graph.microsoft.com/v1.0/drives/${drive}/root:/${path.split("/").map(encodeURIComponent).join("/")}:/content`,
    { method: "PUT", headers: { Authorization: "Bearer " + await token(), "Content-Type": type }, body: blob });
  if (!r.ok) { const e = new Error(r.status === 403 ? "you don't have permission to add files" : `upload failed (${r.status})`); e.status = r.status; throw e; }
  return r.json();
}
async function downloadFile(list, itemId) {
  if (DEMO) return kvGet(itemId);
  const drive = await driveOf(list);
  const r = await fetch(`https://graph.microsoft.com/v1.0/drives/${drive}/items/${itemId}/content`, { headers: { Authorization: "Bearer " + await token() } });
  if (!r.ok) throw Object.assign(new Error(`download failed (${r.status})`), { status: r.status });
  return r.blob();
}
/* Library files with their columns */
async function libraryFiles(list) {
  if (DEMO) return (await kvGet("demo:" + list)) || [];
  const drive = await driveOf(list); if (!drive) throw Object.assign(new Error("missing"), { status: 404 });
  let url = `/sites/${siteId}/lists/${list}/items?expand=fields,driveItem&$top=999`, out = [];
  while (url) {
    const j = await graph(url);
    out.push(...j.value.filter(i => i.driveItem?.file).map(i => ({ id: i.id, fileId: i.driveItem.id, name: i.driveItem.name, webUrl: i.driveItem.webUrl, size: i.driveItem.size, ...i.fields })));
    url = j["@odata.nextLink"];
  }
  return out;
}
async function setFileFields(list, listItemId, fields) {
  if (DEMO) return saveItem(list, listItemId, fields);
  return graph(`/sites/${siteId}/lists/${list}/items/${listItemId}/fields`, { method: "PATCH", body: JSON.stringify(fields) });
}
async function addLibraryFile(list, name, blob, fields) {
  if (DEMO) {
    const up = await uploadFile(list, name, blob, blob.type);
    return saveItem(list, null, { ...fields, name, fileId: up.id, FileLeafRef: name });
  }
  const up = await uploadFile(list, name, blob, blob.type || "image/png");
  const li = await graph(`/drives/${await driveOf(list)}/items/${up.id}/listItem`);
  await setFileFields(list, li.id, fields);
  return { id: li.id, fileId: up.id, name: up.name, ...fields };
}

/* =====================================================================
   OFFLINE QUEUE
   op = { user, kind:"upsert"|"doc"|"delete", list, ref, fields, file, label, created, tries, error }
     upsert - find the row by ClientRef: update it if it's there, else create it.
     delete - find the row by ClientRef and delete it (gone already = done).
     doc    - a document for the documents library: uploaded with its details
              the first time; after that only its details are changed.
   Ops are sent in the order they were made.
   ===================================================================== */
const SYNC = { waiting: 0, error: "", busy: false, onChange: () => {} };
const qAll = () => idb("queue", "readonly", s => s.getAll());
const qMine = async () => (await qAll()).filter(o => o.user === me());
const qPut = op => idb("queue", "readwrite", s => s.put(op));
const qDel = qid => idb("queue", "readwrite", s => s.delete(qid));
async function qCount() { const ops = await qMine(); SYNC.waiting = ops.length; SYNC.error = ops.find(o => o.error)?.error || ""; SYNC.onChange(); return ops; }
async function enqueue(op) {
  await idb("queue", "readwrite", s => s.add({ user: me(), created: new Date().toISOString(), tries: 0, error: "", file: null, ...op }));
  await qCount(); flushSoon(300);
}
let FLUSH_T = null;
const flushSoon = (ms = 1500) => { clearTimeout(FLUSH_T); FLUSH_T = setTimeout(flushQueue, ms); };
const SENT_HOOKS = [];                          // app listens: (op, savedRow) after each op is sent
const KNOWN_IDS = new Map();                    // list|ClientRef -> SharePoint id of rows sent from this device

function forgetId(list, ref) { KNOWN_IDS.delete(list + "|" + ref); kvDel("id:" + list + "|" + ref).catch(() => {}); }
async function sendOp(op) {
  if (op.kind === "doc") return sendDoc(op);
  if (op.kind === "delete") {
    const known = KNOWN_IDS.get(op.list + "|" + op.ref) || (await kvGet("id:" + op.list + "|" + op.ref).catch(() => null));
    const found = known ? { id: known } : await findByRef(op.list, op.ref);
    if (found) { try { await deleteItem(op.list, found.id); } catch (e) { if (e.status !== 404) throw e; } }
    forgetId(op.list, op.ref);                    // a row added again later with the same ClientRef is a new row
    return null;
  }
  const f = { ...op.fields, ClientRef: op.fields.ClientRef || op.ref };   // a converted row may take a new ClientRef
  // A row this device created moments ago may not show up in SharePoint's search yet, so
  // remember its id: otherwise a quick second change would create a second copy.
  const known = KNOWN_IDS.get(op.list + "|" + op.ref) || (await kvGet("id:" + op.list + "|" + op.ref).catch(() => null));
  let found = known ? { id: known } : await findByRef(op.list, op.ref), saved;
  try { saved = await saveItem(op.list, found?.id || null, f); }
  catch (e) {
    // The remembered row is gone (deleted here or by someone else): look again, else add it as new.
    if (e.status !== 404 || !found) throw e;
    forgetId(op.list, op.ref);
    found = known ? await findByRef(op.list, op.ref) : null;
    saved = await saveItem(op.list, found?.id || null, f);
  }
  for (const r of new Set([op.ref, f.ClientRef])) { KNOWN_IDS.set(op.list + "|" + r, saved.id); kvSet("id:" + op.list + "|" + r, saved.id).catch(() => {}); }
  return saved;
}
async function sendDoc(op) {
  const key = op.list + "|" + op.ref, fields = { ...op.fields, ClientRef: op.ref };
  const known = KNOWN_IDS.get(key) || (await kvGet("id:" + key).catch(() => null));
  const found = known ? { id: known } : await findByRef(op.list, op.ref);
  let saved;
  if (found) saved = await saveItem(op.list, found.id, fields);
  else {
    if (!op.file?.blob) throw new Error("The file for this document is missing - discard this change and attach the file again");
    const up = await uploadFile(op.list, op.file.path, op.file.blob, op.file.type || "application/octet-stream");
    if (DEMO) saved = await saveItem(op.list, null, { ...fields, name: up.name, fileId: up.id, webUrl: "", size: op.file.blob.size });
    else {
      const li = await graph(`/drives/${await driveOf(op.list)}/items/${up.id}/listItem`);
      saved = { ...(await saveItem(op.list, li.id, fields)), id: li.id, fileId: up.id, name: up.name, webUrl: up.webUrl, size: up.size };
    }
  }
  KNOWN_IDS.set(key, saved.id); kvSet("id:" + key, saved.id).catch(() => {});
  return saved;
}
async function flushQueue() {
  if (SYNC.busy) return; SYNC.busy = true;
  let sent = 0;
  try {
    const ops = await qMine(); if (!ops.length || !online()) return;
    if (!DEMO) {
      try { await quietToken(); if (!siteId) await getSite(); }
      catch (e) { if (e.kind === "signin") { SYNC.error = "Sign in again to send your changes"; SYNC.onChange(); } return; }
    }
    for (const op of ops) {
      if (!online()) break;
      try {
        const saved = await sendOp(op);
        await qDel(op.qid); sent++;
        SENT_HOOKS.forEach(h => { try { h(op, saved); } catch (e) { console.warn(e); } });
      } catch (e) {
        if (isNetErr(e)) break;                                        // connection dropped: try again later
        op.tries = (op.tries || 0) + 1;
        op.error = isForbidden(e) ? "SharePoint refused this change (no permission)" : (e.message || "Failed");
        await qPut(op);
        if (op.kind === "upsert" || op.kind === "doc") break;                               // keep order: later changes may depend on it
      }
    }
  } finally {
    SYNC.busy = false; await qCount();
    if (sent && !DEMO) toast(`${sent} change${sent === 1 ? "" : "s"} sent to SharePoint`);
  }
}
window.addEventListener("online", () => flushSoon(500));
setInterval(() => { if (SYNC.waiting) flushSoon(0); }, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && SYNC.waiting) flushSoon(0); });

