/* =====================================================================
   RMC Wharf - money screens.
     Charges (a tab of each vessel call) - what the call has earned so far,
       split by who pays: the shipowner, and each consignee separately
     Quotes & invoices - drafts made from a call's charges or typed from
       the pricebook; numbered RMCPKW#### when issued; printed in the
       layout of RMC's own tax invoices
     Pricebook - the rates (RMC_Rates) and each client's special rates
       and discounts (RMC_ClientRates). Rates are never in this public code.
   ===================================================================== */
function ratesList() {
  if (D.rates.length) return D.rates.filter(r => r.Active !== "No").sort((a, b) => (RMCBill.num(a.SortOrder) - RMCBill.num(b.SortOrder)) || String(a.Title).localeCompare(String(b.Title)));
  return RMC_PRICEBOOK.map(p => ({ Title: p.code, Category: p.cat, Description: p.desc, Unit: p.unit, Basis: p.basis, Rate: null, Owner: p.owner, Notes: p.note, SortOrder: p.sort, _starter: true }));
}
const rateRow = code => ratesList().find(r => r.Title === code);
const rateCtx = () => ({ rates: Object.fromEntries(ratesList().map(r => [r.Title, r])), clients: Object.fromEntries(D.clients.map(c => [c.ClientRef, c])), clientRates: D.clientRates });
const mapOf = k => Object.fromEntries(D[k].map(r => [r.ClientRef, r]));

/* ---------------- charges for one call ---------------- */
function chargesFor(c) {
  return RMCBill.callCharges({ ...rateCtx(), call: c, vessel: vesselOf(c), berth: byRef("berths", c.BerthRef),
    cargo: D.cargo.filter(x => x.CallRef === c.ClientRef), dockets: D.dockets.filter(x => x.CallRef === c.ClientRef),
    timesheets: D.timesheets.filter(x => x.CallRef === c.ClientRef), provisions: D.provisions.filter(x => x.CallRef === c.ClientRef), events: D.events.filter(x => x.CallRef === c.ClientRef), moves: D.moves.filter(x => x.CallRef === c.ClientRef),
    equipment: mapOf("equipment"), laydowns: mapOf("laydowns"), today: today(), now: nowStamp() });
}
function linesTable(lines) {
  return `<table><thead><tr><th class="num">Quantity</th><th>Description</th><th>Unit</th><th class="num">Unit rate</th><th class="num">Total</th><th>Comments</th></tr></thead><tbody>
    ${lines.map(l => `<tr class="${l.poa ? "poa" : ""}"><td class="num">${esc(+(+l.qty).toFixed(3))}</td><td>${esc(l.desc)}${l.disc ? ` <span class="small muted">(${esc(l.disc)}% off ${money(l.base)})</span>` : ""}</td>
      <td>${esc(l.unit)}</td><td class="num">${l.poa ? '<span class="tag warn">POA</span>' : money(l.rate)}</td><td class="num">${money(l.amount)}</td><td class="small">${esc(l.comment)}</td></tr>`).join("")}
  </tbody></table>`;
}
function chargesTab(c, head) {
  const r = chargesFor(c);
  const invs = D.invoices.filter(i => i.CallRef === c.ClientRef);
  page(`${head}${r.warnings.map(w => `<div class="banner">${esc(w)}</div>`).join("")}
    <div class="card"><h3>Charges not yet invoiced</h3>
      <p class="small muted">Worked out from the berth times, manifest, laydown dates, dockets, timesheets and provisions, at each client's rates. Creating an invoice takes these lines into a draft you can still change, and marks them as invoiced so they aren't charged twice. Storage keeps counting for cargo still on the wharf.</p>
      ${Object.keys(r.byBillTo).length ? Object.entries(r.byBillTo).map(([ref, g]) => `<div class="billto"><div class="bar"><h4>${esc(nameOf("clients", ref) || "No client chosen")} ${ref === c.OwnerRef ? tag("shipowner", "info") : tag("consignee", "")}</h4><span class="grow"></span>
          <b>${money(g.subtotal)}</b> <span class="small muted">+ GST ${money(g.gst)} = ${money(g.total)}</span>
          ${ref ? `<button class="btn primary" data-inv="${esc(ref)}">Create draft invoice</button>` : ""}</div>${linesTable(g.lines)}</div>`).join("")
        : `<div class="empty">Nothing to charge yet.</div>`}</div>
    <div class="card"><h3>Quotes and invoices for this call</h3>${invTable(invs)}</div>`);
  $$("[data-inv]").forEach(b => b.onclick = () => createInvoice(c, b.dataset.inv, r.byBillTo[b.dataset.inv].lines));
  wireHref();
}
/* A draft invoice from a call's charges. The source rows are marked at once (undone if the draft is deleted). */
async function createInvoice(c, billTo, lines) {
  const cl = byRef("clients", billTo), sources = [];
  const mark = async (kind, ref, field, value) => { const row = byRef(kind, ref); if (!row) return; sources.push({ kind, ref, field, prev: row[field] || "" }); await save(kind, ref, { [field]: value }); };
  const invRef = newRef();
  for (const l of lines) {
    if (l.source === "cargo") for (const ref of l.refs || []) await mark("cargo", ref, "HandlingInvoiceRef", invRef);
    if (l.source === "storage") for (const ref of l.refs || []) await mark("cargo", ref, "StorageBilledTo", l.storageTo);
    if (l.source === "docket") for (const ref of l.refs || []) await mark("dockets", ref, "InvoiceRef", invRef);
    if (l.source === "timesheet") for (const ref of l.refs || []) await mark("timesheets", ref, "InvoiceRef", invRef);
    if (l.source === "provision") for (const ref of l.refs || []) await mark("provisions", ref, "InvoiceRef", invRef);
    if (l.source === "delay") for (const ref of l.refs || []) await mark("events", ref, "InvoiceRef", invRef);
    if (l.source === "move") for (const ref of l.refs || []) await mark("moves", ref, "InvoiceRef", invRef);
  }
  if (lines.some(l => l.source === "call" || l.source === "extra") && billTo === c.OwnerRef) await mark("calls", c.ClientRef, "VesselInvoiceRef", invRef);
  const ves = vesselOf(c), d = today();
  const inv = invoiceTotals({
    Title: "Draft", Kind: "Invoice", DocStatus: "Draft", CallRef: c.ClientRef, BillToRef: billTo, DocDate: d, DueDate: addDays(d, RMCBill.num(cl?.PaymentDays ?? RULES.INVOICE_DUE_DAYS)),
    Period: periodOf(d), Reference: `${ves?.Title || ""} ${c.Title}`.trim(), Attention: cl?.Contact || "",
    Heading: `WHARFAGE & HANDLING, STEVEDORING CHARGES - ${String(ves?.Title || "").toUpperCase()} ${c.Title}`,
    Lines: lines.map(l => ({ code: l.code, qty: l.qty, desc: l.desc, unit: l.unit, rate: l.rate, poa: l.poa, comment: l.comment })),
    Sources: JSON.stringify(sources), PreparedBy: me()
  });
  if (c.CallStatus === "Departed" && !D.calls.some(x => x.ClientRef === c.ClientRef && x._invoicedAll)) {/* status set when every bill-to is invoiced, by hand */}
  await save("invoices", invRef, inv, "Draft invoice"); await logActivity("Draft invoice", `${nameOf("clients", billTo)} ${money(inv.Total)}`, c.ClientRef);
  location.hash = "#/invoice/" + invRef;
}
const periodOf = d => { const [y, m] = d.split("-"); return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+m - 1] + "-" + y.slice(2); };
const linesOf = inv => { try { return typeof inv.Lines === "string" ? JSON.parse(inv.Lines || "[]") : inv.Lines || []; } catch { return []; } };
function invoiceTotals(inv) {
  const lines = linesOf(inv).map(l => ({ ...l, amount: Math.round(RMCBill.num(l.qty) * RMCBill.num(l.rate) * 100) / 100 }));
  const t = RMCBill.totals(lines);
  return { ...inv, Lines: JSON.stringify(lines), SubTotal: t.subtotal, GST: t.gst, Total: t.total };
}

