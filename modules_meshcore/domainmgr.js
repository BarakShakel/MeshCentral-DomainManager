"use strict";

var mesh;
var child_process = require('child_process');

function consoleaction(args, rights, sessionid, parent) {
    mesh = parent;
    var reqId = args.reqId || '';

    if (process.platform !== 'win32') {
        var errAct = (args.method === 'getStatus') ? 'statusResult' : 'opResult';
        sendResponse(errAct, reqId, { error: 'Windows OS only.' });
        return;
    }

    if (args.method === 'getStatus') {
        getStatus(reqId);
    } else if (args.method === 'runDomainOp') {
        runDomainOp(args, reqId);
    }
}

function psEscape(str) {
    return String(str || '').replace(/'/g, "''");
}

function runPowerShell(psScript, callback) {
    try {
        var psExe = process.env['windir'] + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
        var child = child_process.execFile(
            psExe,
            ['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', '-']
        );

        var stdout = '';
        var stderr = '';
        var finished = false;

        var timer = setTimeout(function () {
            if (finished) return;
            finished = true;
            try { child.kill(); } catch (e) {}
            callback(stdout.trim(), 'PowerShell timeout. ' + stderr.trim());
        }, 75000);

        child.stdout.on('data', function (chunk) { stdout += chunk.toString(); });
        child.stderr.on('data', function (chunk) { stderr += chunk.toString(); });
        child.on('exit', function () {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            callback(stdout.trim(), stderr.trim());
        });

        var payload = '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\r\n& {\r\n' + psScript + '\r\n}\r\n\r\nexit\r\n';
        child.stdin.write(payload);
    } catch (e) {
        callback('', 'Exec error: ' + e.message);
    }
}

function getStatus(reqId) {
    var ps = [
        "$ErrorActionPreference = 'SilentlyContinue'",
        "$cs = Get-CimInstance Win32_ComputerSystem",
        "$part = [bool]$cs.PartOfDomain",
        "$dom = if ($part) { $cs.Domain } else { $cs.Workgroup }",
        "$dns = (Get-CimInstance Win32_NetworkAdapterConfiguration -Filter 'IPEnabled=True' | Where-Object { $_.DNSDomain } | Select-Object -First 1).DNSDomain",
        "$trust = $false",
        "if ($part) {",
        "  try { $trust = [bool](Test-ComputerSecureChannel -ErrorAction Stop) } catch { $trust = $false }",
        "}",
        "$out = [PSCustomObject]@{ computerName = $env:COMPUTERNAME; partOfDomain = $part; domainOrWorkgroup = $dom; dnsSuffix = $(if ($dns) { $dns } else { '' }); trustOk = $trust }",
        "$json = $out | ConvertTo-Json -Compress",
        "Write-Output ('###JSON_START###' + $json + '###JSON_END###')"
    ].join("\r\n");

    runPowerShell(ps, function (stdout, stderr) {
        var parsed = null;
        var parseErr = null;
        try {
            var sIdx = stdout.indexOf('###JSON_START###');
            var eIdx = stdout.indexOf('###JSON_END###');
            var jsonStr = (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx)
                ? stdout.substring(sIdx + 16, eIdx).trim()
                : stdout.trim();
            parsed = JSON.parse(jsonStr);
        } catch (e) {
            parseErr = e;
        }

        if (parseErr) {
            sendResponse('statusResult', reqId, { error: 'Failed to query domain status. ' + (stderr || parseErr.message) });
        } else {
            sendResponse('statusResult', reqId, { data: parsed });
        }
    });
}

function runDomainOp(args, reqId) {
    var op = args.op;
    var domain = psEscape(args.domain);
    var ouPath = psEscape(args.ouPath);
    var newName = psEscape(args.newName);
    var doReboot = !!args.reboot;
    var rawUser = String(args.username || '').trim();
    if (rawUser.indexOf('\\') === -1 && rawUser.indexOf('@') === -1 && args.domain) {
        rawUser = args.domain + '\\' + rawUser;
    }
    var user = psEscape(rawUser);
    var pass = psEscape(args.password);

    var ps = '';

    if (op === 'repair') {
        ps = [
            "$ErrorActionPreference = 'Stop'",
            "try {",
            "  $cs = Get-CimInstance Win32_ComputerSystem",
            "  if (-not $cs.PartOfDomain) { throw 'This computer is currently in a Workgroup, not a Domain. Use Join Domain instead.' }",
            "  $sec = ConvertTo-SecureString '" + pass + "' -AsPlainText -Force",
            "  $cred = New-Object System.Management.Automation.PSCredential('" + user + "', $sec)",
            "  $ok = Test-ComputerSecureChannel -Repair -Credential $cred -ErrorAction Stop",
            "  if ($ok) {",
            "    Write-Output 'OK:Domain trust channel repaired successfully (no reboot required).'",
            "  } else {",
            "    Write-Output 'ERR:Trust repair returned false. Verify DC connectivity or perform Unjoin + Join.'",
            "  }",
            "} catch {",
            "  Write-Output ('ERR:' + $_.Exception.Message)",
            "}"
        ].join("\r\n");
    } else if (op === 'unjoin') {
        ps = [
            "$ErrorActionPreference = 'Stop'",
            "try {",
            "  $cs = Get-CimInstance Win32_ComputerSystem",
            "  if (-not $cs.PartOfDomain) { throw 'Computer is already in a Workgroup.' }",
            "  $sec = ConvertTo-SecureString '" + pass + "' -AsPlainText -Force",
            "  $cred = New-Object System.Management.Automation.PSCredential('" + user + "', $sec)",
            "  Remove-Computer -UnjoinDomainCredential $cred -WorkgroupName 'WORKGROUP' -Force -WarningAction SilentlyContinue -ErrorAction Stop",
            doReboot
                ? "  Start-Process -FilePath 'shutdown.exe' -ArgumentList '/r /t 5 /c \"MeshCentral: Unjoined from domain, restarting...\"' -NoNewWindow\r\n  Write-Output 'OK:Computer unjoined to WORKGROUP. Restarting in 5 seconds...'"
                : "  Write-Output 'OK:Computer unjoined to WORKGROUP (No reboot performed; reboot required before re-joining).'",
            "} catch {",
            "  Write-Output ('ERR:' + $_.Exception.Message)",
            "}"
        ].join("\r\n");
    } else if (op === 'join') {
        ps = [
            "$ErrorActionPreference = 'Stop'",
            "try {",
            "  $dom = '" + domain + "'",
            "  $ou = '" + ouPath + "'",
            "  $newName = '" + newName + "'",
            "  $u = '" + user + "'",
            "  $p = '" + pass + "'",
            "  $targetComp = if ($newName -ne '') { $newName } else { $env:COMPUTERNAME }",
            "  $sec = ConvertTo-SecureString $p -AsPlainText -Force",
            "  $cred = New-Object System.Management.Automation.PSCredential($u, $sec)",
            "",
            "  $params = @{ DomainName = $dom; Credential = $cred; Force = $true; WarningAction = 'SilentlyContinue'; ErrorAction = 'Stop' }",
            "  if ($ou -ne '') { $params['OUPath'] = $ou }",
            "  if ($newName -ne '' -and $newName.ToLower() -ne $env:COMPUTERNAME.ToLower()) { $params['NewName'] = $newName }",
            "",
            "  try {",
            "    Add-Computer @params",
            "  } catch {",
            "    $errMsg = $_.Exception.Message",
            "    if ($errMsg -match 'blocked by security policy' -or $errMsg -match 'already exists' -or $errMsg -match '2224') {",
            "      $shortUser = $u",
            "      if ($shortUser.Contains('\\')) { $parts = $shortUser.Split('\\'); $shortUser = $parts[$parts.Length - 1] }",
            "      elseif ($shortUser.Contains('@')) { $parts = $shortUser.Split('@'); $shortUser = $parts[0] }",
            "",
            "      $candidates = @( ($dom + '\\' + $shortUser), ($shortUser + '@' + $dom), $u, $shortUser )",
            "      $res = $null",
            "      $workingUser = $null",
            "      $lastLdapErr = ''",
            "      $ldapServer = $dom",
            "",
            "      foreach ($cand in $candidates) {",
            "        try {",
            "          try {",
            "            $dse = New-Object System.DirectoryServices.DirectoryEntry(('LDAP://' + $dom + '/RootDSE'), $cand, $p)",
            "            $dh = $dse.psbase.Properties['dnsHostName'].Value",
            "            if ($dh) { $ldapServer = [string]$dh }",
            "          } catch {}",
            "          $rootEntry = New-Object System.DirectoryServices.DirectoryEntry(('LDAP://' + $ldapServer), $cand, $p)",
            "          $searcher = New-Object System.DirectoryServices.DirectorySearcher($rootEntry)",
            "          $searcher.Filter = '(&(objectCategory=computer)(|(cn=' + $targetComp + ')(sAMAccountName=' + $targetComp + '$)))'",
            "          $res = $searcher.FindOne()",
            "          $workingUser = $cand",
            "          break",
            "        } catch {",
            "          $lastLdapErr = $_.Exception.Message",
            "        }",
            "      }",
            "",
            "      if ($null -eq $workingUser) { throw ('LDAP bind failed while clearing existing AD computer account: ' + $lastLdapErr) }",
            "      if ($null -eq $res) { throw ('AD blocked account reuse, and computer object ' + $targetComp + ' was not found in AD.') }",
            "",
            "      $compPath = [string]$res.Path",
            "      $compDN = ''",
            "      if ($compPath -match '^LDAP://[^/]+/(.+)$') { $compDN = $Matches[1] }",
            "      $origParentDN = ''",
            "      $commaIdx = $compDN.IndexOf(',')",
            "      if ($commaIdx -gt 0) { $origParentDN = $compDN.Substring($commaIdx + 1) }",
            "",
            "      $compEntry = New-Object System.DirectoryServices.DirectoryEntry($compPath, $workingUser, $p)",
            "      try {",
            "        $compEntry.psbase.DeleteTree()",
            "      } catch {",
            "        if ($origParentDN -ne '') {",
            "          $parentEntry = New-Object System.DirectoryServices.DirectoryEntry(('LDAP://' + $ldapServer + '/' + $origParentDN), $workingUser, $p)",
            "          $parentEntry.psbase.Children.Remove($compEntry)",
            "          $parentEntry.psbase.CommitChanges()",
            "        } else {",
            "          throw $_",
            "        }",
            "      }",
            "      Start-Sleep -Seconds 2",
            "",
            "      if ($ou -eq '' -and $origParentDN -ne '' -and -not $origParentDN.StartsWith('CN=Computers,', [System.StringComparison]::OrdinalIgnoreCase)) {",
            "        $params['OUPath'] = $origParentDN",
            "      }",
            "",
            "      $workCred = New-Object System.Management.Automation.PSCredential($workingUser, $sec)",
            "      $params['Credential'] = $workCred",
            "      if ($ldapServer -ne $dom) {",
            "        try {",
            "          $params['DomainName'] = ($dom + '\\' + $ldapServer)",
            "          Add-Computer @params",
            "        } catch {",
            "          $params['DomainName'] = $dom",
            "          Start-Sleep -Seconds 3",
            "          Add-Computer @params",
            "        }",
            "      } else {",
            "        Add-Computer @params",
            "      }",
            "    } else {",
            "      throw $_",
            "    }",
            "  }",
            doReboot
                ? "  Start-Process -FilePath 'shutdown.exe' -ArgumentList '/r /t 5 /c \"MeshCentral: Joined domain, restarting...\"' -NoNewWindow\r\n  Write-Output ('OK:Successfully joined ' + $dom + '. Restarting endpoint in 5 seconds...')"
                : "  Write-Output ('OK:Successfully joined ' + $dom + ' (No reboot performed; changes take effect after restart).')",
            "} catch {",
            "  Write-Output ('ERR:' + $_.Exception.Message)",
            "}"
        ].join("\r\n");
    } else {
        sendResponse('opResult', reqId, { error: 'Unknown domain operation.' });
        return;
    }

    runPowerShell(ps, function (stdout, stderr) {
        var okIdx = stdout.indexOf('OK:');
        var errIdx = stdout.indexOf('ERR:');
        if (okIdx !== -1) {
            sendResponse('opResult', reqId, { message: stdout.substring(okIdx + 3).trim().split('\n')[0].trim() });
        } else if (errIdx !== -1) {
            sendResponse('opResult', reqId, { error: stdout.substring(errIdx + 4).trim().split('\n')[0].trim() });
        } else {
            sendResponse('opResult', reqId, { error: stderr || stdout || 'Unexpected error running domain operation.' });
        }
    });
}

function sendResponse(actionName, reqId, payload) {
    payload.action = 'plugin';
    payload.plugin = 'domainmgr';
    payload.pluginaction = actionName;
    payload.reqId = reqId;
    mesh.SendCommand(payload);
}

module.exports = { consoleaction: consoleaction };
