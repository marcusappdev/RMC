# =====================================================================
#  RMC Wharf - set up the SharePoint site, lists and library
#
#  WHAT IT DOES (it pauses before each step - press Enter to go on):
#    1. Creates the site /sites/RMC (private, no Microsoft 365 group)
#       - skipped if it exists
#    2. Creates the set-up lists:  RMC_Staff, RMC_Clients, RMC_Vessels, RMC_Berths,
#       RMC_Laydowns, RMC_Equipment, RMC_Rates, RMC_ClientRates, RMC_Settings
#    3. Creates the operations lists:  RMC_Calls, RMC_Cargo, RMC_Dockets, RMC_Timesheets,
#       RMC_Provisions, RMC_OpsLog, RMC_Invoices, RMC_Activity, RMC_Alerts, RMC_CargoMoves
#    4. Creates the library RMC_Documents (berth applications, manifests, photos)
#    5. Creates the SharePoint group "RMC Wharf Office" with Edit rights and adds you
#    No other site, list or group is touched.
#
#  SAFE TO RE-RUN: every step checks first and skips what already exists
#  (missing columns are added to lists that are already there).
#
#  LATER, FOR RMC'S OWN MICROSOFT 365 TENANCY: change the five settings below
#  ($TenantName, $SitePath, $ClientId, $Owner, $TenantId), run it again
#  there, then give shared/rmc-config.js the new values. $Prefix stays "RMC_".
#
#  NEEDS: PowerShell 7 and PnP.PowerShell (the same set-up as the ZD and MJE sites).
#  If a step shows red text, stop and send Claude a screenshot.
#
#  The pricebook rates are NOT loaded by this script (this code is public).
#  After it has run, an Admin opens the app's Pricebook page and uses
#  "Import rates (CSV)" with RMC's private rates file.
# =====================================================================

$ErrorActionPreference = "Stop"

$TenantName  = "conceptcompg"
$SitePath    = "/sites/RMC"
$ClientId    = "38ab6537-f037-49a3-9837-af7aab9b5ca1"   # your PnP app registration (the same one used for ZD and MJE)
$Owner       = "mscully@concept.com.pg"
$TenantId    = "ea9e105c-2df6-47ef-a8e3-b4aa1d788423"
$Prefix      = "RMC_"
$OfficeGroup = "RMC Wharf Office"

$SiteUrl  = "https://$TenantName.sharepoint.com$SitePath"
$AdminUrl = "https://$TenantName-admin.sharepoint.com"

function Pause-Step($text) {
    Write-Host ""
    Write-Host "------------------------------------------------------------" -ForegroundColor DarkGray
    Write-Host $text -ForegroundColor Cyan
    Read-Host "Press Enter to continue (or Ctrl+C to stop)" | Out-Null
}
function Ok($text)   { Write-Host "  OK  $text" -ForegroundColor Green }
function Skip($text) { Write-Host "  --  $text (already there)" -ForegroundColor DarkYellow }

Import-Module PnP.PowerShell

# ---------------------------------------------------------------------
Pause-Step "STEP 1 of 5 - Create the site $SitePath (you'll be asked to sign in)"
Connect-PnPOnline -Url $AdminUrl -Interactive -ClientId $ClientId
$site = $null
try { $site = Get-PnPTenantSite -Identity $SiteUrl -ErrorAction Stop } catch { $site = $null }
if ($site) {
    Skip "Site $SiteUrl"
} else {
    Write-Host "  Creating the site - this can take a minute or two..."
    New-PnPSite -Type TeamSiteWithoutMicrosoft365Group -Title "RMC Port Kennedy Wharf" -Url $SiteUrl -Owner $Owner -Wait | Out-Null
    Ok "Site created: $SiteUrl"
}

Connect-PnPOnline -Url $SiteUrl -Interactive -ClientId $ClientId