/* ---------------- Not yet invoiced: what each client still owes the wharf, by call ----------------
   Every call that has started and isn't cancelled or invoiced, with the charges still to invoice
   per client, how long since the vessel sailed, and any POA lines. */
function notInvoiced() {
  const out = [];
  for (const c of D.calls.filter(c => !["Cancelled", "Invoiced"].includes(c.CallStatus))) {
    if (!c.ATA && !["Working", "Completed", "Departed"].includes(c.CallStatus)) continue;
    const r = chargesFor(c);
    for (const [ref, g] of Object.entries(r.byBillTo)) {
      if (!g.lines.length) continue;
      const since = String(c.ATD || c.ATA || "").slice(0, 10);
      out.push({ c, ref, sub: g.subtotal, total: g.total, poa: g.lines.filter(l => l.poa).length, lines: g.lines.length, since,
        days: since ? RMCBill.storageDays(since, today(), today()).days - 1 : 0, sailed: !!c.ATD,
        storageOnly: g.lines.every(l => l.source === "storage") });
    }
  }
  return out.sort((a, b) => (b.sailed - a.sailed) || (b.days - a.days));
}
function notInvoicedCard() {
  const rows = notInvoiced(), drafts = D.invoices.filter(i => i.DocStatus === "Draft" && i.Kind === "Invoice");
  const re = new RegExp("^" + RMC_ISSUER.INV_PREFIX + "\\d+$", "i");
  const issued = D.invoices.filter(i => i.Kind === "Invoice" && re.test(i.Title || "")).sort((a, b) => String(b.Title).localeCompare(String(a.Title), undefined, { numeric: true }));
  const last = issued[0]?.Title || setting("LAST_INVOICE_NO") || "";
  const next = RMCBill.nextNumber([...D.invoices.map(i => i.Title), setting("LAST_INVOICE_NO")], RMC_ISSUER.INV_PREFIX, RMC_ISSUER.INV_DIGITS);
  const byClient = {}; rows.forEach(r => { byClient[r.ref] = (byClient[r.ref] || 0) + RMCBill.num(r.sub); });
  return `<div class="card" id="toInvoice"><div class="bar"><h3>Not yet invoiced</h3><span class="grow"></span>
      <span class="small">Last invoice issued: <b>${esc(last || "none")}</b> · next: <b>${esc(next)}</b>${drafts.length ? ` · <a href="#/invoices" data-f="Draft">${drafts.length} draft${drafts.length === 1 ? "" : "s"} not issued</a>` : ""}</span></div>
    ${rows.length ? `<p class="small muted">Charges worked out so far that aren't on an invoice yet (ex GST). Vessels that have sailed come first, oldest first. Storage keeps growing for cargo still on the wharf.</p>
      <table><thead><tr><th>Client</th><th>Vessel call</th><th>Status</th><th>Since</th><th class="num">Days</th><th class="num">Lines</th><th class="num">Amount (ex GST)</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr class="go" data-href="#/call/${esc(r.c.ClientRef)}/charges"><td>${esc(nameOf("clients", r.ref) || "No client chosen")} ${r.ref === r.c.OwnerRef ? tag("shipowner", "info") : ""}</td>
        <td>${esc(callName(r.c))}</td><td>${tag(r.c.CallStatus)}</td><td>${esc(r.sailed ? "sailed " : "arrived ")}${esc(fmtDate(r.since))}</td>
        <td class="num">${r.sailed ? tag(String(r.days), r.days > 7 ? "bad" : r.days > 2 ? "warn" : "ok") : ""}</td><td class="num">${r.lines}</td><td class="num">${money(r.sub)}</td>
        <td>${r.poa ? tag(r.poa + " POA", "warn") : ""}${r.storageOnly ? tag("storage only", "") : ""}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td colspan="6"><b>By client:</b> ${Object.entries(byClient).sort((a, b) => b[1] - a[1]).map(([ref, v]) => `${esc(nameOf("clients", ref) || "?")} ${money(v)}`).join(" · ")}</td>
        <td class="num"><b>${money(rows.reduce((s, r) => s + RMCBill.num(r.sub), 0))}</b></td><td></td></tr></tfoot></table>`
      : `<div class="empty">Everything worked so far is invoiced.</div>`}</div>`;
}

