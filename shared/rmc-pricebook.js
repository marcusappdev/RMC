/* =====================================================================
   RMC Wharf - the CHARGE CODES of the pricebook, without rates.

   This repository is public, so the rates are NOT here. They live in the
   RMC_Rates SharePoint list. An Admin loads them once on the Pricebook page
   with "Import rates (CSV)" - the CSV from RMC's Schedule of Rates is kept
   privately, never committed (.gitignore blocks *.csv). In DEMO mode the
   same import fills the browser's copy.

   Codes and wording follow "RMC Port Kennedy Wharf Schedule of Rates,
   effective 1 October 2026". Rates are PGK EXCLUDING GST.

   Columns:
     code     - short code used by the app (never change a code once used)
     cat      - tariff section
     desc     - wording printed on quotes and invoices
     unit     - unit printed on the invoice
     basis    - how the quantity is worked out:
                 each      - per item / occasion / lift
                 hour      - per hour (machinery in 30-minute blocks)
                 day, shift, trip
                 rt        - per revenue tonne = greater of m3 and tonnes, min 1
                 loa_hour  - per metre of vessel length overall per hour
                 m2_day, m2_month, pallet_day, litre, m3
                 costplus  - supplier cost + markup %
     priced   - "rate" = a set rate is expected; "POA" = quotation, the app
                asks for a rate on each quote / invoice
     owner    - "RMC" or "Subcontract"
     note     - shown in the pricebook only
   GUESS marks a line that is NOT in the tariff and must be confirmed.
   ===================================================================== */