# Helpers ---------------------------------------------------------------
function Ensure-List($name, $template, $description) {
    $found = $null; try { $found = Get-PnPList -Identity $name -ErrorAction Stop } catch { $found = $null }
    if ($found) { Skip "List $name"; return }
    New-PnPList -Title $name -Url $name -Template $template -EnableVersioning | Out-Null
    Set-PnPList -Identity $name -Description $description | Out-Null
    Ok "List $name"
}
# Plain text column ("Text", up to 255) or long text ("Note") or number ("Number")
function Ensure-Field($list, $name, $type, [switch]$Indexed) {
    # Look by internal name and by display name: SharePoint gives a name that looks like a
    # spreadsheet cell (M3) a different internal name, so a lookup by internal name alone misses it.
    $f = $null; try { $f = Get-PnPField -List $list -Identity $name -ErrorAction Stop } catch { $f = $null }
    if (-not $f) { $f = Get-PnPField -List $list | Where-Object { $_.Title -eq $name } | Select-Object -First 1 }
    if ($f) { Skip "  $list.$name" }
    else {
        Add-PnPField -List $list -DisplayName $name -InternalName $name -Type $type -AddToDefaultView | Out-Null
        Ok "  $list.$name"
    }
    if ($Indexed) { Set-PnPField -List $list -Identity $name -Values @{ Indexed = $true } | Out-Null }
}
function Set-TitleName($list, $label) {
    Set-PnPField -List $list -Identity "Title" -Values @{ Title = $label } | Out-Null
}
# One list: its Title label, then text, number and long-text columns. Every list has an indexed
# ClientRef (made on the device - a retry from the offline queue can never make a duplicate).
function Ensure-AppList($name, $description, $titleLabel, $texts, $numbers, $notes, $indexed) {
    Ensure-List $name "GenericList" $description
    Set-TitleName $name $titleLabel
    foreach ($c in $texts)   { Ensure-Field $name $c "Text" }
    foreach ($c in $numbers) { Ensure-Field $name $c "Number" }
    foreach ($c in $notes)   { Ensure-Field $name $c "Note" }
    foreach ($c in $indexed) { Ensure-Field $name $c "Text" -Indexed }
    Ensure-Field $name "ClientRef" "Text" -Indexed
}

# ---------------------------------------------------------------------
Pause-Step "STEP 2 of 5 - Create the set-up lists (staff, clients, vessels, berths, laydowns, equipment, pricebook, settings)"
# Dates are stored as plain text YYYY-MM-DD, and date + time as YYYY-MM-DD HH:MM (no time-zone shift), like the other Hubs.

Ensure-AppList "${Prefix}Staff" "Who can use the RMC Wharf app and their role (Admin, Office, LoadMaster, Viewer); crew on timesheets" "Name" `
    @("Email","HubRole","RateCode","StaffStatus","Position","Crew") @() @() @()

Ensure-AppList "${Prefix}Clients" "Shipowners, charterers, agents and consignees - who is invoiced" "Name" `
    @("ClientType","Contact","Email","Phone","TIN") @("PaymentDays","DiscountPct") @("Address","Notes") @()

Ensure-AppList "${Prefix}Vessels" "Vessels that call at the wharf (mostly landing craft)" "Vessel name" `
    @("IMO","VesselType","PIClub","HullUnderwriter") @("LOA","Beam","GRT","DWT","BridgeToBow") @("Notes") @("OwnerRef")

Ensure-AppList "${Prefix}Berths" "Berthing points (wharf faces and the RORO ramp)" "Berth" `
    @("BerthType","Active") @("MaxLOA") @("Notes") @()

Ensure-AppList "${Prefix}Laydowns" "Laydown areas for containers and breakbulk" "Area" `
    @("AreaType","Active") @("AreaM2","CapacityTEU","CapacityRT") @("Notes") @()

Ensure-AppList "${Prefix}Equipment" "Cranes, forklifts and other equipment - RMC's own and subcontracted" "Equipment" `
    @("EquipType","Owner","Supplier","RateCode","Active","AssetId","DefectOpen","DefectAt","DefectBy","OutOfService","DefectPhoto","DefectFixedAt","DefectFixedBy") @() @("Notes","DefectFixNote") @()

# Pricebook: one row per charge code (Title = code). Rates exclude GST. Loaded by the app's "Import rates (CSV)".
Ensure-AppList "${Prefix}Rates" "Pricebook - rates and charges excluding GST (RMC Wharf app)" "Code" `
    @("Category","Description","Unit","Basis","Owner","Active") @("Rate","Cost","MarkupPct","SortOrder") @("Notes") @()

# A client's special rate (Rate) or discount (DiscountPct) on one pricebook code
Ensure-AppList "${Prefix}ClientRates" "Client special rates and discounts on pricebook items" "Client and code" `
    @("Code") @("Rate","DiscountPct") @("Notes") @("ForClient")

