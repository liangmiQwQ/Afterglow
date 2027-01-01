---
name: afterglow-release
description: Prepare, verify, or publish an Apple Silicon Afterglow release on GitHub. Handle the versioned DMG, checksum, notes, signed tag, and draft. Offer a local update after publication.
---

# Release Afterglow

Work from the selected repository root. Read `AGENTS.md`, `README.md`, and `justfile`. Keep preparation local unless the user requested a GitHub draft or publication, or an agreed [monitor rule](../afterglow-monitor/SKILL.md) covers this release. Updating the installed app is a separate decision.

## Choose the version and source

- Check `git status --short --branch`, `git -C chromium/src status --short --branch`, `git remote -v`, and `git tag --sort=-version:refname`. Inspect the changes since the previous release. Use the user's repository and branch. Check the push URL before setting `remote` and the matching GitHub `repo` (`OWNER/REPO`).
- Set `tag` to the requested Afterglow `vX.Y.Z` or apply the agreed versioning rule. If the version is open, propose the next tag from the changes. Keep the four-part Chromium version in the pin and app metadata. Use the [upgrade skill](../afterglow-upgrade/SKILL.md) only for a requested Chromium update.
- Check for existing files in `release/`, local and remote tags, and GitHub releases including drafts. A failed lookup does not establish absence. When resuming, match the existing commit, signed tag, notes, and checksums and go directly to the first unfinished step. Never overwrite an asset or move a tag.
- Review both working trees. The inner checkout normally has changes captured by the patches. Preserve unrelated work and check separate dependencies such as V8. Commit the authorized source changes before preparing the release version. Start with a clean outer repository.

## Release signing

Keep the same self-signed identity across updates. The public SHA-256 fingerprint in [certificate.sha256](certificate.sha256) pins the certificate. Only the release Mac needs the following items.

- `~/.local/share/afterglow-signing/release.p12` holds the encrypted certificate and private key. Keep it private with mode `0600`.
- The login Keychain holds the password under service `dev.liangmi.Afterglow.release` and account equal to the lowercase certificate fingerprint.
- Install the signer with `cargo install --locked --version 0.29.0 --no-default-features apple-codesign --root "$HOME/.local/share/afterglow-signing"`.

Back up the encrypted identity and its password separately. Restore both on a new release Mac. Never log the password, commit the identity, upload it with the DMG, or change system trust settings. If signing fails, stop and restore the original identity. Never generate a replacement automatically or fall back to ad hoc signing. A fork making independent releases needs its own signing identity and fingerprint.

## Build and package

Wait for concurrent builds to finish. For a new release, run `just release-version "$tag"` after preflight. It commits only `afterglow_version.txt` as `chore(release): vX.Y.Z`. Rerunning it with an already recorded version creates no extra commit. Skip this step when verifying existing releases.

Record `commit` after the version change. Build, test and tag that revision. Reuse checks only if they ran on the same source and Afterglow version. Stop publication on failure. For a monitored upgrade, follow the [compatibility repair procedure](../afterglow-monitor/SKILL.md#resolve-compatibility-failures) before retrying. Commit verified follow-up fixes separately and refresh `commit` before rebuilding.

```sh
set -eu
skill=.agents/skills/afterglow-release
python3 -B "$skill/scripts/signing.py"
pin=$(cat chromium_version.txt)
python3 -B .agents/skills/afterglow-upgrade/scripts/check.py --verify "$pin"
just release-version "${tag:?}"
commit=$(git rev-parse HEAD)
just ui
just build
just native
just release
test "$(git rev-parse HEAD)" = "$commit"
test -z "$(git status --porcelain)"
python3 -B "$skill/scripts/package.py" "$tag"
```

`just release` builds the standalone PGO and ThinLTO app in `chromium/src/out/Release`. The helper checks the embedded UI, matches the bundle version to the Chromium pin and matches the About page version to the release tag. It signs a temporary copy and its nested code with `rcodesign` and checks the signature, certificate and designated requirement with macOS `codesign`. It runs `tests/macos_shutdown.py` with isolated profiles and uses `just dmg` to create and verify the image and checksum. Remove only notification entries added by the test browser in System Settings.

Set `version=${tag#v}`, `image=release/Afterglow-$version-arm64.dmg`, and `notes=release/Afterglow-$version.md`. Write English release notes from the actual changes. Include the Chromium pin, upgrade instructions, known limitations, the self-signed app and lack of Apple notarization, the checksum command to run beside the DMG, and a comparison link when available. Mention that upgrading from an ad hoc build may prompt once for Keychain access. Users do not need to install a certificate. For local preparation, stop after reporting the files, SHA-256, tests, and notes.

## Publish on GitHub

Recheck the branch, commit, working tree, patch snapshot, and release state before pushing. If the build inputs changed or the artifacts cannot be tied to the verified commit, rebuild before continuing. Push the verified commit to the selected branch only if needed and authorized.

For a new release, follow the project's signed tag convention and upload only the DMG and checksum. Pushing a tag makes it visible even while the release is a draft. Stay within the authorized scope for tags, pushes, drafts, and publication.

```sh
set -eu
annotation=$(cat "$image.sha256")
git tag -s "$tag" "$commit" -m "Afterglow $version for Apple Silicon" -m "$annotation"
git verify-tag "$tag"
git push --no-follow-tags "$remote" "refs/tags/$tag"
gh release create "$tag" "$image" "$image.sha256" --repo "$repo" --draft --verify-tag \
  --target "$commit" --title "Afterglow $version" --notes-file "$notes"
```

For both new and resumed drafts, verify the remote tag object, commit, notes, release state, and the size and SHA-256 of each uploaded file.

```sh
python3 -B "$skill/scripts/verify.py" draft "$tag" --repo "$repo" --commit "$commit" --notes "$notes"
```

For a draft request, report the draft URL and stop. Publish only after successful draft verification and with authorization for this release.

```sh
gh release edit "$tag" --repo "$repo" --draft=false &&
python3 -B "$skill/scripts/verify.py" published "$tag" --repo "$repo" --commit "$commit" --notes "$notes"
```

Report the verified release and download links, tag, commit, Chromium version, checksum, and tests. If a step fails, inspect the remote state before retrying. Preserve matching work, resume only missing steps, and report any mismatch or partial publication.

## Offer to update this Mac

After publishing and verifying the release, ask once in the user's language whether to update `/Applications/Afterglow.app` from this exact DMG. Honor an existing decision for this release. If the app is running, include quitting normally and reopening it in the same question.

> Afterglow $tag is published. Should I quit Afterglow, back up the app and profile, install this release on this Mac, and reopen it?

For unattended releases, include the question in the release report. Leave the installation and session untouched unless the user opts in. Skip this question for local builds, drafts, failed releases, and verification-only requests.

With consent, quit only the installed instance by its full path if needed. Wait for its helpers and profile lock to clear. Never force a quit or delete lock files. Recheck the published assets and install them with the explicit flag.

```sh
python3 -B "$skill/scripts/verify.py" published "$tag" --repo "$repo" --commit "$commit" --notes "$notes" --install
```

The installer mounts the verified DMG read-only, checks the staged app signature, and backs up the previous app and closed profile before replacement. Report the installed path and backup location. If reopening, verify the running path and existing workspace. Treat an installation failure separately from the published release. Preserve the failed app for diagnosis and use `Afterglow.app.previous` for app rollback. Get separate consent before restoring profile data.
