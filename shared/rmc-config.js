/* =====================================================================
   RMC Wharf - the ONLY file that changes between tenants.

   Starts on Concept Group's tenant (site /sites/RMC). When RMC's own
   Microsoft 365 tenancy is set up, give it its own copy of this file
   (new CLIENT_ID, TENANT_ID, SP_HOST, SITE_PATH) and run
   setup/Setup-RMC-Wharf.ps1 against the new site. No code changes.

   While CLIENT_ID starts with "<<" the app runs in DEMO mode: no Microsoft
   sign-in, nothing read from or saved to SharePoint (data stays in this
   browser), and sample berths, laydowns, equipment and a client are loaded.

   IDs and addresses only. Never put client lists, invoices, staff details,
   bank account numbers or passwords in this repository.
   ===================================================================== */
const RMC_TENANT = {
  CLIENT_ID: "e9c94773-9d10-4df4-9a2a-ea6b55db6d91",   // Entra app "RMC Wharf" (SPA, redirect https://marcusappdev.github.io/RMC/)
  TENANT_ID: "ea9e105c-2df6-47ef-a8e3-b4aa1d788423",    // Concept Group (until RMC's own tenancy exists)
  SP_HOST:   "conceptcompg.sharepoint.com",
  SITE_PATH: "/sites/RMC"
};

/* =====================================================================
   Branding and names
     COMPANY      - shown on the sign-in page and screens
     SHORT        - short name for page titles and messages
     LIST_PREFIX  - start of every SharePoint list / library name
                    (RMC_ -> RMC_Calls). Must match the setup script's $Prefix.
     OFFICE_GROUP - SharePoint group whose members can read/write the lists
     STORE_TAG    - keeps this site's offline data apart from other copies
                    opened in the same browser (null = use the site address)
   ===================================================================== */
const RMC_BRAND = {
  COMPANY:      "RMC Port Kennedy Wharf",
  SHORT:        "RMC",
  LIST_PREFIX:  "RMC_",
  OFFICE_GROUP: "RMC Wharf Office",
  STORE_TAG:    null
};

/* =====================================================================
   The business that issues the invoices. Printed at the top of every
   quotation and tax invoice (from RMC's own RMCPKW invoices).
   Bank accounts, payment terms wording and the signatory are NOT kept
   here: an Admin enters them under Settings (they are saved in SharePoint).
   ===================================================================== */
const RMC_ISSUER = {
  NAME:        "RMC PORT KENNEDY WHARF",
  SUB:         "STARBOARDSIDE MARINE & COMMERCIAL PRECINCT",
  BUS_REG:     "6-137344017",
  TIN:         "500079915",
  ADDRESS:     ["C/- POB 6861", "Boroko NCD", "Papua New Guinea"],
  PHONE:       "+675 7399 3350",
  INV_PREFIX:  "RMCPKW",          // tax invoice numbers RMCPKW0157, RMCPKW0158 ...
  INV_DIGITS:  4,
  QUOTE_PREFIX:"RMCQ",
  CURRENCY:    "PGK"
};

/* =====================================================================
   Rules. Every one of these is a business rule RMC gave us, or a guess
   marked GUESS for RMC to confirm.
   ===================================================================== */
const RMC_RULES = {
  GST_RATE:            0.10,      // rates in the pricebook EXCLUDE GST (tariff: "All Rates Exclusive of GST")
  FREE_STORAGE_DAYS:   5,         // five days free storage before loading / after unloading
  STORAGE_DAY_COUNT:   "inclusive", // GUESS: the day cargo arrives counts as day 1 ("inclusive"), or "nights"
  EQUIP_BLOCK_MIN:     30,        // RMC machinery is charged per 30-minute increment
  EQUIP_MIN_HOURS:     1,         // tariff 14: Equipment Hire minimum 1 hour
  CRANE_MIN_HOURS:     4,         // tariff 4: Crane minimum hire 4 hours
  LABOUR_MIN_HOURS:    1,         // tariff 14: Labour minimum 1 hour
  LABOUR_ROUND_MIN:    30,        // GUESS: labour hours rounded up to the next 30 minutes
  BERTH_MIN_HOURS:     1,         // tariff 14: Berthage minimum 1 hour
  STANDBY_EQUIP_PCT:   50,        // tariff 12: crane / forklift standby 50% of hire rate
  DG_BREAKBULK_PCT:    20,        // tariff 3: Breakbulk DG = normal rate + 20%
  MIN_BB_RT:           1,         // Breakbulk minimum 1 CBM / 1 revenue tonne
  SUBCONTRACT_MARKUP:  15,        // GUESS: % added to subcontractor cost when the pricebook has no sell rate
  INVOICE_DUE_DAYS:    30,        // "30 Days from date of Invoice" (RMCPKW0152). Per client on the Clients page
  QUOTE_VALID_DAYS:    30,
  INTEREST_NOTE:       "Interest 2% per Calendar Month",
  FCWT_NOTE:           "\"NOT SUBJECT TO FCWT\""
};

