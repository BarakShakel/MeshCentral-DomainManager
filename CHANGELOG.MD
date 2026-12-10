### `CHANGELOG.md`

```markdown
# Changelog

All notable changes to the **MeshCentral Domain Manager** plugin are documented in this file.

## [1.0.0] - 2026-12-10
### Added
* Initial release of **Domain Manager** (`domainmgr`) device tab for Windows endpoints.
* Real-time domain membership and Active Directory Secure Channel (`Test-ComputerSecureChannel`) health detection.
* Menu-driven operations for technicians:
  * **Repair Domain Trust (No Reboot)**
  * **Join Domain & Restart** (with predefined OU selector and optional computer rename)
  * **Unjoin to Workgroup & Restart**
* Customizable `getPresets()` dictionary for organization domains and friendly OU labels.
* Duktape-safe, 100% in-memory PowerShell execution via `stdin` (`-Command -`) with automatic credential cleanup and zero temporary files on disk.
* Light and Dark theme compatibility with scrollable layout.
