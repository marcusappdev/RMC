# RMC Wharf: wharf operations for RMC Port Kennedy Wharf

Runs vessel calls at the wharf from the berth application to the tax invoice:

**Berth application → manifest → berth and laydown allocation → machinery, labour and provisions
(the load master's tablet) → charges → quotation / tax invoice.**

Built the same way as ZD Licensing, the MJE Hubs and CG HUBS: a single-page app on GitHub
Pages, Microsoft sign-in (MSAL, PKCE, redirect only), SharePoint lists through Microsoft Graph,
one config file per tenant, an offline queue, and a PowerShell setup script. It starts on Concept
Group's SharePoint (`/sites/RMC`) and moves to RMC's own Microsoft 365 tenancy later with no code
changes.

| Folder / file | What it is |
|---|---|
| `index.html` | The page |
| `shared/rmc-config.js` | **The only file that changes between tenants**: client ID, tenant, site, names, business rules |
| `shared/rmc-pricebook.js` | The pricebook's charge codes and wording, **without rates** (rates live in SharePoint) |
| `shared/rmc-billing.js` | The charge calculator: berthage, wharfage & handling, storage, machinery, labour, provisions, discounts |
| `shared/rmc-import.js` | Reads the Cargo Measure app's CSV, manifests pasted from Excel, and the rates CSV |
| `shared/rmc-core.js` | Sign-in, SharePoint, the offline queue (from ZD Licensing) |
| `shared/rmc-app.js` | Start-up, roles, menus, forms, clients, vessels, berths, equipment, staff, settings |
| `shared/rmc-ops.js` | Today, vessel calls, manifest, cargo & laydown, load master tablet, ops report |
| `shared/rmc-money.js` | Charges, quotes & invoices (print / PDF, Xero export), pricebook and client rates |
| `sw.js` | Lets the app open with no internet |
| `setup/Setup-RMC-Wharf.ps1` | Creates the SharePoint site, lists, library and group |
| `tests/` | Automatic tests (run on every pull request) |

## Demo mode

While `CLIENT_ID` in `shared/rmc-config.js` starts with `<<` (put it back to a `<<...>>` placeholder to try the app
without SharePoint), the app runs in **demo mode**: no sign-in, nothing goes to SharePoint, data stays
in that browser. Sample berths, laydown areas and equipment are loaded with one fictional client
and vessel. Add `?role=Office`, `?role=LoadMaster` or `?role=Viewer` to the address to try the
other roles. In demo mode the Pricebook's **Import rates (CSV)** loads the rates into the browser.

## Screens and roles

Roles come from the `RMC_Staff` list (**HubRole**). The first person to sign in before anyone is an
Admin gets the Admin view to set things up.

| Screen | Admin | Office | LoadMaster | Viewer |
|---|:-:|:-:|:-:|:-:|
| Today, vessel calls, cargo & laydown, ops report | ✓ | ✓ | ✓ | view |
| Berth application, manifest, dockets, timesheets, provisions | ✓ | ✓ | ✓ | view |
| Load master tablet | ✓ | ✓ | ✓ | |
| Charges, quotes & invoices | ✓ | ✓ | | |
| Pricebook (rates, client special rates) | edit | view | | |
| Clients | ✓ | ✓ | view | view |
| Berths & equipment, staff, invoice details (bank accounts) | ✓ | | | |

The role only decides which screens open. **Who can read or change the data is decided by
SharePoint**: only members of the *RMC Wharf Office* group have access to the site.

## Wharf operations report (Ops report)

The same sections as Joshua's fortnightly *RMCPK Wharf Operations Report & POB Tracker*: payroll timesheet
summary (with pay period and verified status; Office verifies each person's timesheets), operational summary,
vessel operations and cargo receivals log, daily POB and shift log, **equipment usage log** (from the
dockets: hour meter start and end, or clock time when there are no readings) and **equipment log summary**
(hours, active days, Active / Standby for every machine). Yard work with no vessel call is added with
*Add yard time* and *Add equipment use (no vessel)*.

## Cargo status for WhatsApp, and ready to load

Shipping lines and the wharf keep each other posted in a WhatsApp group, with
the "container at Kennedy Wharf" list sent back and forth and ticked by hand.

- **Cargo status for WhatsApp** (call header and the load master tablet) makes
  that list from the manifest: grouped by consignee, each unit marked received,
  not yet received, part received, short-shipped from an earlier call, MT
  discharge, or loaded, with a count at the end. Copy it, or share it straight
  to WhatsApp. The heading is `RMC_TABLET.STATUS_TITLE` in the config.
- **Ready to load.** The wharf rule is all load cargo at the wharf before
  loading starts. The call shows "Load cargo in: 18 of 21" until everything is
  in, and the call form has *Loading starts (planned)* and a *cut-off*. On the
  tablet, loading a unit while cargo is still to come asks first, and if the
  clerk goes ahead it is noted on the operational report.
- **Short-shipped cargo.** Load cargo still on the wharf when the vessel sails
  shows on that call's manifest. An open call's manifest offers to add it
  ("Add to this call"); it keeps its laydown date (storage keeps counting, and
  storage or handling already invoiced isn't charged again) and is marked
  short-shipped from the earlier call.
- The logic is in `shared/rmc-status.js` (tested in `tests/rmc-status.test.js`).

## Daily wharf brief

**Today > Morning brief** writes the daily post for the team's WhatsApp group
the way it is typed by hand: stationary (laid-up) vessels, vessels in port and
what they're doing (berthed, loading, discharged with etd, departed), vessels
expected in the next 3 days, wharf ops today (receivals with "x of y in",
loading, discharges, backload removal, open ops log entries) and backloads
waiting to be collected. **Wharf ops today** is the evening version, per vessel,
from the operational report, receivals, loading and water/fuel deliveries, with
tomorrow's arrivals and planned loading.

- Both can be edited. **Save changes**, **Copy** and **Share to WhatsApp** all save
  the edited text for that date, and everyone sees it when they open the brief
  again. **Start again from live information** drops the edits. Until a brief is
  edited it is always written fresh from the app's records. Edits are kept in
  RMC_Settings for a week. Viewers can change the text before copying, but their
  changes aren't saved.
- A laid-up vessel is a call with the purpose *Lay-up / alongside*; keep it open
  while the vessel is alongside (so it is billed too).
- *Note for the daily brief* on a call adds words such as "await NMSA dispensation".
- Logic in `shared/rmc-brief.js` (tested in `tests/rmc-brief.test.js`).

## Call checklist

Each call has a checklist: berth application, manifest, pilot, NMSA,
ETA to consignees, water/bunkers, stevedores and equipment before arrival;
final manifest to the agent, equipment on/off-hire certificates and backload list
after sailing. Tick an item (who and when is kept) or mark it "not needed".
Items before arrival show as due from 24 hours before the ETA
(`RMC_TABLET.CHECK_DUE_HOURS`), items after sailing once the vessel has gone,
and the Today page lists everything due. The items are `CHOICES.CALL_CHECKS`
in the config.

## Not yet invoiced

Quotes & invoices shows, per client and call, the charges not on an invoice
yet (ex GST), vessels that have sailed first and oldest first, with the last
invoice number issued and the next one, and drafts not issued yet.

## In-app alerts

Alerts sit at the top of every page, for the roles they're meant for, until
someone clears them (one clear clears it for everyone; who cleared it and when
is kept). The bell in the header shows how many are waiting and opens the history.
They are stored in the `RMC_Alerts` list, so everyone sees the same ones.

Raised when something is saved: vessel arrived, ramped / shifted (operational
report "Berth shift"), departed; chargeable delay or equipment started on
standby; equipment breakdown hours or a defect; a cargo fault (e.g. reefer
leaking); loading started before all cargo was in. Raised by the check that
runs every minute in any open app (Admin, Office, Load master): cut-off passed
with cargo still to come; all load cargo in, ready to load; vessel sailed with
load cargo on the wharf; cargo past the free storage days; call checklist items
due. Each is raised once (`DedupKey`). Kinds, levels and which roles see them
are `RMC_ALERTS` in the config. Teams / SMS / web push could be added later.

## QR codes on cargo

- **Labels.** A call's manifest has *Print QR labels*: an A4 sheet, 2 across
  and 4 down, one label for each unit still on the wharf or expected. After a
  receival the app offers to print that unit's label on its own (100 x 75 mm,
  for a label printer). A label shows the marks, consignee, call, size, weight,
  DG/OOG and a QR code.
- **Scan.** *Scan* (menu and tablet) uses the tablet's camera; you can also type
  a container number. The QR holds a link to the app, so a phone's own camera
  app opens it too. After sign-in the app returns to the scanned item.
- **What a scan opens.** The unit, where it is, storage days (free until / days
  charged), the charges so far for that unit (Office/Admin), and buttons:
  Received, Discharged, Moved (to which laydown area, optionally charged at a
  pricebook item), Loaded (asks first if cargo is still to come), Released to
  truck, Damaged / fault (with a photo; raises an alert), Note. Each one is
  logged with who, when and where in `RMC_CargoMoves`, and listed on the unit.
- Chargeable moves go onto the call's charges, billed to the consignee
  (or shipowner), and are marked once invoiced.
- The QR generator and the fallback camera reader are in `shared/vendor/`
  (MIT and Apache-2.0); Chrome on Android uses its built-in reader.

## QR plates on equipment

*Berths & equipment > Print QR plates* prints a plate for every machine in use
(A4, laminate and fix one in each cab). Scanning a plate opens the machine:
running or idle, its docket, the last hour meter reading and recent dockets.

- **Start a docket**: vessel call or yard work, operator, hour meter now
  (filled in from the last docket), pre-start check, or start on standby.
- **Stop**: hour meter now (checked against the start), what it did, fuel,
  breakdown hours, a defect found, off-hire check.
- **Report a defect** (with a photo), optionally *out of service*: raises an
  alert, shows on the tablet's machinery tile, and an out-of-service machine
  can't be started until someone scans it and marks the defect fixed.

## How a vessel call works

1. **Berth application**: vessel, who pays the vessel charges (the shipowner or charterer),
   agency, ETA / ETD, purpose, services required (water, bunkers, rubbish, stevedores, equipment,
   mooring gang, security). The vessel's LOA and owner fill in from the Vessels list.
   The application has every section of RMC's *Berth Application and Final Arrival Notice* (vessel safety
   and navigation, cargo, services and approvals, applicant), and **Print berth application** prints it for signing.
2. **Manifest**: add lines, **paste the client's manifest from Excel** (columns matched by their
   headings, mm or m), or **import the Cargo Measure CSV**. A line with a **consignee** is charged to
   that consignee; everything else to the shipowner. New consignee names become clients.
