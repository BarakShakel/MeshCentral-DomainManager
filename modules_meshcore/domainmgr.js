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
        }, 60000);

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
            "  # Temporarily disable strict Netjoin hard-block (KB5020276) during authorized admin re-join if different admin account created the AD object",
            "  $regPath = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa'",
            "  $hadNetJoinReg = $false",
            "  $oldNetJoinVal = $null",
            "  try {",
            "    $prop = Get-ItemProperty -Path $regPath -Name 'NetJoinLegacyAccountReuse' -ErrorAction SilentlyContinue",
            "    if ($null -ne $prop) { $hadNetJoinReg = $true; $oldNetJoinVal = $prop.NetJoinLegacyAccountReuse }",
            "    Set-ItemProperty -Path $regPath -Name 'NetJoinLegacyAccountReuse' -Value 1 -Type DWord -Force",
            "  } catch {}",
            "",
            "  try {",
            "    $params = @{ DomainName = $dom; Credential = $cred; Force = $true; WarningAction = 'SilentlyContinue'; ErrorAction = 'Stop' }",
            "    if ($ou -ne '') { $params['OUPath'] = $ou }",
            "    if ($newName -ne '' -and $newName.ToLower() -ne $env:COMPUTERNAME.ToLower()) { $params['NewName'] = $newName }",
            "    try {",
            "      Add-Computer @params",
            "    } catch {",
            "      # If account already exists in another OU in AD, retry automatically without OUPath to bind to existing AD object",
            "      if ($ou -ne '' -and ($_.Exception.Message -match 'already exists' -or $_.Exception.Message -match '2224')) {",
            "        $params.Remove('OUPath')",
            "        Add-Computer @params",
            "      } else {",
            "        throw $_",
            "      }",
            "    }",
            "  } finally {",
            "    try {",
            "      if ($hadNetJoinReg) {",
            "        Set-ItemProperty -Path $regPath -Name 'NetJoinLegacyAccountReuse' -Value $oldNetJoinVal -Type DWord -Force",
            "      } else {",
            "        Remove-ItemProperty -Path $regPath -Name 'NetJoinLegacyAccountReuse' -ErrorAction SilentlyContinue",
            "      }",
            "    } catch {}",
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
