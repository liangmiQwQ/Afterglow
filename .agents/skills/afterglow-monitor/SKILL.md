---
name: afterglow-monitor
description: Monitor stable Chromium releases for macOS. Check UI dependencies only with a newer release. Automate combined upgrades, compatibility repairs, issue reporting and publication under the user's rules. Use afterglow-upgrade for a one-time source upgrade.
---

# Monitor Chromium releases for Afterglow

When asked to run a scheduled check, go directly to [Run a check](#run-a-check) and leave the schedule unchanged. For a trial run, perform a read-only check and report the result.

## Configure a schedule

Use the Afterglow repository the user specified, defaulting to the current project. Confirm that the root contains `chromium_version.txt` and `scripts/afterglow.py`. Match existing Chromium monitors by their instructions and resolved repository path to avoid duplicates.

At setup, ask for any missing choices together. Keep the preferences the user already provided.

| Decision | Options |
| --- | --- |
| Schedule | Suggest 09:00 local time daily, or use a custom frequency, time, and time zone. |
| New version | Notify the user, upgrade Chromium alone, or upgrade Chromium and UI dependencies together. |
| Unresolved incompatibility | Report locally or file an issue in the agreed repository after trying to fix it. |
| Verified upgrade | Keep the changes local, ask before each release, or publish automatically under agreed rules. |

For notifications only, defer the release question until the user chooses to upgrade. A user who wants to decide whether to publish should be asked for each release. For automatic publishing, explain the commits, pushes, tags, and GitHub Releases involved. Confirm the repository, branch, Afterglow versioning rules, artifacts, and publication scope. Leave any unauthorized steps pending. Installing the app locally is a separate choice.

Use the Codex local automation tool `automation_update`. By default, create a recurring `heartbeat` in the current conversation using the user's time zone. To change, pause, or resume a monitor, reuse its ID and change only the requested settings. Verify the returned status and report the next run or frequency, upgrade policy, and publishing policy. Scheduling alone never triggers an upgrade.

Make the prompt self-contained. Include the absolute repository path, actions, and limits of the user's authorization. Keep timing in the schedule. For automatic upgrades with approval before each release, adapt this example.

> Use $afterglow-monitor to run a check in [absolute repository path]. If a newer stable Chromium release is available for macOS, upgrade automatically, build Afterglow, and run the tests. If verification succeeds, report the results and ask whether to publish this release. Wait for my decision. Do not commit, push, tag, publish, or install without my approval. Stay quiet if no update is available.

## Run a check

For an unattended run authorized to change branches, first follow [Prepare and restore the workspace](#prepare-and-restore-the-workspace). Run the following command from the intended branch at the specified repository root. It uses the project's `latest_stable()` and requires no Chromium checkout or dependency sync.

```sh
python3 -B .agents/skills/afterglow-monitor/scripts/check.py
```

- On `current` or `ahead`, the script skips pnpm. Stop without downgrading. Report query failures. If a previous upgrade was interrupted, report outstanding verification separately. A changed pin alone cannot establish success.
- Only on `update`, the script runs `vp outdated --format json` in `ui/`. Include direct dependency and pnpm updates in the Chromium report. If the lookup fails, retry or report the error. Never treat a failed lookup as an empty update list.
- On `update`, record the current version and the four-part target version. Unless automatic upgrades are authorized, offer to upgrade or skip this version and stop. Check the task history first. Avoid repeating a prompt for the same target if the user has already skipped it or has yet to decide.
- For an authorized upgrade, read the project's `AGENTS.md` and the [upgrade skill](../afterglow-upgrade/SKILL.md). Use the exact version just detected. Check both repositories and concurrent work first. Preserve the current state and report any unrelated outer changes that could enter the upgrade, snapshot mismatch, unprotected dependency changes, or active build. Local Chromium edits already captured in the patch series are expected.
- For Chromium alone, follow the upgrade skill as written. For a combined upgrade, use the sequence below. A trial or notification-only run always ends before edits.

## Prepare and restore the workspace

Use this procedure only for scheduled runs with permission to stash and switch. Keep recovery notes outside both checkouts. Check for an interrupted run first. Finish any pending restoration before taking more stashes.

1. Verify the remote and fetch the release branch. Compare its committed `chromium_version.txt` with Mac Stable numerically before touching either worktree. A development branch may have a different pin. If no upgrade is due, leave the workspace alone.
2. Wait for active builds and edits to finish. Check both Git repositories and separate dependencies. Record each original branch or detached HEAD, exact commit, staged and unstaged binary diffs, untracked files and their contents, existing stash IDs and dependency sync state. Preserve the run instructions outside the checkout. Do not interrupt a merge, overwrite ignored files or force a checkout.
3. In each dirty repository, including `chromium/src` even when its edits match the patches, use a uniquely named `git stash push --include-untracked`. Verify a new stash object was created, record its full ID immediately and verify a clean tree. Protect edited dependency repositories separately before syncing. Never export development edits into the release branch.
4. Check out the release branch with `--no-overwrite-ignore`, fast-forward only to the fetched commit and verify equality. Check out its pinned tag detached in the clean inner repository, fetching that tag if missing. Use `just setup` to apply this branch's patch series and sync dependencies. Recheck the target and snapshot before starting the upgrade.
5. On every exit, save unfinished release edits in separate recovery stashes. In the inner repository also put aside the release patch state before restoring another branch. Return to the original branch or detached commit in each repository. Restore dependency revisions before applying their edits. Use `git stash apply --index <recorded-id>` for each original stash. Restore the original UI install from its lockfile and use the project's `sync()` for the restored Chromium version when needed. Avoid reapplying patches over restored work in progress.
6. If the original branch was the release branch and advanced, retain the upgrade. Restore user edits on top of it, keeping the new Chromium base and patch series. Separate actual local Chromium edits from the old exported patches before replaying them. If uncertain, retain both versions and the recovery IDs.
7. Verify branches, commits, staged and unstaged content, untracked files and dependencies. Drop only this run's fully restored stashes after matching each current stash entry to its recorded ID. Keep failed upgrade work and any uncertain backups. On conflict, preserve all copies and report exact recovery locations privately. Never use a blanket pop, reset, clean or stash clear.

## Upgrade Chromium and UI dependencies together

Check the authorized branch and remote before editing. Set `target` to the detected four-part version. After the upgrade preflight, replace the upgrade skill's backup and switch command with this sequence. Keep the printed backup location and original outer commit.

```sh
python3 -B .agents/skills/afterglow-upgrade/scripts/check.py --backup &&
  python3 -B .agents/skills/afterglow-monitor/scripts/check.py --upgrade-ui "${target:?}" &&
  just upgrade "$target"
```

The UI step rechecks Mac Stable while the old pin is still present. It runs the target Vite+ release's `vp migrate --no-interactive` to select the matching core, aliases and Vitest. Use `vp up --latest` with only the other outdated packages and project pnpm. Never chase independent core or Vitest releases. Check the frozen install, remaining updates, toolchain, lockfile and third-party notices. Preserve Chromium's runtime Lit integration. If the target changed, restart detection before editing. For an interrupted run, inspect the backup and recorded versions first. Resume only work attributable to that upgrade. Do not start a new dependency update for a current pin.

Port patches and complete sync using the upgrade skill. Once both upgrades are ready, run its full verification sequence on the combined source. Record each result and remove only test-created notification entries.

## Resolve compatibility failures

For regressions in dependency resolution, patch application, compilation, tests or standalone packaging, reproduce the failure and repair the affected code or configuration. Preserve behavior, the requested upgrades and test coverage. Add a regression test where practical. Never skip checks, relax assertions or silently revert an update to get a passing build. After Chromium edits, run `just save` and review the export. After dependency edits, refresh the lockfile and repeat the frozen install. Rerun the full combined verification after repairs, then rebuild and retest any affected release artifacts before pushing.

If a confirmed incompatibility remains after reasonable repair attempts, preserve work and stop publication and installation. When authorized, search the agreed repository for an existing issue covering the same target and failure. Link a match or create one issue with the versions, failing command, expected and observed behavior, minimal sanitized diagnostics and attempted fixes. Omit private paths, credentials, profiles and raw logs. Verify and report the issue URL. If GitHub is unavailable, retain the issue text locally and report the failure. Keep transient network, authentication, signing, disk and workspace problems in the local report. Include recovery paths there.

## Handle releases

Only publish an upgrade verified during this run. For local-only upgrades, stop after verification.

When approval is required for each release, report the version change and test results. Check the remote, branch, recent tags, and release assets. Propose the changes to commit and push, the new tag, and the files to upload. Ask whether to publish this release and end the run. Silence, approval of a previous release, or permission to upgrade alone provides no release authorization.

With approval for this release or a matching automatic publishing rule, follow the [release skill](../afterglow-release/SKILL.md) for the agreed repository, branch, version, and assets. Commit only this verified upgrade, including its dependency changes, lockfile, repairs and tests. Pass along the verified source and test results. If the source has changed since verification or the release falls outside the agreed scope, preserve the current state and report what remains.

After a verified publication, include the release skill's [local update question](../afterglow-release/SKILL.md#offer-to-update-this-mac) in the report unless the user has already decided. Automatic publishing alone leaves the installed app unchanged.