# Invoice details kept out of the public code: bank accounts, signatory, contact (Title = key, Value = text)
Ensure-AppList "${Prefix}Settings" "Invoice details: bank accounts, signatory, contact (RMC Wharf app)" "Key" `
    @() @() @("Value") @()

# ---------------------------------------------------------------------
Pause-Step "STEP 3 of 5 - Create the operations lists (calls, cargo, dockets, timesheets, provisions, ops log, operational report, invoices, activity)"

# Vessel calls: berth application -> allocation -> arrival / departure. Services and Extras are JSON.
Ensure-AppList "${Prefix}Calls" "Vessel calls - berth applications, berth and laydown allocation, arrival and departure" "Call no" `
    @("Applicant","ApplicantPhone","Purpose","CallStatus","ETA","ETD","ATA","ATD","LastPort","NextPort","DGOnBoard","ShoreCrane","VesselInvoiceRef","Voyage","VORClerk","VORRep","LoadFrom","CargoCutoff","BriefNote","CargoBillTo",
      "ApplicantPhoneAH","SecurityOfficer","SecurityPhone","SecurityLevel","GasFree","InertGas","InertGasOK","BerthSide","LineBoats","Pilot","MasterExempt",
      "BowThruster","SternThruster","OversizeCargo","BunkerSupplier","WaterSupplier","WasteType","EngineImmob","HotWorks","OtherServices","TermsAgreed") `
    @("LOA","DischargeTEU","LoadTEU","DischargeBB","LoadBB","DischargeFEU","LoadFEU","DischargeLiquidT","LoadLiquidT","Tugs") @("Services","Extras","Notes","Checklist") `
    @("VesselRef","OwnerRef","AgentRef","BerthRef","LaydownRef")

# Manifest lines: containers and breakbulk, with dimensions, consignee, laydown and dates on / off the wharf.
# MeasureRef, PhotoFile, Lat, Lng come from the RMC Cargo Measure phone app's CSV.
Ensure-AppList "${Prefix}Cargo" "Manifest lines - containers and breakbulk on each vessel call, and on the laydown" "Marks / container no" `
    @("Description","Direction","CargoKind","Size","Box","DG","Oversize","CargoState","Truck","DateIn","DateOut","Source","RecordRef","MeasuredAt","PhotoFile","Lat","Lng","GpsAccuracy","HandlingInvoiceRef","StorageBilledTo","NoHandling","DDNo","ReceivedBy","ReceivedAt","DDPhoto","ContType","OOG","TalliedAt","TalliedBy","ShortShipFrom","ShortShipRef","Fault") `
    @("Qty","LengthM","WidthM","HeightM","M3","Kg","RT","ReceivedQty") @("Notes","ReceivalNote") `
    @("CallRef","ConsigneeRef","LaydownRef","MeasureRef")

# Machinery dockets (RMC Daily Plant & Equipment Docket): start / stop on the load master's tablet, charged per 30 minutes
# less repair and breakdown hours; engine hours, fuel and checks as on the paper docket
Ensure-AppList "${Prefix}Dockets" "Machinery dockets - equipment start and stop times per vessel call" "Docket no" `
    @("RateCode","StartAt","EndAt","Standby","Operator","Activity","InvoiceRef","EnteredBy","Project","PreHireCheck","OffHireCheck","LashingCheck","PickUp","DeliveryTo","Location","CompletedBy","CheckedBy","Defect") `
    @("SupplierCost","Qty","EngineStart","EngineFinish","FuelLitres","RepairHours","BreakdownHours") @("Notes") `
    @("CallRef","EquipRef","BillToRef")

# Timesheets: crew clock on / off (labour by trade) and stevedoring gang shifts. CallRef blank = yard time.
Ensure-AppList "${Prefix}Timesheets" "Load master timesheets - crew hours and stevedoring shifts" "Name" `
    @("StaffName","RateCode","WorkDate","StartAt","EndAt","Standby","Billable","InvoiceRef","EnteredBy","Verified","VerifiedBy","VerifiedAt") @() @("Notes") `
    @("CallRef","BillToRef")

Ensure-AppList "${Prefix}Provisions" "Fresh water, bunker fuel and waste for each vessel call" "What" `
    @("Kind","RateCode","DeliveredAt","DocketNo","InvoiceRef","EnteredBy") @("Qty","SupplierCost") @("Notes") `
    @("CallRef","BillToRef")