3. **Allocation**: berth and laydown area on the application. The app warns when the vessel is longer
   than the berth takes, or the berth is already allocated for those times.
4. **Load master tablet**: big buttons for the wharf. *Vessel alongside now* / *departed now*;
   **Start / Stop** each machine (a docket; *Start standby* for standby time); **Clock on / off** each
   crew member (a timesheet at their trade); record a stevedoring gang shift; record water / fuel /
   waste deliveries; move cargo: *Discharged to laydown*, *Collected by truck*, *Received on wharf*,
   *Loaded on vessel*. Those dates start and stop the free-storage clock. Works offline.
   The **Operational report** buttons record the clerk's VOR as it happens: toolbox meeting, gear
   fitted / removed, first and last lift, lunch, holds, restows, berth shifts and delays (each one
   starts with suggested wording that can be changed).
   **Receive (delivery docket)** on export cargo records the shipper's delivery docket number, pieces
   received, who checked and signed it, condition or discrepancies, and an optional photo of the signed
   docket (saved in the RMC_Documents library, in a folder per call). Short or extra pieces show on the manifest.
   Moving cargo over the ship's side on the tablet (*Discharged*, *Straight onto truck*, *Loaded on vessel*)
   records it as tallied. The **Stevedore tally** buttons on the manifest print RMC's Stevedoring Report Form
   for discharge and for load (backloads go on the load form): containers with size, type (GP, HC, RF, TT,
   ISO, OT, FR), status, OOG and weight, then break bulk with quantity, dimensions, CBM and weight.
   Stopping a machine asks for the engine hours, fuel supplied, breakdown hours and the off-hire and
   lashing checks. Each docket on the **Machinery dockets** tab prints as RMC's Daily Plant & Equipment Docket.