const RMC_PRICEBOOK = [
  // 1. Berthage
  ["BERTH-WHARF", "Berthage", "Berthage - all vessels (wharf)", "LOA m/hr", "loa_hour", "rate", "RMC", "Long stays or permanent berths: negotiated"],
  ["BERTH-RAMP", "Berthage", "Ramp / rafting charge", "LOA m/hr", "loa_hour", "rate", "RMC", "GUESS: basis taken as LOA per metre per hour, same as wharf"],
  // 2. Vessel call charges
  ["CALL-AFTERHRS", "Vessel call", "After hours vessel attendance", "hour", "hour", "rate", "RMC", ""],
  ["CALL-WEEKEND", "Vessel call", "Weekend and public holiday attendance", "hour", "hour", "rate", "RMC", ""],
  ["CALL-ALONGSIDE", "Vessel call", "Vessel alongside berth after completion of loading/discharge", "hour", "hour", "rate", "RMC", ""],
  ["CALL-CANCEL", "Vessel call", "Cancellation of berth application less than 24h", "occasion", "each", "rate", "RMC", ""],
  ["CALL-WAITING", "Vessel delays", "Waiting for vessel", "hour", "hour", "rate", "RMC", "Weather delay: no charge. Client delay: chargeable"],
  ["WHARF-MIN", "Minimum charges", "Wharf usage - minimum charge", "call", "each", "rate", "RMC", "Added when a call's wharf charges come to less than this"],
  // 3. Loading & discharge (wharfage & handling)
  ["LD-HEAVY", "Loading & discharge", "Heavy lift handling", "tonne", "each", "POA", "RMC", "Quotation"],
  ["LD-BB", "Loading & discharge", "W&H - breakbulk cargo (minimum 1 CBM)", "R/T", "rt", "rate", "RMC", ""],
  ["LD-MACH", "Loading & discharge", "W&H - machinery loading", "R/T", "rt", "rate", "RMC", ""],
  ["LD-10FCL", "Loading & discharge", "W&H - 10ft container GP FCL (lift on/off, RORO)", "per unit", "each", "rate", "RMC", ""],
  ["LD-10MTY", "Loading & discharge", "W&H - 10ft container GP MTY (lift on/off, RORO)", "per unit", "each", "rate", "RMC", ""],
  ["LD-20FCL", "Loading & discharge", "W&H - 20ft container GP FCL (lift on/off, RORO)", "per unit", "each", "rate", "RMC", ""],
  ["LD-20MTY", "Loading & discharge", "W&H - 20ft container GP MTY (lift on/off, RORO)", "per unit", "each", "rate", "RMC", ""],
  ["LD-40FCL", "Loading & discharge", "W&H - 40ft container GP FCL (lift on/off, RORO)", "per unit", "each", "rate", "RMC", ""],
  ["LD-40MTY", "Loading & discharge", "W&H - 40ft container GP MTY (lift on/off, RORO)", "per unit", "each", "rate", "RMC", ""],
  ["LD-BB-OVERSIZE", "Loading & discharge", "W&H - breakbulk oversize", "R/T", "rt", "POA", "RMC", "POA"],
  ["LD-20DG", "Loading & discharge", "W&H - 20ft container (up to TEU) DG", "per unit", "each", "rate", "RMC", "Breakbulk DG uplift is applied automatically (RMC_RULES.DG_BREAKBULK_PCT)"],
  ["CRANE-180", "Loading & discharge", "Crane - Kobelco 180T crawler", "hour", "hour", "rate", "RMC", "Minimum hire 4 hours"],
  ["CRANE-180-PROJ", "Loading & discharge", "Crane - Kobelco 180T crawler, project cargo", "hour", "hour", "POA", "RMC", "POA"],
  // Handling charges
  ["HD-20", "Handling", "Handling - 20ft container FCL/MTY", "lift", "each", "rate", "RMC", "Lift on/off, re-stack"],
  ["HD-40", "Handling", "Handling - 40ft container FCL/MTY", "lift", "each", "rate", "RMC", ""],
  ["HD-BB", "Handling", "Handling - breakbulk cargo", "R/T", "rt", "rate", "RMC", ""],
  ["CFS-20", "Handling", "Stuffing or unstuffing 20ft container", "per container", "each", "rate", "RMC", ""],
  ["CFS-40", "Handling", "Stuffing or unstuffing 40ft container", "per container", "each", "rate", "RMC", ""],
  // 4. Crane hire
  ["CRANE-MOB", "Crane hire", "Crane mobilisation", "lump sum", "each", "POA", "RMC", "Quotation"],
  ["CRANE-DEMOB", "Crane hire", "Crane demobilisation", "lump sum", "each", "POA", "RMC", "Quotation"],
  // 5. Equipment hire (RMC machinery: 30-minute increments, minimum 1 hour)
  ["EQ-FORK35", "Equipment hire", "3.5T forklift with operator", "hour", "hour", "rate", "RMC", ""],
  ["EQ-FORK32", "Equipment hire", "32T forklift with operator", "hour", "hour", "rate", "RMC", ""],
  ["EQ-TELE", "Equipment hire", "Telehandler with operator", "hour", "hour", "rate", "RMC", ""],
  ["EQ-EXCAV", "Equipment hire", "Excavator with operator", "hour", "hour", "POA", "RMC", "GUESS: not in tariff - rate to be set"],
  // Subcontracted equipment (supplier cost + markup unless a sell rate is set)
  ["SUB-SIDELOADER", "Subcontracted equipment", "Side loader incl. operator (subcontracted)", "day", "day", "rate", "Subcontract", "GUESS: day rate taken from a past charter invoice"],
  ["SUB-REACH", "Subcontracted equipment", "Reach stacker incl. operator (subcontracted)", "hour", "hour", "POA", "Subcontract", "Cost + markup"],
  ["SUB-DUMP", "Subcontracted equipment", "Dump truck for aggregates (subcontracted)", "hour", "hour", "POA", "Subcontract", "Cost + markup"],
  ["SUB-WATERTRUCK", "Subcontracted equipment", "Water delivery truck (subcontracted)", "trip", "trip", "POA", "Subcontract", "Cost + markup. Water itself: UT-WATER-3P"],
  ["DURAMAT", "Subcontracted equipment", "Duramats hire", "mat", "each", "rate", "Subcontract", "GUESS: per mat, from a past invoice - per day or per job?"],
  // 6. Stevedoring
  ["STV-SPOT", "Stevedoring", "Vessel spot visit - Mon to Fri", "hour", "hour", "rate", "RMC", ""],
  ["STV-AFTERHRS", "Stevedoring", "Stevedoring Mon to Fri after 1630 hrs to 0800 hrs", "shift/gang", "shift", "rate", "RMC", ""],
  ["STV-SAT", "Stevedoring", "Stevedoring Saturday 0800 hrs to 1630 hrs (minimum half day callout)", "shift/gang", "shift", "rate", "RMC", ""],
  ["STV-SATNIGHT", "Stevedoring", "Stevedoring Saturday night 1630 hrs to 0800 hrs", "shift/gang", "shift", "POA", "RMC", "POA"],
  ["STV-SUN", "Stevedoring", "Stevedoring Sunday all day", "8 hr shift", "shift", "rate", "RMC", ""],
  ["STV-PH", "Stevedoring", "Stevedoring public holidays", "8 hr shift", "shift", "rate", "RMC", ""],
  ["STV-STANDBY", "Stevedoring", "Stevedoring gang / operators on standby or delayed", "hour", "hour", "rate", "RMC", ""],
  ["STV-PJC-STANDBY", "Stevedoring", "PJC on standby or delayed", "hour", "hour", "rate", "RMC", ""],
  ["STV-MOORING", "Stevedoring", "Mooring gang", "flat rate", "each", "rate", "RMC", ""],
  ["STV-SECURITY", "Stevedoring", "Security charge per vessel at berth/ramp", "vessel/day", "day", "rate", "RMC", "Minimum 1 day (24 hours)"],
  ["STV-WATCH", "Stevedoring", "Additional security watches and dog", "hour", "hour", "rate", "RMC", ""],
  ["STV-LASHING", "Stevedoring", "Lashing", "gang hour", "hour", "rate", "RMC", ""],
  // 7. Labour (load master timesheets)
  ["LAB-STEVEDORE", "Labour", "Stevedore", "hour", "hour", "rate", "RMC", ""],
  ["LAB-DOGMAN", "Labour", "Dogman / rigger", "hour", "hour", "rate", "RMC", ""],
  ["LAB-ELECTRICIAN", "Labour", "Electrician", "hour", "hour", "rate", "RMC", ""],
  ["LAB-PLUMBER", "Labour", "Plumber", "hour", "hour", "rate", "RMC", ""],
  ["LAB-MECHANIC", "Labour", "Mechanic", "hour", "hour", "rate", "RMC", ""],
  ["LAB-WELDER", "Labour", "Welder / fabricator", "hour", "hour", "rate", "RMC", ""],
  ["LAB-CARPENTER", "Labour", "Carpenter", "hour", "hour", "rate", "RMC", ""],
  ["LAB-TRADESMAN", "Labour", "Tradesman", "hour", "hour", "rate", "RMC", ""],
  ["LAB-OPERATOR", "Labour", "Heavy equipment / plant operator", "hour", "hour", "rate", "RMC", ""],
  ["LAB-CHECKER", "Labour", "Cargo checker", "hour", "hour", "rate", "RMC", ""],
  ["LAB-SUPERVISOR", "Labour", "Supervisor", "hour", "hour", "rate", "RMC", ""],
  ["LAB-HSE", "Labour", "HSE officer", "hour", "hour", "rate", "RMC", ""],
  ["LAB-PC", "Labour", "Project coordinator", "hour", "hour", "rate", "RMC", ""],
  // 8. Laydown & storage (after the free days)
  ["ST-GENERAL", "Laydown & storage", "Open storage - general cargo", "m2/day", "m2_day", "rate", "RMC", "24h day"],
  ["ST-PROJECT", "Laydown & storage", "Open storage - project cargo", "m2/day", "m2_day", "rate", "RMC", "24h day"],
  ["ST-20FCL", "Laydown & storage", "Open storage - 20ft container FCL", "day", "day", "rate", "RMC", ""],
  ["ST-40FCL", "Laydown & storage", "Open storage - 40ft container FCL", "day", "day", "rate", "RMC", ""],
  ["ST-20MTY", "Laydown & storage", "Open storage - 20ft container MTY", "day", "day", "rate", "RMC", ""],
  ["ST-40MTY", "Laydown & storage", "Open storage - 40ft container MTY", "day", "day", "rate", "RMC", ""],
  ["ST-HEAVY", "Laydown & storage", "Open storage - heavy equipment", "day", "day", "rate", "RMC", "Per unit"],
  ["ST-DG", "Laydown & storage", "Open storage - dangerous goods", "m2/month", "m2_month", "rate", "RMC", ""],
  ["ST-OVERSIZE", "Laydown & storage", "Open storage - oversize cargo", "RT/day", "rt", "POA", "RMC", "POA"],
  ["WH-PALLET", "Laydown & storage", "Covered warehouse - pallet storage", "pallet/day", "pallet_day", "rate", "RMC", ""],
  ["WH-BULK", "Laydown & storage", "Covered warehouse - bulk cargo", "m2/day", "m2_day", "rate", "RMC", ""],
  // 9. Cargo marshalling
  ["CM-INSPECT", "Cargo marshalling", "Cargo inspection", "each", "each", "rate", "RMC", ""],
  ["CM-INVENTORY", "Cargo marshalling", "Cargo inventory", "each", "each", "rate", "RMC", ""],
  ["CM-LABEL", "Cargo marshalling", "Cargo labelling", "item", "each", "rate", "RMC", ""],
  ["CM-CONSOL", "Cargo marshalling", "Cargo consolidation", "lump sum", "each", "POA", "RMC", "Quotation"],
  // 10. Miscellaneous
  ["MISC-CREW", "Miscellaneous", "Crew transfer (banana boat / river punt)", "trip", "trip", "rate", "RMC", ""],
  ["MISC-LASHMAT", "Miscellaneous", "Lashing or dunnage material", "at cost + 15%", "costplus", "POA", "RMC", "Cost plus markup"],
  ["MISC-PROCURE", "Miscellaneous", "Procurement support services", "at cost + 15%", "costplus", "POA", "RMC", "GUESS: markup taken from a past invoice"],
  // 11. Utilities and provisions
  ["UT-WATER", "Utilities", "Fresh water", "litre", "litre", "rate", "RMC", ""],
  ["UT-WATER-3P", "Utilities", "Fresh water - supplied by 3rd party vendor", "litre", "litre", "rate", "Subcontract", ""],
  ["UT-FUEL", "Utilities", "Bunker fuel (diesel)", "litre", "litre", "POA", "Subcontract", "GUESS: not in tariff - price per litre on the day"],
  ["UT-SHORE", "Utilities", "Shore power", "lump sum", "each", "POA", "RMC", "Quotation"],
  ["UT-WASTE", "Utilities", "Waste disposal - general waste (minimum 1 CBM)", "m3", "m3", "rate", "RMC", ""],
  ["UT-OILWASTE", "Utilities", "Oil waste disposal", "lump sum", "each", "POA", "RMC", "Quotation"],
  // 15. Lease rental
  ["LEASE-WAREHOUSE", "Lease rental", "Warehouse (standard)", "m2/day", "m2_day", "rate", "RMC", ""],
  ["LEASE-HS-PORT", "Lease rental", "Hardstand lease - port", "m2/day", "m2_day", "rate", "RMC", ""],
  ["LEASE-HS-IND", "Lease rental", "Hardstand lease - industrial", "m2/day", "m2_day", "rate", "RMC", ""],
  ["LEASE-HS-CONC", "Lease rental", "Hardstand lease - concrete", "m2/day", "m2_day", "rate", "RMC", ""],
  ["LEASE-OFFICE", "Lease rental", "Office space", "m2/day", "m2_day", "rate", "RMC", ""],
  ["LEASE-AWNING", "Lease rental", "Awning area", "m2/day", "m2_day", "rate", "RMC", ""]
].map(([code, cat, desc, unit, basis, priced, owner, note], i) => ({ code, cat, desc, unit, basis, poa: priced === "POA", rate: null, owner, note, sort: i + 1 }));

if (typeof module !== "undefined") module.exports = { RMC_PRICEBOOK };
