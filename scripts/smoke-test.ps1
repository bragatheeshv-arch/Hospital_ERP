<#
.SYNOPSIS
    Smoke-tests a RUNNING Medical ERP backend. Does not start or stop any server.

.DESCRIPTION
    Exercises the seeded dev accounts end to end:
      1. GET  /actuator/health                        -> 200, status UP
      2. POST /api/v1/auth/login (superadmin)         -> 200 envelope + access token
      3. GET  /api/v1/auth/me (superadmin token)      -> seeded email, SUPER_ADMIN role
      4. GET  /api/v1/branches/accessible (superadmin)-> BR-NORTH, BR-EAST, BR-WEST
      5. POST /api/v1/auth/login (branchadmin)        -> 200 envelope + access token
      6. GET  /api/v1/branches/accessible (branchadmin) -> only BR-NORTH; BR-EAST/BR-WEST excluded
      7. POST /api/v1/auth/login (wrong password)     -> 401 INVALID_CREDENTIALS envelope

    Requires the dev seed (superadmin@mederp.dev, branchadmin@mederp.dev) and the
    shared seed password (app.seed.default-password, default 'DevPassw0rd!').
    The single wrong-password attempt in step 7 stays below the 5-attempt login
    lockout, so it cannot lock the superadmin account.

    Built only on Invoke-RestMethod (works on Windows PowerShell 5.1 and PowerShell 7+).
    Prints one PASS/FAIL line per check and exits non-zero if any check failed.

.PARAMETER BaseUrl
    Backend base URL. Default: http://localhost:8080

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\smoke-test.ps1
    .\scripts\smoke-test.ps1 -BaseUrl http://localhost:8080
#>
[CmdletBinding()]
param(
    [string]$BaseUrl = 'http://localhost:8080',
    [string]$SuperAdminEmail = 'superadmin@mederp.dev',
    [string]$BranchAdminEmail = 'branchadmin@mederp.dev',
    [string]$Password = 'DevPassw0rd!'
)

$script:Passed = 0
$script:Failed = 0

function Write-Result {
    param(
        [bool]$Ok,
        [Parameter(Mandatory = $true)][string]$Name,
        [string]$Detail = ''
    )
    if ($Ok) {
        $script:Passed++
        if ($Detail) { Write-Host "PASS: $Name - $Detail" } else { Write-Host "PASS: $Name" }
    } else {
        $script:Failed++
        if ($Detail) { Write-Host "FAIL: $Name - $Detail" } else { Write-Host "FAIL: $Name" }
    }
}

# Invoke-RestMethod wrapper: never throws. Returns the HTTP status code plus the
# parsed JSON body (success path) or the parsed error envelope (non-2xx path).
# ErrorDetails carries the body on PowerShell 7; on 5.1 the response stream is read.
function Invoke-Api {
    param(
        [Parameter(Mandatory = $true)][string]$Method,
        [Parameter(Mandatory = $true)][string]$Uri,
        [hashtable]$Headers,
        $Payload
    )

    $params = @{
        Method       = $Method
        Uri          = $Uri
        ErrorAction  = 'Stop'
        TimeoutSec   = 30
    }
    if ($Headers) { $params.Headers = $Headers }
    if ($null -ne $Payload) {
        $params.ContentType = 'application/json'
        $params.Body = ($Payload | ConvertTo-Json -Compress)
    }
    if ($PSVersionTable.PSVersion.Major -lt 6) { $params.UseBasicParsing = $true }

    try {
        $result = Invoke-RestMethod @params
        return [PSCustomObject]@{ StatusCode = 200; Body = $result; RawBody = $null }
    } catch {
        $statusCode = 0
        $rawBody = $null
        if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
            $rawBody = [string]$_.ErrorDetails.Message
        }
        $response = $null
        try { $response = $_.Exception.Response } catch { $response = $null }
        if ($null -ne $response) {
            try { $statusCode = [int]$response.StatusCode } catch { $statusCode = 0 }
            if (-not $rawBody) {
                try {
                    $stream = $response.GetResponseStream()
                    if ($stream) {
                        $reader = New-Object System.IO.StreamReader($stream)
                        $rawBody = $reader.ReadToEnd()
                        $reader.Dispose()
                    }
                } catch { $rawBody = $null }
            }
        }
        $parsed = $null
        if ($rawBody) {
            try { $parsed = $rawBody | ConvertFrom-Json } catch { $parsed = $null }
        }
        return [PSCustomObject]@{ StatusCode = $statusCode; Body = $parsed; RawBody = $rawBody }
    }
}

function BearerHeaders {
    param([string]$Token)
    if ([string]::IsNullOrWhiteSpace($Token)) { return @{} }
    return @{ Authorization = "Bearer $Token" }
}

