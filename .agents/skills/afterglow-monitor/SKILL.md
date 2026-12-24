---
name: afterglow-monitor
description: Schedule, adjust, pause, resume, or run recurring checks for stable Chromium releases for macOS. Follow the user's choices for notifications, upgrades, testing, and publishing Afterglow. Use afterglow-upgrade for a one-time source upgrade.
---

# Monitor Chromium releases for Afterglow

When asked to run a scheduled check, go directly to [Run a check](#run-a-check) and leave the schedule unchanged. For a trial run, perform a read-only check and report the result.

## Configure a schedule

Use the Afterglow repository the user specified, defaulting to the current project. Confirm that the root contains `chromium_version.txt` and `scripts/afterglow.py`. Match existing Chromium monitors by their instructions and resolved repository path to avoid duplicates.

At setup, ask for any missing choices together. Keep the preferences the user already provided.

| Decision | Options |
| --- | --- |
| Schedule | Suggest 09:00 local time daily, or use a custom frequency, time, and time zone. |
| New version | Notify the user and wait for a decision, or automatically upgrade, build, and test. |
| Verified upgrade | Keep the changes local, ask before each release, or publish automatically under agreed rules. |

For notifications only, defer the release question until the user chooses to upgrade. A user who wants to decide whether to publish should be asked for each release. For automatic publishing, explain the commits, pushes, tags, and GitHub Releases involved. Confirm the repository, branch, Afterglow versioning rules, artifacts, and publication scope. Leave any unauthorized steps pending. Installing the app locally is a separate choice.

Use the Codex local automation tool `automation_update`. By default, create a recurring `heartbeat` in the current conversation using the user's time zone. To change, pause, or resume a monitor, reuse its ID and change only the requested settings. Verify the returned status and report the next run or frequency, upgrade policy, and publishing policy. Scheduling alone never triggers an upgrade.

Make the prompt self-contained. Include the absolute repository path, actions, and limits of the user's authorization. Keep timing in the schedule. For automatic upgrades with approval before each release, adapt this example.

> Use $afterglow-monitor to run a check in [absolute repository path]. If a newer stable Chromium release is available for macOS, upgrade automatically, build Afterglow, and run the tests. If verification succeeds, report the results and ask whether to publish this release. Wait for my decision. Do not commit, push, tag, publish, or install without my approval. Stay quiet if no update is available.

## Run a check

Run the following command from the specified repository root. It uses the project's `latest_stable()` and requires no Chromium checkout or dependency sync.

```sh
python3 -B .agents/skills/afterglow-monitor/scripts/check.py
```

- On `current` or `ahead`, stop without downgrading. Report query failures. If a previous upgrade was interrupted, report outstanding verification separately. A changed pin alone cannot establish success.
- On `update`, record the current version and the four-part target version. Unless automatic upgrades are authorized, offer to upgrade or skip this version and stop. Check the task history first. Avoid repeating a prompt for the same target if the user has already skipped it or has yet to decide.
- For an authorized upgrade, read the project's `AGENTS.md` and the [upgrade skill](../afterglow-upgrade/SKILL.md). Use the exact version just detected. Check both repositories and concurrent work first. Preserve the current state and report any unrelated outer changes that could enter the upgrade, snapshot mismatch, unprotected dependency changes, or active build. Local Chromium edits already captured in the patch series are expected.
- Follow the upgrade skill to back up, port patches, sync, run `--verify`, and complete `just ui`, `just build`, and `just native`. If any step fails, stop before publishing or installing. Report the target, completed steps, and recovery location. Distinguish source, build, and release status.

## Handle releases

Only publish an upgrade verified during this run. For local-only upgrades, stop after verification.

When approval is required for each release, report the version change and test results. Check the remote, branch, recent tags, and release assets. Propose the changes to commit and push, the new tag, and the files to upload. Ask whether to publish this release and end the run. Silence, approval of a previous release, or permission to upgrade alone provides no release authorization.

With approval for this release or a matching automatic publishing rule, follow the [release skill](../afterglow-release/SKILL.md) for the agreed repository, branch, version, and assets. Commit only files from this upgrade. Pass along the verified source and test results. If the source has changed since verification or the release falls outside the agreed scope, preserve the current state and report what remains.

After a verified publication, include the release skill's [local update question](../afterglow-release/SKILL.md#offer-to-update-this-mac) in the report unless the user has already decided. Automatic publishing alone leaves the installed app unchanged.
