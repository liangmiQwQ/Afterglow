# Afterglow

Arc sunsets. Afterglow remains. Afterglow is a Chromium-based browser, developed and maintained by AI agents.

![Afterglow with the sidebar open and a local page showing the app icon](docs/screenshots/afterglow.webp)

<details>
<summary>More screenshots</summary>

![Switching from Work to Personal in the Command Bar](docs/screenshots/command-bar.webp)

![Choosing colors for the Reading Space in the theme editor](docs/screenshots/space-theme.webp)

</details>

## Getting Started

Download Afterglow for Apple Silicon from [GitHub Releases](https://github.com/liangmiQwQ/Afterglow/releases).

Afterglow is not notarized by Apple, so macOS may block the first launch. Releases through v0.5.1 used ad hoc signatures. New builds from the [release workflow](.agents/skills/afterglow-release/SKILL.md#release-signing) use a fixed self-signed certificate so Keychain can recognize updates. When switching from an older build, you may need to authorize access to Chromium Safe Storage once more. You do not need to install a certificate.

Afterglow is a personal project. To tailor it to your needs, fork the repository and ask your coding agent to maintain your copy.

Send this prompt to a coding agent with access to your Mac and GitHub account.

> Fork liangmiQwQ/Afterglow to my GitHub account and clone my fork. Read AGENTS.md, set up the project, build Afterglow and launch it with a separate test profile.

## Development

Open your fork in the same agent and describe the change you want.

> Make the sidebar narrower in my fork. Build and test the change, then show me the result before pushing anything.

This repository includes four [agent skills](.agents/skills/). If your agent supports project skills, you can call them directly.

- [`$afterglow-release`](.agents/skills/afterglow-release/SKILL.md) builds and verifies the Apple Silicon DMG and checksum, publishes to GitHub Releases.
- [`$afterglow-migrate`](.agents/skills/afterglow-migrate/SKILL.md) imports browser data from the profiles you choose.
- [`$afterglow-upgrade`](.agents/skills/afterglow-upgrade/SKILL.md) updates Chromium to the latest stable release for macOS and tests your build.
- [`$afterglow-monitor`](.agents/skills/afterglow-monitor/SKILL.md) checks UI dependencies and pnpm when a newer Chromium release is available. It can upgrade them together, fix compatibility problems, run the full test suite and publish verified releases automatically. It can also file an issue if a problem remains.

### Commands

| Command | Purpose |
| --- | --- |
| `just` | List available commands. |
| `just setup` | Fetch the pinned Chromium version, apply Afterglow patches and sync dependencies. |
| `just build` | Build the development app incrementally in `chromium/src/out/Local`. |
| `just release-version vX.Y.Z` | Commit the new Afterglow version before a release. |
| `just release` | Build the standalone app with PGO and ThinLTO in `chromium/src/out/Release`. |
| `just ui` | Build the interface, check Chromium bindings and run UI tests. |
| `just native` | Build and run native browser regression tests. |
| `just dmg <app> [output]` | Package a signed standalone app as a DMG with a SHA-256 checksum. |
| `just save` | Export local Chromium changes to `patches/`. |
| `just upgrade [version]` | Upgrade Chromium to the latest stable macOS release or a specified version. |

About Afterglow and `chrome://version` show the release number from `afterglow_version.txt` alongside the Chromium version. The [release workflow](.agents/skills/afterglow-release/SKILL.md#build-and-package) records the release number in a separate commit before building. Ordinary builds use the recorded version. The macOS bundle and framework keep the four-part version from `chromium_version.txt`.

### Browser data

Only `/Applications/Afterglow.app` defaults to `~/Library/Application Support/Afterglow`. Opening a development build or a release copy anywhere else uses `~/Library/Application Support/Afterglow Dev`. Those copies share the development profile. An explicit `--user-data-dir` still selects a separate test directory.

### UI checks

For UI changes, GitHub Actions installs dependencies once and checks formatting, lint, types, tests and the build. It uses `ui/chromium-types.zip` to check calls to Chromium APIs without a browser checkout. Changes limited to Chromium patches, the version pin or the declaration scripts run only the Python check for stale declarations.

`just ui` checks against the local Chromium bindings and refreshes the archive on success. After upgrading Chromium, changing WebUI bindings or importing a new Chromium module, run `just ui` and commit the updated archive. CI rejects a snapshot if the Chromium version or the TypeScript, Mojo or GN patches have changed.

## Limitations

Verified Media Path (VMP) and Apple passkeys are currently unavailable.

- VMP requires a [Widevine compliance review and signing](https://castlabs.com/security/widevine-certification/). Signing fees may apply.
- To support Apple passkeys, the browser developer must enroll in the [paid Apple Developer Program](https://developer.apple.com/help/account/membership/program-enrollment/) as an organization and [obtain Apple's approval](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.web-browser.public-key-credential).

To save and use passkeys in Afterglow, we recommend a third-party password manager extension such as [Bitwarden](https://bitwarden.com/help/storing-passkeys/).

## License

Copyright © 2026 Liang

Afterglow's original code, including its changes to Chromium, is licensed under the [Mozilla Public License 2.0 (MPL-2.0)](./LICENSE).

Upstream [Chromium code](https://chromium.googlesource.com/chromium/src/+/main/LICENSE) and [third-party UI dependencies](./ui/THIRD_PARTY_NOTICES.md) retain their respective licenses.