/* Roles (RMC_Staff list, HubRole column). Which screens each role opens is in
   index.html (ACCESS). SharePoint's group decides who can read or change data. */
const RMC_ROLES = ["Admin", "Office", "LoadMaster", "Viewer"];

/* Starting lists offered on the forms. Admins can change berths, laydown areas
   and equipment in the app (Setup); these are only used in DEMO mode. */
const RMC_CHOICES = {
  CALL_STATUSES:  ["Applied", "Approved", "Berthed", "Working", "Completed", "Departed", "Invoiced", "Cancelled"],
  CALL_PURPOSES:  ["Discharge", "Load", "Discharge & load", "Provisioning only", "Lay-up / alongside"],
  CLIENT_TYPES:   ["Shipowner", "Charterer", "Agent", "Consignee", "Shipper", "Other"],
  CARGO_KINDS:    ["Container", "Breakbulk", "Machinery", "Vehicle", "Heavy lift", "Bulk / aggregate"],
  CARGO_STATES:   ["Expected", "On wharf", "Under crane", "Loaded", "Discharged", "Collected"],
  DIRECTIONS:     ["Discharge", "Load", "Backload"],
  /* Call checklist: [key, label, "before" the vessel arrives | "after" it sails]. Admins can change the
     wording here; a key once used should not be renamed (ticks are stored by key on the call). */
  CALL_CHECKS: [
    ["ba", "Berth application received and signed", "before"], ["manifest", "Manifest / load list received", "before"],
    ["pilot", "Pilot booked", "before"], ["nmsa", "NMSA clearance / dispensation", "before"],
    ["eta", "Consignees told the ETA", "before"], ["water", "Water / bunkers confirmed", "before"],
    ["crew", "Stevedores and equipment booked", "before"],
    ["final", "Final manifest sent to the agent", "after"], ["certs", "Equipment on-hire / off-hire certificates closed", "after"],
    ["backload", "Backload list sent", "after"]],
  CONT_TYPES:     [["", "-"], ["GP", "GP general purpose"], ["HC", "HC high cube"], ["RF", "RF reefer"], ["TT", "TT tank"], ["ISO", "ISO tank"], ["OT", "OT open top"], ["FR", "FR flat rack"]],
  SHIFT_TYPES:    ["Normal", "After hours", "Saturday", "Saturday night", "Sunday", "Public holiday"],
  OPS_TYPES:      ["Cargo receivals", "Cargo collection", "Vessel loading", "Vessel discharge", "Backload", "Vessel operations", "Yard work", "Other"],
  OPS_STATUSES:   ["Ongoing", "Completed", "Hold"],
  /* Vessel operational report (VOR): what the clerk records, and the words it starts with.
     Kinds with a finish time (toolbox, lunch, hold, restow, delay) are started and finished. */
  VOR_KINDS: [
    ["Toolbox", "Safety briefing done (toolbox meeting).", true], ["Gear fitted", "Fitted chain sling.", false], ["Gear removed", "Removed chain sling.", false],
    ["First lift", "First lift, discharge commences.", false], ["Last lift", "Last lift, discharge complete.", false],
    ["Lunch break", "Lunch break.", true], ["Hold", "Operations on hold awaiting cargo.", true], ["Resume", "Operations resume.", false],
    ["Restow", "Restow of containers.", true], ["Ceased", "Operations ceased for the day, resume tomorrow.", false],
    ["Berth shift", "Vessel shifted berth.", false], ["Delay", "Crew on standby.", true], ["Other", "", false]],
  PROVISION_KINDS:["Fresh water", "Fresh water (3rd party)", "Bunker fuel", "General waste", "Oil waste", "Other"],
  EQUIP_TYPES:    ["Crane", "Forklift", "Telehandler", "Side loader", "Reach stacker", "Excavator", "Dump truck", "Water truck", "Duramats", "Other"],
  DEMO_BERTHS:    [["Main wharf", "Wharf", 120], ["RORO ramp", "Ramp", 80]],
  DEMO_LAYDOWNS:  [["Laydown A (containers)", "Open", 1800], ["Laydown B (breakbulk)", "Open", 2400], ["Covered store", "Covered", 600], ["DG compound", "DG", 150]],
  DEMO_EQUIPMENT: [
    ["32T Forklift", "Forklift", "RMC", "EQ-FORK32"], ["3.5T Forklift", "Forklift", "RMC", "EQ-FORK35"],
    ["3.5T Telehandler", "Telehandler", "RMC", "EQ-TELE"], ["Kobelco 180T crawler crane", "Crane", "RMC", "CRANE-180"],
    ["Side loader", "Side loader", "Subcontract", "SUB-SIDELOADER"], ["Reach stacker", "Reach stacker", "Subcontract", "SUB-REACH"],
    ["Excavator", "Excavator", "RMC", "EQ-EXCAV"], ["Dump truck", "Dump truck", "Subcontract", "SUB-DUMP"],
    ["Water delivery truck", "Water truck", "Subcontract", "SUB-WATERTRUCK"], ["Duramats", "Duramats", "Subcontract", "DURAMAT"]
  ]
};

