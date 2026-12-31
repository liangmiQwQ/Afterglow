---
name: afterglow-upgrade
description: Check for a Chromium update, upgrade Afterglow to the latest stable release for macOS or a specific tag, or resume an interrupted upgrade. Port local patches and verify the build.
---

# Upgrade Chromium for Afterglow

Work from the root of the Afterglow repository the user selected. Read the current `AGENTS.md`, `justfile`, and `scripts/afterglow.py`. This workflow updates the source and local build. If the user also asks to package or publish Afterglow, follow the [release skill](../afterglow-release/SKILL.md) after verification.

## Check versions and local changes

```sh
skill=.agents/skills/afterglow-upgrade
git status --short --branch
if [ -d chromium/src/.git ]; then git -C chromium/src status --short --branch; fi
python3 -B "$skill/scripts/check.py" --target stable
```

The default target uses the project's `latest_stable()` to query Chromium Dash for Mac Stable. Replace `stable` with the full four-part version if the user specified one. Omit `--target stable` for an offline check of the current checkout. For a check-only request, report the findings here and leave both repositories unchanged.

- The check compares `snapshot()` with `patches.load()` byte for byte, including untracked files and binary content. Many changes in the inner repository are normal. Review staged and untracked files in both repositories and check for ongoing edits or builds. Protect changes in separate dependency repositories such as V8 before syncing because the series excludes them.
- For a fresh checkout or unapplied patches, check for conflicting local work before running `just setup`, then repeat the checks. Investigate unexpected origins, base commits, or version records through the repository history. Avoid forced checkouts, resets, and directory recreation.
- If the snapshot differs from the patches, run `python3 -B "$skill/scripts/check.py" --backup`. Even on a mismatch, the script prints the private backup directory before exiting with an error. Compare its `patches/` and `snapshot/` to identify edits unique to either side. Run `just save` only after confirming the source contains everything to keep. Review the exported changes and repeat the checks. If the intended version is unclear, preserve both copies and describe the specific differences.

## Upgrade or resume

Assign the four-part target printed by the check to the shell variable `target`. Never downgrade automatically. If the versions match, skip the switch, run `--verify "$target"` as shown below, and complete any interrupted steps or requested builds and tests.

For a newer target that passed the checks, back up the pin, patch directory, UI dependency files and inner repository's HEAD. Record the backup path. For a [combined monitor upgrade](../afterglow-monitor/SKILL.md#upgrade-chromium-and-ui-dependencies-together), use its command sequence instead of the following command. Use the explicit version and the same tag for retries. Leave the version file to the upgrade script. Keep any Chromium stash it reports, which may contain separately staged changes.

```sh
python3 -B "$skill/scripts/check.py" --backup && just upgrade "${target:?}"
```

- If edits appear during the download, review both repositories again. If the tag is unavailable, check upstream release status and preserve the user's target.
- On `Patch conflict`, the automatic three-way merge has touched only a temporary index. Follow [Port conflicting patches](references/conflicts.md) to reconcile upstream fixes with Afterglow behavior in a separate index.
- If sync fails after the switch, recheck the pin, Chromium HEAD, patch series, and `chromium/.afterglow-synced`. If the first three reflect the target and the snapshot matches, fix the sync error and run `just setup`. Repeating the same-version upgrade exits early. For partial writes, compare each item with the backup before exporting or overwriting anything.

## Verify and report

Compare the old and new patch file lists. Check deletions, binary assets, and unexpected changes in `900-local.patch`. The upgrade script exports patches. After any further changes to Chromium source, run `just save` and review the export again. Make interface changes in `ui/src/`.

Follow the user's requested scope. For a full upgrade, run these commands in order.

```sh
python3 -B "$skill/scripts/check.py" --verify "$target"
just ui
just build
just native
```

Fix regressions introduced by the upgrade and rerun the affected checks. If build or patch scripts changed, also run `sh tests/workflow.sh`. Remove any notification entry added by this test browser in System Settings and preserve the user's installed app settings.

Recheck both repositories. Report the old and actual new versions, patch results, build and test outcomes, backups or retained stashes, and unfinished work. State separately whether the source switched, dependencies synced, the build passed verification, and any requested release was published.
