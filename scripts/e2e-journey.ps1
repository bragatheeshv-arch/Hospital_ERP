# End-to-end journey against the live dev stack (port 18081).
# reception -> patient -> appointment -> doctor -> consultation -> prescription
# -> pharmacist dispense -> billing invoice -> payment; lab request -> result -> release.
# Every step prints PASS/FAIL; the script continues past failures.
$ErrorActionPreference = "Continue"
$Base = "http://localhost:18081/api/v1"
$script:Results = @()

function Step($name, [scriptblock]$body) {
    try {
        $out = & $body
        $script:Results += "PASS  $name"
        return $out
    } catch {
        $msg = $_.Exception.Message
        if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $msg = $_.ErrorDetails.Message }
        $script:Results += "FAIL  $name :: $msg"
        return $null
    }
}

function Login($email) {
    $r = Invoke-RestMethod -Uri "$Base/auth/login" -Method Post -ContentType "application/json" `
        -Body (@{ email = $email; password = "DevPassw0rd!" } | ConvertTo-Json)
    return @{ Authorization = "Bearer $($r.data.accessToken)" }
}

function Post($path, $headers, $body) {
    return (Invoke-RestMethod -Uri "$Base$path" -Method Post -Headers $headers -ContentType "application/json" `
        -Body ($body | ConvertTo-Json -Depth 8))
}
function Get($path, $headers) { return (Invoke-RestMethod -Uri "$Base$path" -Headers $headers) }
function AsList($data) { if ($data -isnot [array] -and $null -ne $data.content) { return $data.content }; return $data }

$admin  = Step "login superadmin"      { Login "superadmin@mederp.dev" }
$recept = Step "login reception"       { Login "reception@mederp.dev" }
$doctor = Step "login doctor"          { Login "doctor@mederp.dev" }
$pharm  = Step "login pharmacist"      { Login "pharmacist@mederp.dev" }
$labmgr = Step "login labmanager"      { Login "labmanager@mederp.dev" }
$labtec = Step "login labtech"         { Login "labtech@mederp.dev" }
$acct   = Step "login accounts"        { Login "accounts@mederp.dev" }

$branches = Step "list accessible branches" { (Get "/branches/accessible" $admin).data }
$north = $branches | Where-Object { $_.code -eq "BR-NORTH" } | Select-Object -First 1
$branchId = $north.id
"branch BR-NORTH id = $branchId"

$doctors = Step "list doctors" { AsList (Get "/doctors?branchId=$branchId" $doctor).data }
$doctorId = ($doctors | Select-Object -First 1).id
"doctor id = $doctorId"

$patient = Step "create patient" {
    (Post "/patients" $recept @{
        branchId = $branchId; fullName = "E2E Journey Patient"
        gender = "MALE"; phone = "555-0199"
    }).data
}
$patientId = $patient.id
"patient id = $patientId number = $($patient.patientNumber)"

$tomorrow = (Get-Date).AddDays(1).ToString("yyyy-MM-dd")
$slotMin = (Get-Random -Minimum 0 -Maximum 16)*30
$slotBase = Get-Date -Hour 9 -Minute 0 -Second 0
$slotStart = $slotBase.AddMinutes($slotMin).ToString("HH:mm")
$slotEnd = $slotBase.AddMinutes($slotMin + 30).ToString("HH:mm")
$appt = Step "book appointment" {
    (Post "/appointments" $recept @{
        branchId = $branchId; patientId = $patientId; doctorId = $doctorId
        appointmentDate = $tomorrow; startTime = $slotStart; endTime = $slotEnd
        reason = "E2E journey check"
    }).data
}
$apptId = $appt.id
"appointment id = $apptId status = $($appt.status)"

Step "check-in appointment" { (Invoke-RestMethod -Uri "$Base/appointments/$apptId/status" -Method Patch -Headers $doctor -ContentType "application/json" -Body (@{ status = "CONFIRMED" } | ConvertTo-Json)).data | Out-Null; (Invoke-RestMethod -Uri "$Base/appointments/$apptId/status" -Method Patch -Headers $doctor -ContentType "application/json" -Body (@{ status = "CHECKED_IN" } | ConvertTo-Json)).data } | Out-Null

$consult = Step "create consultation" {
    (Post "/consultations" $doctor @{
        branchId = $branchId; patientId = $patientId; appointmentId = $apptId
        symptoms = "E2E journey symptoms"; clinicalNotes = "E2E journey notes"
        diagnoses = @(@{ description = "E2E diagnosis"; primary = $true })
    }).data
}
$consultId = $consult.id
"consultation id = $consultId"

Step "finalize consultation" { (Post "/consultations/$consultId/finalize" $doctor @{}).data } | Out-Null

