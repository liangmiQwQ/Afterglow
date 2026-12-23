# Afterglow

Arc sunsets. Afterglow remains. Afterglow is a Chromium-based browser, developed and maintained by AI agents.

## Getting Started

Download Afterglow for Apple Silicon from [GitHub Releases](https://github.com/liangmiQwQ/Afterglow/releases).

Afterglow is a personal project. To tailor it to your needs, fork the repository and ask your coding agent to maintain your copy.

Send this prompt to a coding agent with access to your Mac and GitHub account.

> Fork liangmiQwQ/Afterglow to my GitHub account and clone my fork. Read AGENTS.md, set up the project, build Afterglow and launch it with a separate test profile.

## Development

Open your fork in the same agent and describe the change you want.

> Make the sidebar narrower in my fork. Build and test the change, then show me the result before pushing anything.

If your agent has the Afterglow skills installed, you can call them directly.

- **Install** — Use `$afterglow-install` to install the latest local build.
- **Migrate** — Use `$afterglow-migrate` to choose which browser data to import.
- **Upgrade** — Use `$afterglow-upgrade` to update Chromium to the latest stable release for macOS and test your build.
- **Monitor** — Use `$afterglow-monitor` to choose when to check for updates, whether to upgrade automatically and whether to publish releases.

### Packaging

Run `just dmg /path/to/Afterglow.app` with a signed, standalone bundle. The component build in `out/Local` still depends on libraries outside the app. The recipe writes `release/Afterglow.dmg` and its SHA-256 checksum. Pass a second argument to choose a different output path.

## Limitations

Verified Media Path (VMP) and Apple passkeys are currently unavailable.

- VMP requires a [Widevine compliance review and signing](https://castlabs.com/security/widevine-certification/). Signing fees may apply.
- To support Apple passkeys, the browser developer must enroll in the [paid Apple Developer Program](https://developer.apple.com/help/account/membership/program-enrollment/) as an organization and [obtain Apple's approval](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.web-browser.public-key-credential).

To save and use passkeys in Afterglow, we recommend a third-party password manager extension such as [Bitwarden](https://bitwarden.com/help/storing-passkeys/).

## License

Copyright © 2026 Liang

Afterglow's original code, including its changes to Chromium, is licensed under the [Mozilla Public License 2.0 (MPL-2.0)](./LICENSE).

Upstream [Chromium code](https://chromium.googlesource.com/chromium/src/+/main/LICENSE) and [third-party UI dependencies](./ui/THIRD_PARTY_NOTICES.md) retain their respective licenses.