5. **Operational report** tab: the vessel operational report (VOR) by day, the clerk in charge and the
   vessel master / client rep. **Print VOR** gives it in the layout of RMC's own VOR (D1 / D2 delays,
   berth information, pre-start meeting, operation information, stevedore delays and causes, signature
   lines). A delay marked *charge the client* is charged as stevedores on standby.
6. **Charges** tab (Office / Admin): everything the call has earned and not yet invoiced, one block per
   client. **Create draft invoice** takes a block into a draft and marks its source rows as invoiced so
   nothing is charged twice. Deleting the draft (or cancelling an invoice) puts them back.
7. **Invoice**: edit lines, add pricebook items, then **Issue** (numbered `RMCPKW####`, carrying on from
   the last number entered under Settings). **Print / PDF** uses the layout of RMC's own tax invoices.
   Quotations (`RMCQ####`) are typed from the pricebook and turn into a draft invoice in one click.

**Billing pack** (button on every call): the berth application, finalised manifest, vessel operational
report, stevedoring tally and equipment dockets printed together, each on its own page, to go with the
invoice. Tick boxes leave parts out.

## Charge rules (`shared/rmc-billing.js`, settings in `RMC_RULES`)

| Charge | How it's worked out |
|---|---|
| Berthage | LOA (m) x hours alongside (rounded up, minimum 1 h) x rate; the ramp has its own rate |
| Security | per vessel per 24 h day alongside, minimum 1 day (switch off on the application) |
| Mooring gang | flat rate when ticked on the application |
| Wharfage & handling | containers per box by size and FCL / MTY (DG 20ft has its own rate); breakbulk per revenue tonne = greater of m3 and tonnes, minimum 1; machinery / vehicles per RT; DG breakbulk + 20% |
| Storage | **first 5 days free** from the day it arrives; then containers per day, breakbulk per m2 of footprint per day, heavy equipment per unit per day, DG per m2 per month, covered store per m2. Charged to the consignee, else the shipowner |
| RMC machinery | **per 30-minute increment** from the docket's start and stop, less any repair and breakdown hours on the docket, minimum 1 hour, cranes 4 hours; standby 50% |
| Subcontracted equipment | its pricebook rate, or the subcontractor's cost on the docket + markup |
| Labour | hours per trade (rounded up to 30 minutes, minimum 1 hour); stevedoring gang shifts once per shift |
| Delays (operational report) | a delay marked *charge the client*: hours (rounded up to 30 minutes, minimum 1 hour) x stevedores on standby (`STV-STANDBY`), to the shipowner unless another client is chosen |
| Water, fuel, waste | litres / m3 x rate (waste minimum 1 m3); fuel at cost + markup |
| Other | anything from the pricebook added on the call (after-hours attendance, waiting, crew transfers, cancellation, inspections) |
| Wharf minimum | the shipowner's charges are topped up to the wharf usage minimum |

