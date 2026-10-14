# Cross-platform CI secure-storage provider probe

- App version: `0.1.0`
- Commit: [`6e2654464ac511b1a512861251ec4ead9ad4bbc8`](https://github.com/botelhodylan/maintainer-desk/commit/6e2654464ac511b1a512861251ec4ead9ad4bbc8)
- Run date: `2026-10-14 UTC`
- CI run: [merged-main quality and packaging run 38503401044](https://github.com/botelhodylan/maintainer-desk/actions/runs/38503401044)

The opt-in Electron probe used a synthetic value and a disposable test profile. On supported native providers, it checked that the value was not present in the ciphertext, decrypted it successfully after an Electron restart, and removed the temporary profile. The CI steps cleared GitHub token variables and did not connect to GitHub.

| Runner                                                                         | Result                                                                                                               | Evidence                                                                                                         |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Ubuntu 24.04.5, `ubuntu-24.04` image `20261004.327.1`                          | `linux; session-only; backend=basic_text`; unsupported plaintext storage was rejected, leaving the app session-only. | [Quality and E2E job](https://github.com/botelhodylan/maintainer-desk/actions/runs/38503401044/job/115655292542) |
| Windows Server 2025 `10.0.26100`, `windows-2025-vs2026` image `20260925.250.1` | `win32; available; backend=platform-default`; synthetic encryption, restart, and decryption probe passed.            | [Windows package job](https://github.com/botelhodylan/maintainer-desk/actions/runs/38503401044/job/115655878706) |
| macOS 26.6.2, `macos-26-arm64` image `20260907.0351.1`                         | `darwin; available; backend=platform-default`; synthetic encryption, restart, and decryption probe passed.           | [macOS package job](https://github.com/botelhodylan/maintainer-desk/actions/runs/38503401044/job/115655878725)   |

This is provider-level synthetic evidence only. It does not test the product's Remember me save and restore flow with a GitHub credential, GitHub-side token verification or revocation, or credential-store failure and recovery on these hosted runner accounts. The `REMEMBER_ME` acceptance gate remains **Pending** until those scenarios are completed on real supported user environments.