function Invoke-Login {
    param([string]$Email, [string]$LoginPassword)
    return Invoke-Api -Method Post -Uri "$BaseUrl/api/v1/auth/login" `
        -Payload @{ email = $Email; password = $LoginPassword }
}

$BaseUrl = $BaseUrl.TrimEnd('/')
Write-Host "Smoke testing backend at $BaseUrl"

# 1. Health -------------------------------------------------------------------
$health = Invoke-Api -Method Get -Uri "$BaseUrl/actuator/health"
$healthStatus = if ($health.Body) { $health.Body.status } else { $null }
Write-Result (($health.StatusCode -eq 200) -and ($healthStatus -eq 'UP')) `
    'GET /actuator/health' "status=$($health.StatusCode) health=$healthStatus"

# 2. Superadmin login ----------------------------------------------------------
$superLogin = Invoke-Login -Email $SuperAdminEmail -LoginPassword $Password
$superToken = $null
if ($superLogin.Body -and $superLogin.Body.data) { $superToken = $superLogin.Body.data.accessToken }
Write-Result (($superLogin.StatusCode -eq 200) -and ($superLogin.Body.success -eq $true) -and
              (-not [string]::IsNullOrWhiteSpace($superToken))) `
    "POST /api/v1/auth/login ($SuperAdminEmail)" "status=$($superLogin.StatusCode)"

# 3. Superadmin /me ------------------------------------------------------------
if ($superToken) {
    $me = Invoke-Api -Method Get -Uri "$BaseUrl/api/v1/auth/me" -Headers (BearerHeaders $superToken)
    $meEmail = if ($me.Body -and $me.Body.data) { $me.Body.data.email } else { $null }
    $meRoles = @()
    if ($me.Body -and $me.Body.data) { $meRoles = @($me.Body.data.roles) }
    Write-Result (($me.StatusCode -eq 200) -and ($me.Body.success -eq $true) -and
                  ($meEmail -eq $SuperAdminEmail) -and ($meRoles -contains 'SUPER_ADMIN')) `
        'GET /api/v1/auth/me (superadmin)' "email=$meEmail roles=$($meRoles -join ',')"
} else {
    Write-Result $false 'GET /api/v1/auth/me (superadmin)' 'skipped: no superadmin token from login'
}

# 4. Superadmin accessible branches (all seeded branches) ----------------------
$superCodes = @()
if ($superToken) {
    $superBranches = Invoke-Api -Method Get -Uri "$BaseUrl/api/v1/branches/accessible" `
        -Headers (BearerHeaders $superToken)
    if ($superBranches.Body -and $superBranches.Body.data) {
        $superCodes = @($superBranches.Body.data | ForEach-Object { $_.code } | Where-Object { $_ })
    }
    Write-Result (($superBranches.StatusCode -eq 200) -and ($superBranches.Body.success -eq $true) -and
                  ($superCodes -contains 'BR-NORTH') -and ($superCodes -contains 'BR-EAST') -and
                  ($superCodes -contains 'BR-WEST')) `
        'GET /api/v1/branches/accessible (superadmin sees all seed branches)' `
        "status=$($superBranches.StatusCode) codes=$($superCodes -join ',')"
} else {
    Write-Result $false 'GET /api/v1/branches/accessible (superadmin)' 'skipped: no superadmin token from login'
}

# 5. Branch-admin login --------------------------------------------------------
$branchLogin = Invoke-Login -Email $BranchAdminEmail -LoginPassword $Password
$branchToken = $null
if ($branchLogin.Body -and $branchLogin.Body.data) { $branchToken = $branchLogin.Body.data.accessToken }
Write-Result (($branchLogin.StatusCode -eq 200) -and ($branchLogin.Body.success -eq $true) -and
              (-not [string]::IsNullOrWhiteSpace($branchToken))) `
    "POST /api/v1/auth/login ($BranchAdminEmail)" "status=$($branchLogin.StatusCode)"

# 6. Branch-admin accessible branches: BR-NORTH only, others excluded ----------
if ($branchToken) {
    $branchBranches = Invoke-Api -Method Get -Uri "$BaseUrl/api/v1/branches/accessible" `
        -Headers (BearerHeaders $branchToken)
    $branchCodes = @()
    if ($branchBranches.Body -and $branchBranches.Body.data) {
        $branchCodes = @($branchBranches.Body.data | ForEach-Object { $_.code } | Where-Object { $_ })
    }
    $onlyNorth = ($branchCodes.Count -eq 1) -and ($branchCodes[0] -eq 'BR-NORTH')
    $excludesOthers = ($branchCodes -notcontains 'BR-EAST') -and ($branchCodes -notcontains 'BR-WEST')
    Write-Result (($branchBranches.StatusCode -eq 200) -and ($branchBranches.Body.success -eq $true) -and
                  $onlyNorth -and $excludesOthers) `
        'GET /api/v1/branches/accessible (branchadmin restricted to BR-NORTH, excludes BR-EAST/BR-WEST)' `
        "status=$($branchBranches.StatusCode) codes=$($branchCodes -join ',')"

    if ($superCodes.Count -gt 0) {
        $outsideSuper = @($branchCodes | Where-Object { $superCodes -notcontains $_ })
        Write-Result ($outsideSuper.Count -eq 0) `
            'branchadmin branches are a subset of superadmin branches' `
            "branchadmin=[$($branchCodes -join ',')] superadmin=[$($superCodes -join ',')]"
    }
} else {
    Write-Result $false 'GET /api/v1/branches/accessible (branchadmin)' 'skipped: no branchadmin token from login'
}

# 7. Negative: wrong password -> 401 envelope ----------------------------------
$badLogin = Invoke-Login -Email $SuperAdminEmail -LoginPassword 'WrongPassw0rd!'
$badCode = if ($badLogin.Body -and $badLogin.Body.error) { $badLogin.Body.error.code } else { $null }
Write-Result (($badLogin.StatusCode -eq 401) -and ($badLogin.Body.success -eq $false) -and
              ($badCode -eq 'INVALID_CREDENTIALS')) `
    'POST /api/v1/auth/login wrong password returns 401 envelope' `
    "status=$($badLogin.StatusCode) code=$badCode"

# Summary ----------------------------------------------------------------------
Write-Host ''
Write-Host "SMOKE SUMMARY: $script:Passed passed, $script:Failed failed (base: $BaseUrl)"
if ($script:Failed -gt 0) { exit 1 } else { exit 0 }