# The vessel operations & cargo receivals log of the wharf operations report
Ensure-AppList "${Prefix}OpsLog" "Vessel operations and cargo receivals log (wharf operations report)" "Vessel / client" `
    @("Voyage","OperationType","OpsStatus") @("CompletionPct") @("Details") @("LogDate","CallRef","OperatorRef")

# Quotations and invoices (Kind = Quote / Invoice). Lines and the marked source rows are JSON.
# Vessel operational report: the clerk's timed entries for each call (toolbox, gear fitted, first / last lift,
# lunch, holds, restows, delays). A delay marked Chargeable = Yes is charged as stevedores on standby.
Ensure-AppList "${Prefix}CallEvents" "Vessel operational report - timed operations and delays for each vessel call" "Particulars" `
    @("Kind","EventAt","EndAt","Chargeable","RateCode","InvoiceRef","EnteredBy") @() @("Notes") @("CallRef","BillToRef")

Ensure-AppList "${Prefix}Invoices" "Quotations and tax invoices (RMC Wharf app)" "Number" `
    @("Kind","DocStatus","DocDate","DueDate","Period","Reference","Attention","PONumber","SESNumber","Heading","PreparedBy","IssuedAt","IssuedBy","PaidDate","PaidRef","FromQuote","XeroExported") `
    @("SubTotal","GST","Total") @("Lines","Sources","Notes") @("CallRef","BillToRef")

Ensure-AppList "${Prefix}Activity" "Activity log - berth applications, invoices, pricebook imports" "Action" `
    @("ActivityBy") @() @("Details") @("ActivityAt","CallRef")

Ensure-AppList "${Prefix}CargoMoves" "Cargo movements - scanned from the QR label: received, moved, loaded, released, damaged (who, when, where)" "Movement" `
    @("Move","MovedAt","MovedBy","FromLaydown","ToLaydown","Truck","Photo","Chargeable","RateCode","BillToRef","InvoiceRef") @("Qty") @("Notes") @("CargoRef","CallRef")

Ensure-AppList "${Prefix}Alerts" "In-app alerts - shown at the top of the app until cleared (who cleared it and when is kept)" "Alert" `
    @("Kind","Level","ForRoles","ForUser","Link","RaisedBy","RaisedAt","AckBy","AckAt") @() @("Body") @("CallRef","DedupKey")

# ---------------------------------------------------------------------
Pause-Step "STEP 4 of 5 - Create the library ${Prefix}Documents"
$DocLib = "${Prefix}Documents"
Ensure-List $DocLib "DocumentLibrary" "Berth applications, manifests, stow plans, cargo photos and signed dockets (RMC Wharf app)"
foreach ($c in "DocType","DocDate","OriginalName","UploadedBy","UploadedAt") { Ensure-Field $DocLib $c "Text" }
Ensure-Field $DocLib "DocDescription" "Note"
Ensure-Field $DocLib "CallRef" "Text" -Indexed
Ensure-Field $DocLib "ClientRef" "Text" -Indexed

# ---------------------------------------------------------------------
Pause-Step "STEP 5 of 5 - Create the SharePoint group '$OfficeGroup' (Edit rights) and add you"
$g = $null; try { $g = Get-PnPGroup -Identity $OfficeGroup -ErrorAction Stop } catch { $g = $null }
if ($g) { Skip "Group $OfficeGroup" }
else {
    New-PnPGroup -Title $OfficeGroup -Description "People who use the RMC Wharf app" | Out-Null
    Set-PnPGroupPermissions -Identity $OfficeGroup -AddRole "Edit" | Out-Null
    Ok "Group $OfficeGroup (Edit)"
}
Add-PnPGroupMember -Group $OfficeGroup -LoginName $Owner | Out-Null
Ok "Added $Owner to $OfficeGroup"

Write-Host ""
Write-Host "All done. Put these into shared/rmc-config.js (by pull request):" -ForegroundColor Cyan
Write-Host "  TENANT_ID: `"$TenantId`""
Write-Host "  SP_HOST:   `"$TenantName.sharepoint.com`""
Write-Host "  SITE_PATH: `"$SitePath`""
Write-Host ""
Write-Host "Add the other users to the group in the browser: site Settings (gear) > Site permissions >" -ForegroundColor Cyan
Write-Host "Advanced permissions settings > '$OfficeGroup' > New > Add users." -ForegroundColor Cyan
Write-Host "Then sign in to the app, add yourself under Staff as Admin, and import the rates on the Pricebook page." -ForegroundColor Cyan
