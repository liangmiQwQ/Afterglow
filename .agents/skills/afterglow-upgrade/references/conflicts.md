# Port conflicting patches

Use this procedure only after `just upgrade` fetches the target tag and reports `Patch conflict`. Check that the original version and patch series still match the checkout. Keep the pre-upgrade backup. Verify that the project's `upgrade()` and `switch_source()` still follow this workflow.

Run all commands from the Afterglow repository root. Use `skill=.agents/skills/afterglow-upgrade` and set `target` to the four-part version from the upgrade check.

## Reproduce and resolve the conflicts

Run `python3 -B "$skill/scripts/port.py" --prepare "$target"`. Save the absolute path it prints as `port`. The script initializes a temporary index at the target tag and attempts a three-way merge of the entire patch series. Set `GIT_INDEX_FILE` only on individual Git commands that use this index. Keep `checkout`, `add`, and `reset` away from the real working tree during the merge.

```sh
GIT_INDEX_FILE="${port:?}/index" git -C chromium/src ls-files -u
```

For each conflict, set `path_in_src` to the file's path relative to `chromium/src`. Inspect the old base, new upstream, and Afterglow versions in that order. Additions and deletions may lack one of these stages.

```sh
GIT_INDEX_FILE="$port/index" git -C chromium/src show ":1:$path_in_src"
GIT_INDEX_FILE="$port/index" git -C chromium/src show ":2:$path_in_src"
GIT_INDEX_FILE="$port/index" git -C chromium/src show ":3:$path_in_src"
```

Adapt the local behavior to the new upstream implementation and its callers. Redirect binary versions to files in the temporary directory for comparison. Save the merged file as `$port/merged` and set `mode` to the appropriate file mode from the index. Write the result to the temporary index, using a fresh merged file for each path.

```sh
blob=$(git -C chromium/src hash-object -w -- "$port/merged") &&
  GIT_INDEX_FILE="${port:?}/index" git -C chromium/src update-index --add --cacheinfo "${mode:?},$blob,${path_in_src:?}"
```

For a confirmed deletion, remove the path from the same temporary index.

```sh
GIT_INDEX_FILE="${port:?}/index" git -C chromium/src update-index --force-remove -- "${path_in_src:?}"
```

If Git reports an apply failure with no unmerged entries, the entire batch may be missing. Diagnose the failure and preserve the original temporary index. Rebuild `$port/index` from the target tag with `read-tree` and replay `original.patch` with `apply --cached --3way`. Use `--exclude` only for paths known to fail, then port each excluded path manually. Check that the result also includes all nonconflicting changes.

## Review and switch

1. Run `python3 -B "$skill/scripts/port.py" --review "$port"`. The script rejects unresolved entries and checks that the candidate patch applies to a fresh target index. Compare the `git apply --stat` summaries and actual diffs for `original.patch` and `review.patch`. Account for every missing, renamed, or added file. Check binary assets, conflict markers, and coverage of Afterglow behavior.
2. Run `python3 -B "$skill/scripts/port.py" --apply "$port"` only when the candidate is complete, both repositories are free of concurrent changes, and the user requested an actual upgrade. This step switches the checkout. It rechecks the base and candidate, calls `switch_source()` and `patches.save()`, writes the version pin, and runs `sync()`. If inputs changed, preserve the merge, investigate, and repeat preparation or review as needed.
3. Once the switch and sync succeed, run `just save` and compare the exported patches with the reviewed candidate. Return to [Verify and report](../SKILL.md#verify-and-report). After verification, clean up this run's temporary index and merge files. Keep the backups needed for recovery.