**More specific items**: when the pricebook has a rate for them, a separate load or discharge rate
(`LD-20FCL-LOAD` / `LD-20FCL-DIS`, and the same for any handling code), ISO and tank containers (`LD-ISO`)
and aggregates (`LD-AGG`) are used instead of the general item. The shore ramp is charged per hour when
`BERTH-RAMP` has the basis `hour`, otherwise per LOA metre per hour.

**Discounts**: a client's special rate for an item wins; then a discount on that item; then the
client's discount on all rates. The invoice shows the discounted unit rate.

## Pricebook rates are not in this repository

This repository is public, so only the charge codes and wording are here. The rates go into the
`RMC_Rates` SharePoint list: an Admin opens **Pricebook → Import rates (CSV)** with RMC's private
rates file (columns `Code, Category, Description, Unit, Basis, Rate, Owner, Notes, SortOrder`).
Bank accounts, the signatory and the invoice contact are entered under **Settings** and kept in
`RMC_Settings`. `.gitignore` blocks CSV, Excel, PDF and ZIP files.

## Sample data

**Settings → Sample data** (Admin only) loads a sample data file (JSON): clients, vessels, vessel calls with
manifests, machinery dockets, timesheets, provisions and ops log entries. The file is not in this repository
because it holds real client and crew names. Every sample record's `ClientRef` starts with `sample-`, so
**Remove sample data** takes them all out again, through SharePoint like any other change. Berths, laydown areas
and equipment that already exist with the same name are used instead of being added twice, and loading the same
file again adds nothing new. The app never changes the Staff list from a sample file.