/* ---------------- Quotes & invoices ---------------- */
const INV_TAG = { Draft: "warn", Issued: "info", Paid: "ok", Cancelled: "bad", Sent: "info", Accepted: "ok", Declined: "bad" };
function invTable(rows) {
  if (!rows.length) return `<div class="empty">None yet.</div>`;
  return `<table><thead><tr><th>Number</th><th>Kind</th><th>Date</th><th>Client</th><th>Vessel call</th><th class="num">Total (incl. GST)</th><th>Status</th></tr></thead><tbody>
    ${rows.sort((a, b) => String(b.DocDate).localeCompare(String(a.DocDate))).map(i => `<tr class="go" data-href="#/invoice/${esc(i.ClientRef)}"><td>${esc(i.Title)}</td><td>${esc(i.Kind)}</td><td>${esc(fmtDate(i.DocDate))}</td>
      <td>${esc(nameOf("clients", i.BillToRef))}</td><td>${esc(callName(callOf(i.CallRef)))}</td><td class="num">${money(i.Total)}</td><td>${tag(i.DocStatus, INV_TAG[i.DocStatus])}</td></tr>`).join("")}</tbody></table>`;
}
PAGES.invoices = { allowed: canMoney, page: () => {
  const f = S.filter && ["Invoice", "Quote", "Draft", "Issued", "Paid"].includes(S.filter) ? S.filter : "";
  const rows = D.invoices.filter(i => !f || i.Kind === f || i.DocStatus === f);
  const toXero = D.invoices.filter(i => i.Kind === "Invoice" && ["Issued", "Paid"].includes(i.DocStatus) && !i.XeroExported);
  page(`<div class="card"><div class="bar"><h3>Quotes and invoices</h3><span class="grow"></span>
      <button class="btn" id="xero" ${toXero.length ? "" : "disabled"}>Xero export (${toXero.length})</button><button class="btn primary" id="newQuote">New quotation</button><button class="btn" id="newInv">New invoice (typed)</button></div>
    <div class="chips" style="margin-bottom:12px">${["", "Invoice", "Quote", "Draft", "Issued", "Paid"].map(s => `<span class="chip ${s === f ? "on" : ""}" data-f="${s}">${s || "All"}</span>`).join("")}</div>
    <p class="small muted">Invoices for vessel work are made on each call's <b>Charges</b> tab. Use "New invoice (typed)" for lease rental and other work with no vessel call.</p>
    ${invTable(rows)}</div>
    ${notInvoicedCard()}`);
  $$("[data-f]").forEach(c => c.onclick = e => { e.preventDefault(); S.filter = c.dataset.f; route(); });
  wireHref();
  $("#newQuote").onclick = () => newDoc("Quote");
  $("#newInv").onclick = () => newDoc("Invoice");
  $("#xero").onclick = () => xeroExport(toXero);
} };
async function newDoc(kind) {
  const v = await formDialog(kind === "Quote" ? "New quotation" : "New invoice", [["BillToRef", "Client", "ref:clients", null, { required: true }], ["CallRef", "Vessel call (optional)", "ref:calls"], ["Reference", "Project / reference", "text", null, { wide: true }]], {});
  if (!v) return;
  const cl = byRef("clients", v.BillToRef), d = today(), ref = newRef();
  await save("invoices", ref, invoiceTotals({ Title: kind === "Quote" ? RMCBill.nextNumber(D.invoices.map(i => i.Title), RMC_ISSUER.QUOTE_PREFIX, 4) : "Draft", Kind: kind, DocStatus: "Draft",
    ...v, DocDate: d, DueDate: addDays(d, kind === "Quote" ? RULES.QUOTE_VALID_DAYS : RMCBill.num(cl?.PaymentDays ?? RULES.INVOICE_DUE_DAYS)), Period: periodOf(d),
    Attention: cl?.Contact || "", Heading: kind === "Quote" ? "QUOTATION" : "", Lines: "[]", Sources: "[]", PreparedBy: me() }));
  location.hash = "#/invoice/" + ref;
}
const INV_FIELDS = [["BillToRef", "To", "ref:clients"], ["Attention", "Attention"], ["DocDate", "Date", "date"], ["DueDate", "Due / valid until", "date"],
  ["Period", "Invoice period"], ["Reference", "Project location / reference"], ["PONumber", "Purchase order no / date"], ["SESNumber", "Service entry sheet no"],
  ["Heading", "Heading over the lines", "text", null, { wide: true }], ["Notes", "Notes printed under the lines", "note"]];
