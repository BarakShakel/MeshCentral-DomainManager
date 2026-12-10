"use strict";

module.exports.domainmgr = function (parent) {
    var obj = {};
    obj.parent = parent;
    obj.meshServer = parent.parent;
    var pendingRequests = {};

    obj.exports = [
        'onDeviceRefreshEnd',
        'registerPluginTab',
        'refreshStatus',
        'onActionChange',
        'onOuSelectChange',
        'executeDomainAction',
        'onStatusData',
        'onActionResult',
        'esc',
        'getPresets'
    ];

    obj.server_startup = function () {
        console.log('Domain Manager plugin v1.0.2 loaded on server.');
    };

    // ==========================================
    // Optional Organization Presets (Editable)
    // ==========================================
    obj.getPresets = function () {
        return {
            domains: [], // Leave empty to auto-detect from endpoint DNS/Domain
            ous: [
                { label: 'Keep Existing OU / Default Computers Container', path: '' },
                { label: 'Custom OU Path (Enter Manually)...', path: '__CUSTOM__' }
            ]
        };
    };

    // ==========================================
    // Part 1: Client-Side Code (Web UI)
    // ==========================================

    obj.registerPluginTab = function () {
        return {
            tabId: 'pluginDomainMgr',
            tabTitle: 'Domain'
        };
    };

    obj.onDeviceRefreshEnd = function () {
        if (typeof pluginHandler !== 'undefined' && pluginHandler.registerPluginTab) {
            pluginHandler.registerPluginTab({
                tabTitle: 'Domain',
                tabId: 'pluginDomainMgr'
            });
        }

        var container = document.getElementById('pluginDomainMgr');
        if (!container) return;

        container.style.overflowY = 'auto';
        container.style.maxHeight = 'calc(100vh - 150px)';

        var nodeId = (typeof currentNode !== 'undefined' && currentNode) ? currentNode._id : '';
        if (document.getElementById('dmActionSelect') && container.getAttribute('data-nodeid') === nodeId) {
            return;
        }
        container.setAttribute('data-nodeid', nodeId);

        var presets = pluginHandler.domainmgr.getPresets();
        var isDark = document.body.classList.contains('dark-mode');
        var cardBg = isDark ? 'rgba(255,255,255,0.05)' : '#f8f9fa';
        var borderColor = isDark ? '#444' : '#ddd';
        var inputBg = isDark ? '#2a2a2a' : '#ffffff';
        var textColor = isDark ? '#eee' : '#333';

        var domainOpts = '';
        for (var i = 0; i < presets.domains.length; i++) {
            domainOpts += '<option value="' + pluginHandler.domainmgr.esc(presets.domains[i]) + '">';
        }

        var ouOpts = '';
        for (var j = 0; j < presets.ous.length; j++) {
            ouOpts += '<option value="' + pluginHandler.domainmgr.esc(presets.ous[j].path) + '">' + pluginHandler.domainmgr.esc(presets.ous[j].label) + '</option>';
        }

        var defaultDom = (presets.domains.length > 0) ? presets.domains[0] : '';
        var inputStyle = 'width:100%; box-sizing:border-box; padding:8px 10px; border:1px solid ' + borderColor + '; border-radius:4px; background:' + inputBg + '; color:' + textColor + ';';
        var stopKeys = 'onkeypress="event.stopPropagation();" onkeyup="event.stopPropagation();" onkeydown="event.stopPropagation();"';

        container.innerHTML =
            '<div style="padding:15px; padding-bottom:40px; font-family:Arial, sans-serif; color:' + textColor + '; max-width:780px;">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;">' +
                    '<div style="display:flex; align-items:center; gap:10px;">' +
                        '<h3 style="margin:0;">Domain Manager</h3>' +
                        '<span style="background:#6c757d; color:white; padding:2px 8px; border-radius:10px; font-size:11px;">v1.0.2</span>' +
                    '</div>' +
                    '<button type="button" onclick="pluginHandler.domainmgr.refreshStatus()" style="background:#007bff; color:white; border:none; padding:8px 16px; border-radius:4px; cursor:pointer; font-weight:bold;">Refresh Status</button>' +
                '</div>' +

                '<div id="dmStatusCard" style="background:' + cardBg + '; border:1px solid ' + borderColor + '; border-radius:6px; padding:15px; margin-bottom:20px;">' +
                    '<div style="opacity:0.75;">Checking domain membership and trust status...</div>' +
                '</div>' +

                '<div style="background:' + cardBg + '; border:1px solid ' + borderColor + '; border-radius:6px; padding:18px;">' +
                    '<h4 style="margin-top:0; margin-bottom:14px;">Perform Domain Operation</h4>' +

                    '<div style="display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-bottom:14px;">' +
                        '<div>' +
                            '<label style="display:block; font-size:12px; font-weight:bold; margin-bottom:5px;">1. Select Action</label>' +
                            '<select id="dmActionSelect" onchange="pluginHandler.domainmgr.onActionChange()" style="' + inputStyle + '">' +
                                '<option value="repair">Repair Domain Trust</option>' +
                                '<option value="join">Join Domain</option>' +
                                '<option value="unjoin">Unjoin to Workgroup</option>' +
                            '</select>' +
                        '</div>' +
                        '<div>' +
                            '<label style="display:block; font-size:12px; font-weight:bold; margin-bottom:5px;">2. Target Domain (Auto-detected or type manually)</label>' +
                            '<input type="text" id="dmDomainInput" list="dmDomainList" value="' + pluginHandler.domainmgr.esc(defaultDom) + '" placeholder="e.g. b-zion.org.il" style="' + inputStyle + '" ' + stopKeys + '>' +
                            '<datalist id="dmDomainList">' + domainOpts + '</datalist>' +
                        '</div>' +
                    '</div>' +

                    '<div id="dmJoinFields" style="display:none; grid-template-columns:1fr 1fr; gap:14px; margin-bottom:14px;">' +
                        '<div>' +
                            '<label style="display:block; font-size:12px; font-weight:bold; margin-bottom:5px;">Target OU</label>' +
                            '<select id="dmOuSelect" onchange="pluginHandler.domainmgr.onOuSelectChange()" style="' + inputStyle + '">' + ouOpts + '</select>' +
                            '<input type="text" id="dmCustomOuInput" placeholder="OU=Workstations,DC=example,DC=com" style="display:none; margin-top:8px; ' + inputStyle + '" ' + stopKeys + '>' +
                        '</div>' +
                        '<div>' +
                            '<label style="display:block; font-size:12px; font-weight:bold; margin-bottom:5px;">Rename Computer (Optional)</label>' +
                            '<input type="text" id="dmNewNameInput" placeholder="Leave blank to keep current name" style="' + inputStyle + '" ' + stopKeys + '>' +
                        '</div>' +
                    '</div>' +

                    '<div style="display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-bottom:14px;">' +
                        '<div>' +
                            '<label style="display:block; font-size:12px; font-weight:bold; margin-bottom:5px;">Domain Admin / Join User</label>' +
                            '<input type="text" id="dmUserInput" placeholder="e.g. DOMAIN\\admin or admin" autocomplete="off" style="' + inputStyle + '" ' + stopKeys + '>' +
                        '</div>' +
                        '<div>' +
                            '<label style="display:block; font-size:12px; font-weight:bold; margin-bottom:5px;">Password</label>' +
                            '<input type="password" id="dmPassInput" placeholder="Enter domain password" autocomplete="new-password" style="' + inputStyle + '" ' + stopKeys + '>' +
                        '</div>' +
                    '</div>' +

                    '<div id="dmRebootRow" style="display:none; margin-bottom:14px;">' +
                        '<label style="display:inline-flex; align-items:center; gap:8px; cursor:pointer; font-size:13px;">' +
                            '<input type="checkbox" id="dmRebootChk" checked>' +
                            '<span>Restart computer automatically after operation (uncheck to run without reboot)</span>' +
                        '</label>' +
                    '</div>' +

                    '<div id="dmWarningBox" style="display:none; background:rgba(255,193,7,0.14); border:1px solid #ffc107; color:' + textColor + '; padding:10px 12px; border-radius:4px; font-size:12px; margin-bottom:14px;"></div>' +

                    '<div style="display:flex; align-items:center; justify-content:space-between;">' +
                        '<button type="button" id="dmExecBtn" onclick="pluginHandler.domainmgr.executeDomainAction()" style="background:#28a745; color:white; border:none; padding:9px 22px; border-radius:4px; cursor:pointer; font-weight:bold;">Execute Action</button>' +
                        '<span style="font-size:11px; opacity:0.65;">Credentials are used once in-memory and never stored.</span>' +
                    '</div>' +

                    '<div id="dmActionStatus" style="margin-top:14px; font-size:13px;"></div>' +
                '</div>' +
            '</div>';

        pluginHandler.domainmgr.onActionChange();

        if (typeof currentNode !== 'undefined' && currentNode && (currentNode.conn & 1)) {
            pluginHandler.domainmgr.refreshStatus();
        }
    };

    obj.onOuSelectChange = function () {
        var ouSel = document.getElementById('dmOuSelect');
        var customOu = document.getElementById('dmCustomOuInput');
        if (!ouSel || !customOu) return;
        customOu.style.display = (ouSel.value === '__CUSTOM__') ? 'block' : 'none';
    };

    obj.onActionChange = function () {
        var actionSel = document.getElementById('dmActionSelect');
        var joinFields = document.getElementById('dmJoinFields');
        var rebootRow = document.getElementById('dmRebootRow');
        var warnBox = document.getElementById('dmWarningBox');
        var execBtn = document.getElementById('dmExecBtn');
        if (!actionSel || !joinFields || !rebootRow || !warnBox || !execBtn) return;

        var val = actionSel.value;
        if (val === 'join') {
            joinFields.style.display = 'grid';
            rebootRow.style.display = 'block';
            warnBox.style.display = 'block';
            warnBox.style.borderColor = '#17a2b8';
            warnBox.innerHTML = '<strong>Note:</strong> Joins the computer to Active Directory. If a stale AD computer account blocks re-use (KB5020276), it automatically recreates it in its original OU.';
            execBtn.style.background = '#28a745';
            execBtn.textContent = 'Join Domain';
        } else if (val === 'unjoin') {
            joinFields.style.display = 'none';
            rebootRow.style.display = 'block';
            warnBox.style.display = 'block';
            warnBox.style.borderColor = '#dc3545';
            warnBox.innerHTML = '<strong>Note:</strong> Moves the computer into <code>WORKGROUP</code>. Keep restart checked if you plan to join the domain again right after.';
            execBtn.style.background = '#dc3545';
            execBtn.textContent = 'Unjoin to Workgroup';
        } else {
            joinFields.style.display = 'none';
            rebootRow.style.display = 'none';
            warnBox.style.display = 'none';
            execBtn.style.background = '#17a2b8';
            execBtn.textContent = 'Repair Trust';
        }
    };

    obj.refreshStatus = function () {
        var card = document.getElementById('dmStatusCard');
        if (!card || typeof currentNode === 'undefined' || !currentNode) return;

        card.innerHTML = '<div style="font-weight:bold; opacity:0.8;">Checking domain membership and trust channel...</div>';

        var sender = (typeof meshserver !== 'undefined') ? meshserver : ((typeof server !== 'undefined') ? server : null);
        if (sender) {
            sender.send({
                action: 'plugin',
                plugin: 'domainmgr',
                pluginaction: 'getStatus',
                nodeid: currentNode._id
            });
        }
    };

    obj.executeDomainAction = function () {
        var actionSel = document.getElementById('dmActionSelect');
        var domainInput = document.getElementById('dmDomainInput');
        var ouSel = document.getElementById('dmOuSelect');
        var customOu = document.getElementById('dmCustomOuInput');
        var newNameInput = document.getElementById('dmNewNameInput');
        var userInput = document.getElementById('dmUserInput');
        var passInput = document.getElementById('dmPassInput');
        var rebootChk = document.getElementById('dmRebootChk');
        var statusDiv = document.getElementById('dmActionStatus');

        if (!actionSel || !domainInput || !userInput || !passInput || !statusDiv || typeof currentNode === 'undefined' || !currentNode) return;

        var op = actionSel.value;
        var domain = domainInput.value.trim();
        var ouPath = '';
        if (ouSel) {
            ouPath = (ouSel.value === '__CUSTOM__' && customOu) ? customOu.value.trim() : ouSel.value.trim();
        }
        var newName = newNameInput ? newNameInput.value.trim() : '';
        var username = userInput.value.trim();
        var password = passInput.value;
        var reboot = rebootChk ? rebootChk.checked : false;

        if ((op === 'join' || op === 'repair') && !domain) {
            statusDiv.innerHTML = '<span style="color:#dc3545; font-weight:bold;">Please enter or select a Target Domain.</span>';
            return;
        }

        if (!username || !password) {
            statusDiv.innerHTML = '<span style="color:#dc3545; font-weight:bold;">Please enter both Domain Username and Password.</span>';
            return;
        }

        if (newName && !/^[a-zA-Z0-9-]{1,15}$/.test(newName)) {
            statusDiv.innerHTML = '<span style="color:#dc3545; font-weight:bold;">Invalid computer name (1-15 letters, numbers, or hyphens only).</span>';
            return;
        }

        var rebootMsg = reboot ? ' and RESTART it immediately' : ' (without restarting)';
        if (op === 'unjoin' && !confirm('Unjoin this computer to WORKGROUP' + rebootMsg + '?')) return;
        if (op === 'join' && !confirm('Join this computer to "' + domain + '"' + rebootMsg + '?')) return;

        statusDiv.innerHTML = '<span style="color:#007bff; font-weight:bold;">Executing "' + pluginHandler.domainmgr.esc(op.toUpperCase()) + '" on endpoint... Please wait.</span>';

        passInput.value = '';

        var sender = (typeof meshserver !== 'undefined') ? meshserver : ((typeof server !== 'undefined') ? server : null);
        if (sender) {
            sender.send({
                action: 'plugin',
                plugin: 'domainmgr',
                pluginaction: 'runDomainOp',
                nodeid: currentNode._id,
                op: op,
                domain: domain,
                ouPath: ouPath,
                newName: newName,
                username: username,
                password: password,
                reboot: reboot
            });
        }
    };

    obj.onStatusData = function (serverObj, msg) {
        var card = document.getElementById('dmStatusCard');
        if (!card) return;

        if (!msg || msg.error) {
            card.innerHTML = '<div style="color:#dc3545; font-weight:bold;">Error: ' + pluginHandler.domainmgr.esc(msg ? msg.error : 'Unknown error') + '</div>';
            return;
        }

        var d = msg.data || {};
        var partBadge = d.partOfDomain
            ? '<span style="background:#28a745; color:white; padding:3px 9px; border-radius:12px; font-size:11px; font-weight:bold;">Domain Joined</span>'
            : '<span style="background:#fd7e14; color:white; padding:3px 9px; border-radius:12px; font-size:11px; font-weight:bold;">Workgroup</span>';

        var trustBadge = '';
        if (d.partOfDomain) {
            trustBadge = d.trustOk
                ? '<span style="background:#28a745; color:white; padding:3px 9px; border-radius:12px; font-size:11px; font-weight:bold;">Trust Healthy</span>'
                : '<span style="background:#dc3545; color:white; padding:3px 9px; border-radius:12px; font-size:11px; font-weight:bold;">Trust Broken / DC Unreachable</span>';
        } else {
            trustBadge = '<span style="opacity:0.6; font-size:12px;">N/A (Not in Domain)</span>';
        }

        card.innerHTML =
            '<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:12px; font-size:13px;">' +
                '<div><div style="opacity:0.65; font-size:11px; margin-bottom:3px;">Computer Name</div><strong>' + pluginHandler.domainmgr.esc(d.computerName) + '</strong></div>' +
                '<div><div style="opacity:0.65; font-size:11px; margin-bottom:3px;">Membership</div>' + partBadge + '</div>' +
                '<div><div style="opacity:0.65; font-size:11px; margin-bottom:3px;">Domain / Workgroup</div><strong>' + pluginHandler.domainmgr.esc(d.domainOrWorkgroup) + '</strong></div>' +
                '<div><div style="opacity:0.65; font-size:11px; margin-bottom:3px;">Secure Channel (Trust)</div>' + trustBadge + '</div>' +
            '</div>';

        var domainInput = document.getElementById('dmDomainInput');
        if (domainInput && !domainInput.value.trim()) {
            var detected = d.partOfDomain ? d.domainOrWorkgroup : (d.dnsSuffix || '');
            if (detected) {
                domainInput.value = detected;
            }
        }

        var actionSel = document.getElementById('dmActionSelect');
        if (actionSel) {
            if (!d.partOfDomain) {
                actionSel.value = 'join';
            } else if (!d.trustOk) {
                actionSel.value = 'repair';
            }
            pluginHandler.domainmgr.onActionChange();
        }
    };

    obj.onActionResult = function (serverObj, msg) {
        var statusDiv = document.getElementById('dmActionStatus');
        if (!statusDiv) return;

        if (!msg || msg.error) {
            statusDiv.innerHTML = '<span style="color:#dc3545; font-weight:bold;">Failed: ' + pluginHandler.domainmgr.esc(msg ? msg.error : 'Unknown error') + '</span>';
        } else {
            statusDiv.innerHTML = '<span style="color:#28a745; font-weight:bold;">' + pluginHandler.domainmgr.esc(msg.message || 'Operation completed successfully!') + '</span>';
            setTimeout(function () { pluginHandler.domainmgr.refreshStatus(); }, 2000);
        }
    };

    obj.esc = function (s) {
        if (s == null) return '';
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    };

    // ==========================================
    // Part 2: Server-Side Code (Message Routing)
    // ==========================================

    function sendToBrowser(client, payload) {
        if (!client) return;
        var data = JSON.stringify(payload);
        try {
            if (client.ws && typeof client.ws.send === 'function') {
                client.ws.send(data);
            } else if (typeof client.send === 'function') {
                client.send(data);
            }
        } catch (e) {}
    }

    obj.serveraction = function (command, myparent, grandparent) {
        if (command.plugin !== 'domainmgr') return;

        if (command.pluginaction === 'getStatus' || command.pluginaction === 'runDomainOp') {
            var agent = obj.meshServer.webserver.wsagents[command.nodeid];
            var targetMethod = (command.pluginaction === 'getStatus') ? 'onStatusData' : 'onActionResult';

            if (!agent) {
                sendToBrowser(myparent, {
                    action: 'plugin',
                    plugin: 'domainmgr',
                    method: targetMethod,
                    error: 'Agent is offline.'
                });
                return;
            }

            var reqId = 'dm_' + Date.now() + '_' + Math.floor(Math.random() * 100000);
            pendingRequests[reqId] = myparent;
            setTimeout(function () { delete pendingRequests[reqId]; }, 120000);

            agent.send(JSON.stringify({
                action: 'plugin',
                plugin: 'domainmgr',
                method: command.pluginaction,
                reqId: reqId,
                op: command.op || '',
                domain: command.domain || '',
                ouPath: command.ouPath || '',
                newName: command.newName || '',
                username: command.username || '',
                password: command.password || '',
                reboot: !!command.reboot
            }));
        }

        if (command.pluginaction === 'statusResult' || command.pluginaction === 'opResult') {
            var client = pendingRequests[command.reqId];
            if (client) {
                delete pendingRequests[command.reqId];
                sendToBrowser(client, {
                    action: 'plugin',
                    plugin: 'domainmgr',
                    method: (command.pluginaction === 'statusResult') ? 'onStatusData' : 'onActionResult',
                    data: command.data,
                    message: command.message,
                    error: command.error
                });
            }
        }
    };

    return obj;
};