## The Cargo Measure app

The RMC Cargo Measure phone app's CSV export goes straight into a manifest (or into the Cargo page,
where each row's `record_ref` is matched to a vessel call number such as `VC26-004`). Each item keeps
its m3, weight, freight tonnes, method, photo file name and GPS position, and items already imported
are skipped. Use the call number as the record reference in the app.

## Setting it up

### 1. SharePoint
Run `setup/Setup-RMC-Wharf.ps1` (PowerShell 7 + PnP.PowerShell). It pauses before each step and is
safe to re-run. Then add the users to the *RMC Wharf Office* group.

### 2. Microsoft Entra app registration
In the Entra admin centre → **App registrations → New registration**:
- Name **RMC Wharf**, single tenant.
- Platform **Single-page application**, redirect URI `https://marcusappdev.github.io/RMC/`
  (add `http://localhost:8080/` too if you test locally).
- API permissions (delegated): Microsoft Graph **Sites.ReadWrite.All** and **User.Read** →
  *Grant admin consent*.
- Recommended: **Enterprise applications → RMC Wharf → Properties → Assignment required = Yes**,
  then add only the people who should use it.

Put the **Application (client) ID** into `CLIENT_ID` in `shared/rmc-config.js` (by pull request).

### 3. GitHub Pages
**Settings → Pages → Deploy from a branch → `main` / root**. The app is then at
`https://marcusappdev.github.io/RMC/`.

### 4. First sign-in
Sign in, open **Staff**, add yourself as Admin and the others with their roles (crew who only appear
on timesheets need a name and trade, no sign-in). Then **Berths & equipment**, **Pricebook → Import
rates**, **Settings → Invoice details**, and the clients and vessels.

## Moving to RMC's own Microsoft 365 tenancy

1. In RMC's tenant: run the setup script (change the five settings at the top) and create the Entra
   app as above.
2. Give `shared/rmc-config.js` the new `CLIENT_ID`, `TENANT_ID`, `SP_HOST` and `SITE_PATH`. No code changes.
3. Move the data: export the lists and the library from `/sites/RMC` and import them into the new
   site. Records point at each other by `ClientRef`, which moves with the data.

## Not in this first version

- Deck stow plans (the Rhodes stow plan grid), equipment hour meters and service log, fuel and lube
  stock, and the HSE summary from the daily operations report.
- Attaching documents (signed berth applications, VORs, photos) to a call. The `RMC_Documents`
  library is created ready for it.
- Equipment overtime loadings (not in RMC's tariff), and the charter (vessel hire) invoices of RMC PNG Ltd.

## How changes are made

1. Every change is made on its own branch and arrives as a **pull request**.
2. The pull request is reviewed (**Files changed** tab) and merged into `main`.
3. GitHub Pages publishes `main` automatically within a few minutes.
4. To undo a change, open the merged pull request and click **Revert**.

## Rules for this repository

- **This repository is public.** Only IDs and addresses belong here: never passwords, rates,
  client lists, invoices, staff data or photos.
- Settings live in one place: `shared/rmc-config.js`.
- Dates are plain `YYYY-MM-DD` (and `YYYY-MM-DD HH:MM`) text from local calendar parts, never `toISOString()`.

Tests: `node --test tests/*.test.js`

© Concept Group Limited