PAGES.invoice = { allowed: canMoney, page: () => {
  const inv = byRef("invoices", S.param); if (!inv) { page(`<div class="card empty">That document isn't here.</div>`); return; }
  if (S.sub === "print") return printInvoice(inv);
  const lines = linesOf(inv), draft = inv.DocStatus === "Draft", quote = inv.Kind === "Quote";
  const edit = draft || (quote && !["Accepted", "Declined"].includes(inv.DocStatus));
  S.dirty = false;
  page(`<div class="bar"><h2>${quote ? "Quotation" : "Tax invoice"} ${esc(inv.Title)}</h2>${tag(inv.DocStatus, INV_TAG[inv.DocStatus])}<span class="grow"></span>
      <a class="btn" href="#/invoice/${esc(inv.ClientRef)}/print">Print / PDF</a>
      ${draft && !quote ? `<button class="btn primary" id="issue">Issue invoice</button>` : ""}
      ${quote && inv.DocStatus === "Draft" ? `<button class="btn" id="sent">Mark sent</button>` : ""}
      ${quote && !["Accepted", "Declined"].includes(inv.DocStatus) ? `<button class="btn primary" id="toInv">Make it an invoice</button><button class="btn" id="decl">Declined</button>` : ""}
      ${inv.DocStatus === "Issued" ? `<button class="btn primary" id="paid">Mark paid</button>${isAdmin() ? `<button class="btn danger" id="cancel">Cancel invoice</button>` : ""}` : ""}
      ${draft ? `<button class="btn danger" id="delDraft">Delete draft</button>` : ""}</div>
    <form id="invForm" class="card"><h3>Details</h3><div class="grid3">${INV_FIELDS.map(f => fieldHTML(f, inv[f[0]])).join("")}</div></form>
    <div class="card"><div class="bar"><h3>Lines</h3><span class="grow"></span>${edit ? `<button class="btn" id="addLine">Add from pricebook</button><button class="btn" id="addFree">Add a typed line</button>` : ""}</div>
      <table id="lines"><thead><tr><th class="num" style="width:90px">Quantity</th><th>Description</th><th style="width:90px">Unit</th><th class="num" style="width:110px">Unit rate</th><th class="num">Total</th><th>Comments</th><th></th></tr></thead><tbody>
      ${lines.map((l, i) => `<tr class="${l.poa && !RMCBill.num(l.rate) ? "poa" : ""}" data-i="${i}">
        <td class="num"><input type="number" step="any" data-k="qty" value="${esc(l.qty)}"></td><td><input type="text" data-k="desc" value="${esc(l.desc)}"></td>
        <td><input type="text" data-k="unit" value="${esc(l.unit)}"></td><td class="num"><input type="number" step="0.01" data-k="rate" value="${esc(l.rate)}"></td>
        <td class="num" data-amt>${money(RMCBill.num(l.qty) * RMCBill.num(l.rate))}</td><td><input type="text" data-k="comment" value="${esc(l.comment)}"></td>
        <td>${edit ? `<button type="button" class="btn sm danger" data-rm="${i}">✕</button>` : ""}</td></tr>`).join("")}
      </tbody></table>
      <div class="inv" style="border:0;padding:0;background:none"><div class="tot" id="tots"></div></div>
      ${edit ? `<p><button class="btn primary" id="saveInv">Save</button> <span class="small muted" id="dirtyNote"></span></p>` : ""}</div>`);
  if (!edit) $$("#invForm input,#invForm select,#invForm textarea,#lines input").forEach(el => el.disabled = true);
  const read = () => {
    const ls = $$("#lines tbody tr").map(tr => { const o = { ...lines[+tr.dataset.i] }; tr.querySelectorAll("[data-k]").forEach(el => o[el.dataset.k] = el.type === "number" ? RMCBill.num(el.value) : el.value); return o; });
    return invoiceTotals({ ...readFields($("#invForm"), INV_FIELDS), Lines: ls });
  };
  const showTotals = () => { const v = read(); $("#tots").innerHTML = `<div><span>Sub-total</span><b>${RMC_ISSUER.CURRENCY} ${money(v.SubTotal)}</b></div><div><span>${Math.round(RULES.GST_RATE * 100)}% GST</span><b>${money(v.GST)}</b></div><div class="grand"><span>Total</span><span>${RMC_ISSUER.CURRENCY} ${money(v.Total)}</span></div>`;
    $$("#lines tbody tr").forEach(tr => { const q = tr.querySelector("[data-k=qty]").value, r = tr.querySelector("[data-k=rate]").value; tr.querySelector("[data-amt]").textContent = money(RMCBill.num(q) * RMCBill.num(r)); }); };
  showTotals();
  const dirty = () => { S.dirty = true; const n = $("#dirtyNote"); if (n) n.textContent = "Not saved yet"; showTotals(); };
  $("#invForm").oninput = dirty; $("#lines").oninput = dirty;
  const persist = async (extra = {}) => { await save("invoices", inv.ClientRef, { ...read(), ...extra }, `${inv.Kind} ${extra.Title || inv.Title}`); S.dirty = false; };
  const sv = $("#saveInv"); if (sv) sv.onclick = async () => { await persist(); toast("Saved"); route(); };
  const addL = async l => { await persist(); const cur = linesOf(byRef("invoices", inv.ClientRef)); cur.push(l); await save("invoices", inv.ClientRef, invoiceTotals({ Lines: cur })); route(); };
  const al = $("#addLine"); if (al) al.onclick = async () => {
    const v = await formDialog("Add from the pricebook", [["code", "Item", "code", null, { required: true, wide: true }], ["qty", "Quantity", "num", null, { required: true }], ["comment", "Comment", "text", null, { wide: true }]], { qty: 1 });
    if (!v) return; const l = RMCBill.line(rateCtx(), $("#invForm").BillToRef.value, v.code, RMCBill.num(v.qty), { comment: v.comment });
    addL({ code: l.code, qty: l.qty, desc: l.desc, unit: l.unit, rate: l.rate, poa: l.poa, comment: l.comment });
  };
  const af = $("#addFree"); if (af) af.onclick = () => addL({ qty: 1, desc: "", unit: "", rate: 0, comment: "" });
  $$("[data-rm]").forEach(b => b.onclick = async () => { await persist(); const cur = linesOf(byRef("invoices", inv.ClientRef)); cur.splice(+b.dataset.rm, 1); await save("invoices", inv.ClientRef, invoiceTotals({ Lines: cur })); route(); });
  const is_ = $("#issue"); if (is_) is_.onclick = async () => {
    const v = read(); if (linesOf(v).some(l => !RMCBill.num(l.rate))) { if (!(await ask("Some lines have no rate (POA). Issue anyway?"))) return; }
    if (!v.BillToRef) return toast("Choose who the invoice is to");
    const no = RMCBill.nextNumber([...D.invoices.map(i => i.Title), setting("LAST_INVOICE_NO")], RMC_ISSUER.INV_PREFIX, RMC_ISSUER.INV_DIGITS);
    if (!(await ask(`Issue tax invoice ${no} to ${nameOf("clients", v.BillToRef)} for ${RMC_ISSUER.CURRENCY} ${money(v.Total)}?\nAfter this its lines can't be changed.`, { yes: "Issue" }))) return;
    await persist({ Title: no, DocStatus: "Issued", IssuedAt: nowStamp(), IssuedBy: me() }); await logActivity("Invoice issued", `${no} ${money(v.Total)}`, inv.CallRef); route();
  };
  const st = $("#sent"); if (st) st.onclick = async () => { await persist({ DocStatus: "Sent" }); route(); };
  const dc = $("#decl"); if (dc) dc.onclick = async () => { await persist({ DocStatus: "Declined" }); route(); };
  const ti = $("#toInv"); if (ti) ti.onclick = async () => {
    await persist({ DocStatus: "Accepted" }); const q = byRef("invoices", inv.ClientRef), ref = newRef(), d = today(), cl = byRef("clients", q.BillToRef);
    await save("invoices", ref, invoiceTotals({ ...clean(q), id: undefined, ClientRef: ref, Title: "Draft", Kind: "Invoice", DocStatus: "Draft", FromQuote: q.Title, DocDate: d,
      DueDate: addDays(d, RMCBill.num(cl?.PaymentDays ?? RULES.INVOICE_DUE_DAYS)), Period: periodOf(d), Heading: q.Heading === "QUOTATION" ? "" : q.Heading, Sources: "[]" }));
    location.hash = "#/invoice/" + ref;
  };
  const pd = $("#paid"); if (pd) pd.onclick = async () => { const v = await formDialog("Mark paid", [["PaidDate", "Paid on", "date"], ["PaidRef", "Payment reference"]], { PaidDate: today() }); if (!v) return; await save("invoices", inv.ClientRef, { ...v, DocStatus: "Paid" }); route(); };
  const cn = $("#cancel"); if (cn) cn.onclick = async () => { if (!(await ask(`Cancel ${inv.Title}? The number stays used. Its charges go back to the call so they can be invoiced again.`, { danger: true, yes: "Cancel invoice" }))) return; await undoSources(inv); await save("invoices", inv.ClientRef, { DocStatus: "Cancelled" }); route(); };
  const dd = $("#delDraft"); if (dd) dd.onclick = async () => { if (!(await ask("Delete this draft? Its charges go back to the call's Charges tab.", { danger: true, yes: "Delete" }))) return; await undoSources(inv); await remove("invoices", inv.ClientRef); location.hash = inv.CallRef ? `#/call/${inv.CallRef}/charges` : "#/invoices"; };
} };
async function undoSources(inv) {
  let src = []; try { src = JSON.parse(inv.Sources || "[]"); } catch {}
  for (const s of src.reverse()) if (byRef(s.kind, s.ref)) await save(s.kind, s.ref, { [s.field]: s.prev || "" });
}
/* The printed document, in the layout of RMC's RMCPKW tax invoices */
function printInvoice(inv) {
  const cl = byRef("clients", inv.BillToRef) || {}, lines = linesOf(inv), quote = inv.Kind === "Quote", I = RMC_ISSUER;
  const terms = RMCBill.num(cl.PaymentDays) === 0 && cl.PaymentDays !== undefined && cl.PaymentDays !== "" ? "DUE UPON RECEIPT OF INVOICE" : `${cl.PaymentDays ?? RULES.INVOICE_DUE_DAYS} Days from date of Invoice`;
  $("#main").innerHTML = `<div class="bar noprint"><a class="btn" href="#/invoice/${esc(inv.ClientRef)}">Back</a><button class="btn primary" onclick="print()">Print / save as PDF</button>
      ${inv.DocStatus === "Draft" && !quote ? '<span class="tag warn">DRAFT - not issued yet</span>' : ""}</div>
    <div class="inv">
      <div class="ihead"><div><img class="ilogo" src="assets/rmcpkw-logo.png" alt=""><h1>${esc(I.NAME)}</h1><div>Business Reg Number ${esc(I.BUS_REG)}</div><div>${esc(I.SUB)}</div><div>(GST registration / Tax Identification Number (TIN): ${esc(I.TIN)})</div></div>
        <div class="title">${quote ? "QUOTATION" : inv.DocStatus === "Draft" ? "DRAFT TAX INVOICE" : "TAX INVOICE"}<div style="font-size:12px;font-weight:400;letter-spacing:0">${quote ? "Valid until " + esc(fmtDate(inv.DueDate)) : "Payment Terms: " + esc(terms)}</div></div></div>
      <div class="iblocks">
        <div class="kv"><div>From:</div><div>${esc(I.NAME)}<br>${I.ADDRESS.map(esc).join("<br>")}<br>Phone: ${esc(I.PHONE)}</div>
          <div>Contact:</div><div>${esc(setting("CONTACT_NAME"))}</div><div>Email:</div><div>${esc(setting("CONTACT_EMAIL"))}</div></div>
        <div class="kv"><div>${quote ? "Quotation" : "Tax Invoice"} No.:</div><div><b>${esc(inv.Title)}</b></div><div>Date:</div><div>${esc(fmtDate(inv.DocDate))}</div>
          ${quote ? "" : `<div>Tax Invoice Period:</div><div>${esc(inv.Period)}</div>`}<div>Project Location/Reference:</div><div>${esc(inv.Reference)}</div>
          <div>Principal Contact Person:</div><div>${esc(inv.Attention || cl.Contact)}</div><div>Purchase Order No/Date:</div><div>${esc(inv.PONumber || "n/a")}</div>
          <div>Service Entry Sheet Number:</div><div>${esc(inv.SESNumber || "n/a")}</div></div>
        <div class="kv"><div>To:</div><div><b>${esc(cl.Title)}</b><br>${esc(cl.Address).replace(/\n/g, "<br>")}${cl.TIN ? "<br>TIN " + esc(cl.TIN) : ""}</div>
          <div>Attention:</div><div>${esc(inv.Attention || cl.Contact)}</div><div>Email:</div><div>${esc(cl.Email)}</div><div>Mobile:</div><div>${esc(cl.Phone)}</div></div>
        <div><b>Pay To: ${esc(I.NAME)}</b><div class="banks"><div style="white-space:pre-line">${esc(setting("BANK_1"))}</div><div style="white-space:pre-line">${esc(setting("BANK_2"))}</div></div><div>Payments in ${esc(I.CURRENCY)}</div></div>
      </div>
      ${inv.Heading ? `<div class="ititle">${esc(inv.Heading)}</div>` : ""}
      <table><thead><tr><th class="num">Quantity</th><th>Description</th><th>Unit</th><th class="num">Unit Rate</th><th class="num">Total</th><th>Comments</th></tr></thead><tbody>
        ${lines.map(l => `<tr><td class="num">${esc(+(+l.qty).toFixed(3))}</td><td>${esc(l.desc)}</td><td>${esc(l.unit)}</td><td class="num">${money(l.rate)}</td><td class="num">${money(l.amount)}</td><td>${esc(l.comment)}</td></tr>`).join("")}
      </tbody></table>
      <div class="foot"><div style="max-width:55%">${inv.Notes ? `<div style="white-space:pre-line">${esc(inv.Notes)}</div>` : ""}${setting("TERMS_NOTE") ? `<div style="white-space:pre-line">${esc(setting("TERMS_NOTE"))}</div>` : ""}
          <div>${esc(RULES.FCWT_NOTE)}</div><div>${esc(RULES.INTEREST_NOTE)}</div>
          <div style="margin-top:26px">${esc(setting("SIGNATORY"))}<br>${esc(setting("SIGNATORY_TITLE"))}</div></div>
        <div class="tot"><div><span>Sub-total:</span><span>${I.CURRENCY} ${money(inv.SubTotal)}</span></div><div><span>${Math.round(RULES.GST_RATE * 100)}% GST</span><span>${I.CURRENCY} ${money(inv.GST)}</span></div>
          <div class="grand"><span>Total (${I.CURRENCY}):</span><span>${I.CURRENCY} ${money(inv.Total)}</span></div></div></div>
    </div>`;
}
/* Xero: draft sales invoices from a CSV (Sales -> Invoices -> Import), amounts EXCLUSIVE of GST.
   GUESS: account code 200 and tax type "Tax on Sales" - check against RMC's Xero chart of accounts. */
