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
- [`$afterglow-monitor`](.agents/skills/afterglow-monitor/SKILL.md) lets you schedule update checks and choose whether to upgrade and publish releases automatically.

### Commands

| Command | Purpose |
| --- | --- |
| `just` | List available commands. |
| `just setup` | Fetch the pinned Chromium version, apply Afterglow patches and sync dependencies. |
| `just build` | Build the development app incrementally in `chromium/src/out/Local`. |
| `just prototype` | Launch four Spaces in one window with two temporary Profiles. |
| `just release` | Build the standalone app with PGO and ThinLTO in `chromium/src/out/Release`. |
| `just ui` | Build the interface, check Chromium bindings and run UI tests. |
| `just native` | Build and run native browser regression tests. |
| `just dmg <app> [output]` | Package a signed standalone app as a DMG with a SHA-256 checksum. |
| `just save` | Export local Chromium changes to `patches/`. |
| `just upgrade [version]` | Upgrade Chromium to the latest stable macOS release or a specified version. |

### Trying the Space prototype

`just prototype` opens a separate development instance with fresh data and four empty Spaces. Development and Homework use Work. Private and Empty use Personal. Swipe over the sidebar or press Control+1 through Control+4.

Press **Command+,** and select **Profiles** in Settings. Select an empty Space on the left and choose its Profile on the right. To give it a separate sign-in, click **New Profile…**, enter a name and click **Create**. The Space now uses the new local Profile. You can also choose **New Profile…** from the Profile menu when creating a Space.

Close all tabs in a Space before changing its Profile. To switch between existing Profiles, you can also use **Space Options → Set Profile** beside the Space name.

This experiment supports HTTP and HTTPS pages. Tabs and bindings last for the current window only. The launcher prints the temporary data directory, which you can remove after quitting.

For a storage check, run `just prototype --notes`. Type a note in Development and switch to Homework to see the same text. Private has its own note. The local server stops when you quit the test app.

## Limitations

Verified Media Path (VMP) and Apple passkeys are currently unavailable.

- VMP requires a [Widevine compliance review and signing](https://castlabs.com/security/widevine-certification/). Signing fees may apply.
- To support Apple passkeys, the browser developer must enroll in the [paid Apple Developer Program](https://developer.apple.com/help/account/membership/program-enrollment/) as an organization and [obtain Apple's approval](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.web-browser.public-key-credential).

To save and use passkeys in Afterglow, we recommend a third-party password manager extension such as [Bitwarden](https://bitwarden.com/help/storing-passkeys/).

## License

Copyright © 2026 Liang

Afterglow's original code, including its changes to Chromium, is licensed under the [Mozilla Public License 2.0 (MPL-2.0)](./LICENSE).

Upstream [Chromium code](https://chromium.googlesource.com/chromium/src/+/main/LICENSE) and [third-party UI dependencies](./ui/THIRD_PARTY_NOTICES.md) retain their respective licenses.