/* Load-master tablet: how long a device keeps a running timer without a stop
   before it asks (a forgotten timer). Hours. */
/* STATUS_TITLE heads the cargo status text sent to the shipping lines' WhatsApp group */
const RMC_TABLET = { TIMER_WARN_HOURS: 10, STATUS_TITLE: "Cargo at Kennedy Wharf",
  CHECK_DUE_HOURS: 24 };   // call checklist "before" items show as due this many hours before the ETA

/* In-app alerts: kind -> [what it's called, level (info | ok | warn | bad), the roles that see it].
   Change the roles here to send an alert to different people. POLL_SECONDS: how often an open app
   checks SharePoint for new alerts (and raises the time-based ones: cut-off, storage, checklist). */
const RMC_ALERTS = {
  POLL_SECONDS: 60,
  KINDS: {
    arrived:   ["Vessel arrived", "info", "Admin,Office,LoadMaster"],
    shifted:   ["Vessel ramped / shifted", "info", "Admin,Office,LoadMaster"],
    departed:  ["Vessel departed", "info", "Admin,Office,LoadMaster"],
    ready:     ["Ready to load", "ok", "Office,LoadMaster"],
    cutoff:    ["Cargo still to come at cut-off", "warn", "Admin,Office,LoadMaster"],
    loadEarly: ["Loading started without all cargo", "warn", "Admin,Office"],
    delay:     ["Chargeable delay / standby", "warn", "Admin,Office"],
    shortship: ["Sailed with cargo left on the wharf", "warn", "Admin,Office"],
    storage:   ["Cargo past free storage", "warn", "Office"],
    fault:     ["Cargo fault", "bad", "Admin,Office,LoadMaster"],
    breakdown: ["Equipment breakdown / defect", "bad", "Admin,Office,LoadMaster"],
    checklist: ["Call checklist due", "warn", "Office"] } };

/* Pay hours (Ops report, fortnightly timesheets, payroll export). Only hours: pay rates, tax and bank
   details stay in the payroll workbook. DOUBLE_WEEKDAYS: 0 = Sunday ... 6 = Saturday, e.g. [0] for
   double time on Sundays; PUBLIC_HOLIDAYS: ["2026-12-25", ...]. Periods of PERIOD_DAYS from PERIOD_ANCHOR. */
const RMC_PAY = { ORD_HOURS_PER_DAY: 8, LUNCH_FROM: "12:00", LUNCH_TO: "13:00", DOUBLE_WEEKDAYS: [], PUBLIC_HOLIDAYS: [],
  PERIOD_DAYS: 14, PERIOD_ANCHOR: "2026-11-26" };

if (typeof module !== "undefined") module.exports = { RMC_TENANT, RMC_BRAND, RMC_ISSUER, RMC_RULES, RMC_ROLES, RMC_CHOICES, RMC_TABLET, RMC_ALERTS, RMC_PAY };