const XERO = { ACCOUNT_CODE: "200", TAX_GST: "Tax on Sales", AMOUNTS: "Exclusive" };
async function xeroExport(rows) {
  const q = v => { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const dmy = s => fmtDate(s);
  const out = [["*ContactName", "EmailAddress", "*InvoiceNumber", "Reference", "*InvoiceDate", "*DueDate", "*Description", "*Quantity", "*UnitAmount", "*AccountCode", "*TaxType", "Currency"]];
  for (const i of rows) for (const l of linesOf(i)) {
    const cl = byRef("clients", i.BillToRef) || {};
    out.push([cl.Title, cl.Email, i.Title, i.Reference, dmy(i.DocDate), dmy(i.DueDate), [l.desc, l.comment].filter(Boolean).join(" - "), l.qty, l.rate, XERO.ACCOUNT_CODE, XERO.TAX_GST, RMC_ISSUER.CURRENCY]);
  }
  const blob = new Blob(["﻿" + out.map(r => r.map(q).join(",")).join("\r\n")], { type: "text/csv" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `RMC-Xero-invoices-${today()}.csv`; a.click();
  if (await ask(`Mark these ${rows.length} invoices as exported, so they aren't exported again?\nIn Xero choose amounts are tax ${XERO.AMOUNTS.toLowerCase()}.`, { yes: "Mark exported" }))
    for (const i of rows) await save("invoices", i.ClientRef, { XeroExported: today() });
  route();
}

/* ---------------- Pricebook ---------------- */
const RATE_FIELDS = [["Title", "Code", "text", null, { required: true }], ["Category", "Section"], ["Description", "Description on invoices", "text", null, { required: true, wide: true }],
  ["Unit", "Unit on invoices"], ["Basis", "How the quantity is worked out", "sel", ["each", "hour", "day", "shift", "trip", "rt", "loa_hour", "m2_day", "m2_month", "pallet_day", "litre", "m3", "costplus"]],
  ["Rate", `Rate ${RMC_ISSUER.CURRENCY} excl. GST (blank = POA)`, "num"], ["Owner", "Supplied by", "sel", ["RMC", "Subcontract"]],
  ["Cost", "Subcontractor's cost (when no rate)", "num"], ["MarkupPct", `Markup % on cost (blank = ${RULES.SUBCONTRACT_MARKUP}%)`, "num"],
  ["SortOrder", "Order", "num"], ["Active", "Offered", "yn", null, { def: "Yes" }], ["Notes", "Notes (not printed)", "note"]];
const CR_FIELDS = [["ForClient", "Client", "ref:clients", null, { required: true }], ["Code", "Pricebook item", "code", null, { required: true, wide: true }],
  ["Rate", "Special rate (blank = use the discount)", "num"], ["DiscountPct", "Discount on this item (%)", "num"], ["Notes", "Notes", "note"]];
PAGES.pricebook = { allowed: canMoney, page: () => {
  const rows = ratesList(), cats = [...new Set(rows.map(r => r.Category))];
  const disc = D.clients.filter(c => RMCBill.num(c.DiscountPct));
  page(`<div class="card"><div class="bar"><h3>Pricebook - rates excluding GST</h3><span class="grow"></span>
      ${isAdmin() ? `<button class="btn" id="impRates">Import rates (CSV)</button><button class="btn primary" id="addRate">Add item</button>` : ""}</div>
    ${rows[0]?._starter ? `<div class="guess">These are the starting charge codes, without rates. ${isAdmin() ? "Import RMC's rates CSV to load them into SharePoint." : "An Admin needs to import the rates."}</div>` : ""}
    <table><thead><tr><th>Code</th><th>Description</th><th>Unit</th><th>Basis</th><th class="num">Rate</th><th>Supplied by</th><th>Notes</th></tr></thead><tbody>
      ${cats.map(cat => `<tr class="sub"><td colspan="7">${esc(cat)}</td></tr>` + rows.filter(r => r.Category === cat).map(r => `<tr class="${r._starter ? "" : "go"}" data-rate="${esc(r.ClientRef || "")}">
        <td class="mono">${esc(r.Title)}</td><td>${esc(r.Description)}</td><td>${esc(r.Unit)}</td><td class="small">${esc(r.Basis)}</td>
        <td class="num">${r.Rate === null || r.Rate === "" || r.Rate === undefined ? (RMCBill.num(r.Cost) ? `cost ${money(r.Cost)} + ${r.MarkupPct ?? RULES.SUBCONTRACT_MARKUP}%` : '<span class="tag warn">POA</span>') : money(r.Rate)}</td>
        <td>${esc(r.Owner)}</td><td class="small">${esc(r.Notes)}</td></tr>`).join("")).join("")}
    </tbody></table></div>
    <div class="card"><div class="bar"><h3>Client discounts and special rates</h3><span class="grow"></span>${isAdmin() ? `<button class="btn primary" id="addCR">Add special rate</button>` : ""}</div>
      <p class="small muted">A special rate for an item wins; then a discount on that item; then the client's discount on all rates (set on the Clients page).</p>
      ${disc.length ? `<p>${disc.map(c => `${esc(c.Title)}: <b>${esc(c.DiscountPct)}%</b> on all rates`).join(" · ")}</p>` : ""}
      ${D.clientRates.length ? `<table><thead><tr><th>Client</th><th>Item</th><th class="num">Standard</th><th class="num">Special rate</th><th class="num">Discount</th><th>Notes</th></tr></thead><tbody>
        ${D.clientRates.map(x => `<tr class="go" data-cr="${esc(x.ClientRef)}"><td>${esc(nameOf("clients", x.ForClient))}</td><td>${esc(x.Code)} - ${esc(rateRow(x.Code)?.Description || "")}</td>
          <td class="num">${money(rateRow(x.Code)?.Rate)}</td><td class="num">${x.Rate !== null && x.Rate !== "" && x.Rate !== undefined ? money(x.Rate) : ""}</td><td class="num">${x.DiscountPct ? esc(x.DiscountPct) + "%" : ""}</td><td>${esc(x.Notes)}</td></tr>`).join("")}</tbody></table>`
        : `<div class="empty">No special rates.</div>`}</div>`);
  const editRate = async r => {
    const v = await formDialog(r ? r.Title : "New pricebook item", RATE_FIELDS, r || { Basis: "each", Owner: "RMC", Active: "Yes" }, { readOnly: !isAdmin(),
      onDelete: r && isAdmin() ? () => remove("rates", r.ClientRef).then(() => route()) : null });
    if (!v) return; v.Title = v.Title.toUpperCase();
    if (!r && D.rates.some(x => x.Title === v.Title)) return ask(`There is already an item ${v.Title}.`, { no: false });
    await save("rates", r?.ClientRef, v, `Rate ${v.Title}`); route();
  };
  $$("[data-rate]").forEach(tr => tr.onclick = () => { const r = byRef("rates", tr.dataset.rate); if (r) editRate(r); });
  const ar = $("#addRate"); if (ar) ar.onclick = () => editRate(null);
  const ir = $("#impRates"); if (ir) ir.onclick = importRates;
  const editCR = async x => {
    const v = await formDialog(x ? "Special rate" : "Add special rate", CR_FIELDS, x || {}, { readOnly: !isAdmin(), onDelete: x && isAdmin() ? () => remove("clientRates", x.ClientRef).then(() => route()) : null });
    if (!v) return; v.Title = `${nameOf("clients", v.ForClient)} ${v.Code}`; await save("clientRates", x?.ClientRef, v); route();
  };
  const ac = $("#addCR"); if (ac) ac.onclick = () => editCR(null);
  $$("[data-cr]").forEach(tr => tr.onclick = () => editCR(byRef("clientRates", tr.dataset.cr)));
} };
async function importRates() {
  const file = await pickFile(".csv,text/csv"); if (!file) return;
  const rows = RMCImport.ratesFromCSV(RMCImport.parseCSV(await file.text()));
  if (!rows.length) return ask("No rates found. The CSV needs the columns Code, Category, Description, Unit, Basis, Rate, Owner, Notes, SortOrder.", { no: false });
  const changed = rows.filter(r => { const ex = D.rates.find(x => x.Title === r.Title); return !ex || RMCBill.num(ex.Rate) !== RMCBill.num(r.Rate) || ex.Description !== r.Description; });
  if (!(await ask(`${rows.length} items in the file: ${changed.length} new or changed. Load them into the pricebook?`, { yes: "Load" }))) return;
  for (const r of changed) { const ex = D.rates.find(x => x.Title === r.Title); await save("rates", ex?.ClientRef, r, `Rate ${r.Title}`); }
  await logActivity("Pricebook import", `${changed.length} items from ${file.name}`); toast("Pricebook loaded"); route();
}