$rx = Step "create prescription" {
    (Post "/consultations/$consultId/prescriptions" $doctor @{
        items = @(@{
            medicineName = "Paracetamol"; dosage = "500mg"; frequency = "BID"
            durationDays = 5; quantity = 10; instructions = "after food"
        })
    }).data
}
$rxId = $rx.id
"prescription id = $rxId"

Step "issue prescription" { (Post "/prescriptions/$rxId/issue" $doctor @{}).data } | Out-Null

$meds = Step "find Paracetamol" { AsList (Get "/pharmacy/medicines?search=Paracetamol" $pharm).data }
$med = $meds | Select-Object -First 1
$batches = Step "list batches" { AsList (Get "/pharmacy/medicines/$($med.id)/batches" $pharm).data }
$batch = $batches | Where-Object { $_.quantityOnHand -gt 5 } | Select-Object -First 1
"medicine id = $($med.id) batch id = $($batch.id) qty = $($batch.quantityOnHand)"

$disp = Step "dispense" {
    (Post "/pharmacy/dispensings" $pharm @{
        branchId = $branchId; prescriptionId = $rxId; patientId = $patientId
        items = @(@{ medicineId = $med.id; batchId = $batch.id; quantity = 2 })
    }).data
}
"dispensing id = $($disp.id) total = $($disp.totalAmount)"

$inv = Step "create invoice" {
    (Post "/billing/invoices" $acct @{
        branchId = $branchId; patientId = $patientId
        items = @(@{
            itemType = "CONSULTATION"; description = "E2E consultation fee"
            quantity = 1; unitPrice = 500
        })
    }).data
}
$invId = $inv.id
"invoice id = $invId number = $($inv.invoiceNumber) total = $($inv.totalAmount)"

$pay = Step "record payment" {
    (Post "/billing/payments" $acct @{
        invoiceId = $invId; amount = 500; method = "CASH"; notes = "E2E journey payment"
    }).data
}
"payment receipt = $($pay.receiptNumber)"

$tests = Step "list lab tests" { AsList (Get "/lab/tests?branchId=$branchId" $labtec).data }
$testId = ($tests | Select-Object -First 1).id
$lab = Step "create lab request" {
    (Post "/lab/requests" $labtec @{
        branchId = $branchId; patientId = $patientId; doctorId = $doctorId; testIds = @($testId)
    }).data
}
$labId = $lab.id
"lab request id = $labId number = $($lab.requestNumber)"

$labtechUser = Step "lookup lab technician user" { AsList (Get "/users?search=labtech@mederp.dev&page=0&size=5" $admin).data | Select-Object -First 1 }
Step "assign lab technician" { (Post "/lab/requests/$labId/assign" $labmgr @{ technicianId = $labtechUser.id }).data } | Out-Null
Step "collect sample"  { (Post "/lab/requests/$labId/collect-sample" $labtec @{}).data } | Out-Null
$labNow = Step "get lab request" { (Get "/lab/requests/$labId" $labtec).data }
$itemId = ($labNow.items | Select-Object -First 1).id
Step "enter results"   { (Invoke-RestMethod -Uri "$Base/lab/requests/$labId/results" -Method Put -Headers $labtec -ContentType "application/json" -Body (@{ items = @(@{ itemId = $itemId; resultValue = "5.4"; resultUnit = "mmol/L"; flag = "NORMAL" }) } | ConvertTo-Json -Depth 5)).data } | Out-Null
Step "complete lab"    { (Post "/lab/requests/$labId/complete" $labtec @{}).data } | Out-Null
Step "verify lab"      { (Post "/lab/requests/$labId/verify" $labmgr @{}).data } | Out-Null
$rel = Step "release lab" { (Post "/lab/requests/$labId/release" $labmgr @{}).data }
"lab final status = $($rel.status)"

Step "branch isolation: reception reads other-branch patient list" {
    $other = $branches | Where-Object { $_.code -eq "BR-EAST" } | Select-Object -First 1
    try {
        $res = Get "/patients?branchId=$($other.id)" $recept
        if ($res.data.totalElements -gt 0) { throw "cross-branch patient leak: $($res.data.totalElements) rows" }
        throw "expected 403 but got 200 with 0 rows (ambiguous)"
    } catch {
        if ($_.Exception.Message -match "403|Forbidden" -or $_.ErrorDetails.Message -match "BRANCH_ACCESS_DENIED|403") {
            "blocked-ok (403)"
        } else { throw }
    }
} | Out-Null

"`n===== E2E JOURNEY RESULTS ====="
$script:Results | ForEach-Object { $_ }
$passed = ($script:Results | Where-Object { $_ -like "PASS*" }).Count
"TOTAL: $passed/$(($script:Results).Count) passed"
