# Windows installer smoke (partial)

- App version: `0.1.0`
- Tested commit: `a9f7b2f7b64916e1e88cd4f505cc19fcbed78e64`
- Date: 2026-10-13
- OS: Windows 11 Pro, version `10.0.26200`, build `26200`
- Command: `pnpm package:win`
- Installer: `Maintainer Desk Setup 0.1.0.exe`
- SHA-256: `12224128C910CCED0CB23F9C42548D7E1114DEC482EDDBF37A4BDE2B1C186AFD`
- Authenticode status: `NotSigned`
- Result: silent installation into a fresh temporary directory succeeded; the app appeared in the current-user uninstall registry, launched with a responsive `Maintainer Desk` window, and closed normally. Silent uninstall removed the temporary installation and its uninstall registry entry.
- Data handling: no GitHub token or repository data was used. Temporary installer files were kept outside the repository.

This is a partial smoke, not the release-candidate gate. It did not verify an official release-candidate download or `SHA256SUMS.txt`, record the SmartScreen warning, upgrade an existing installation, or determine whether uninstall preserves or clears app data and OS credentials. The `WINDOWS_INSTALL` gate remains Pending until the full acceptance plan is completed.
