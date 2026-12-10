# MeshCentral Domain Manager Plugin

A menu-driven, technician-friendly plugin for **MeshCentral** that enables IT administrators to verify Active Directory trust health, repair broken domain trust channels without rebooting, unjoin endpoints to a Workgroup, and join (or rename) Windows computers into predefined Organizational Units (OUs) — completely in-memory with zero scripts written to disk.

## ✨ Features

* **Live Domain & Trust Telemetry:** Displays current computer name, domain/workgroup membership, and real-time Secure Channel (`Test-ComputerSecureChannel`) status badges.
* **No-Command Menu Interface:** Technicians simply select an action, target domain, and predefined OU from dropdown menus — no PowerShell syntax or Distinguished Name (`OU=...`) memorization required.
* **Zero-Reboot Trust Repair:** Fixes *"The trust relationship between this workstation and the primary domain failed"* errors in seconds using `Test-ComputerSecureChannel -Repair` without restarting the endpoint.
* **Guided Join & Unjoin Workflows:** Cleanly unjoins computers to `WORKGROUP` or joins them to a domain (with optional computer rename and target OU placement) followed by a controlled restart.
* **100% In-Memory & Ephemeral Credentials:** Credentials are cleared from the browser input immediately upon submission, sent over MeshCentral's encrypted WebSocket channel, piped directly into PowerShell `stdin`, and never logged or written to `.ps1` files on disk.
* **Smart Auto-Selection & Theme Support:** Automatically pre-selects the recommended action based on endpoint state and adapts to MeshCentral's Light and Dark modes.

---

## 📋 Requirements

* **MeshCentral Server** `>= 1.1.0` with plugins enabled (`"plugins": { "enabled": true }` in `meshcentral-data/config.json`).
* **Target Endpoints:** Windows 10 / 11 / Windows Server running `MeshAgent`.
* **Network Connectivity:** Target endpoints must have network/DNS line-of-sight to your Active Directory Domain Controllers when performing Repair, Join, or Unjoin operations.

---

## ⚙️ Organization Preset Configuration

Before deploying (or in your forked repository), edit `obj.getPresets` inside **`domainmgr.js`** to list your organization's domain(s) and Organizational Units (OUs):

```javascript
obj.getPresets = function () {
    return {
        domains: [
            'hospital.local'
        ],
        ous: [
            { label: 'Default Computers Container', path: '' },
            { label: 'Workstations - General', path: 'OU=Workstations,DC=hospital,DC=local' },
            { label: 'Workstations - Clinics / Departments', path: 'OU=Clinics,OU=Workstations,DC=hospital,DC=local' },
            { label: 'Laptops', path: 'OU=Laptops,OU=Workstations,DC=hospital,DC=local' }
        ]
    };
};

🚀 Installation
Option 1: Install via URL (GitHub)
In MeshCentral, go to My Server -> Plugins.

Click Add Plugin and paste the config.json raw URL:

[https://raw.githubusercontent.com/BarakShakel/MeshCentral-DomainManager/main/config.json](https://raw.githubusercontent.com/BarakShakel/MeshCentral-DomainManager/main/config.json)

Restart the MeshCentral service:
sudo systemctl restart meshcentral

Option 2: Manual Installation
Create a folder named domainmgr inside meshcentral-data/plugins/.

Place the files using the following structure:

meshcentral-data/plugins/domainmgr/
├── config.json
├── domainmgr.js
├── README.md
├── CHANGELOG.md
└── modules_meshcore/
    └── domainmgr.js


    Restart MeshCentral (sudo systemctl restart meshcentral).

🛠️ Usage
Open any connected Windows device in MeshCentral and click the Domain tab.

Review the Status Card at the top (Computer Name, Membership, Domain/Workgroup, Secure Channel health).

Select the desired operation from 1. Select Action:

Repair Domain Trust (No Reboot): Repairs a broken domain secure channel immediately without restarting.

Join Domain & Restart: Joins the endpoint to the selected domain and OU (and optionally renames it), then restarts in 5 seconds.

Unjoin to Workgroup & Restart: Removes the endpoint from the domain into WORKGROUP and restarts in 5 seconds. Once MeshAgent reconnects (~1 minute), you can immediately run Join Domain & Restart.

Enter an authorized Domain user and password (if no DOMAIN\ prefix is typed, the selected domain is prepended automatically) and click the action button.

