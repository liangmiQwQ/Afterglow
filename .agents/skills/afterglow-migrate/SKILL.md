---
name: afterglow-migrate
description: Plan and perform a local migration to Afterglow on macOS. Import selected profiles, history, tabs, bookmarks, and saved logins from Firefox or Chromium browsers, including Zen and Arc.
---

# Migrate to Afterglow

## Identify the data and confirm the scope

Identify the relevant browser versions, engines, active profiles, spaces, and data volumes. Check the actual UI and storage layout for each installed version and language. Show only the names and aggregate counts needed to make a choice.

Summarize what you found and ask together about any decisions the user has left open for this migration. Honor their current instructions. Avoid inferring preferences from past migrations.

- Which profile is primary? Which personal, work, or secondary profiles and spaces should be included? Which sources should be merged or kept separate, and which data categories should move?
- Should existing Afterglow data be merged, kept in a separate profile, or replaced? May Afterglow quit and reopen normally? Even with a backup, a reset requires authorization.
- Should saved passwords and signed-in sessions be included? Which source takes priority when passwords differ for the same account? Have the user complete any authentication in the system UI.

## Choose an import method

Check the target browser's built-in importer first. For categories that need offline conversion, verify the source format and map each profile separately. Keep the source read-only and copy only the selected data. For an open database, use SQLite's backup API or capture a consistent snapshot of the main file, write-ahead log (WAL), and rollback journal. Verify integrity before reading. A read-only copy of the main file alone can miss active WAL entries.

- **Firefox and Zen**. Use `profiles.ini` and its installation sections to locate active profiles. Cross-check modification times and data volumes. Places records visits in microseconds since the Unix epoch. Rebuild the bookmark tree from its roots, preserving parent relationships and sibling order. Zen uses its own workspace format. Read spaces, folders, and pinned tabs from `zen-sessions.jsonlz4`, combine them with the latest recovery data for non-private windows, and deduplicate by logical ID. Discard placeholder pages and form contents.
- **Chromium and Arc**. Match display names to directories through `profile.info_cache` in `Local State`. Read each profile's `History` and `Bookmarks`. Chromium measures visit times in microseconds since 1601. Remap URL IDs, visit IDs, and references when merging. Arc stores its sidebar in `StorableSidebar.json`. Match each space to a directory through its profile. For a history-only request, exclude sidebars, downloads, and other profiles. Never overwrite one browser's entire data directory with another's.
- **Other engines**. Check which formats both browsers support and what the user has authorized. Prefer native export and import. Keep the source intact and explain any unsupported categories individually.

## Prepare and verify a fresh profile

Run these commands from the repository root to list available profiles and options.

```sh
migrate=.agents/skills/afterglow-migrate/scripts/migrate.py
python3 -B "$migrate"
python3 -B "$migrate" --help
```

The converter creates a single fresh Afterglow profile. It supports selected Zen categories and history from specified Chromium and Firefox profiles. Use it only when its options match the user's plan. To preserve an existing profile, use the browser's importer or create a separate profile. The converter cannot merge in place.

1. Create a private working directory with `work="$(mktemp -d)"`. Run `python3 -B "$migrate" --prepare "$work/new"` with the selected options below. The `new` directory must not already exist. Check the sources, categories, skipped items, and actual counts.
   - Use `--zen-data` followed by one or more of `history`, `bookmarks`, `workspace`, `downloads`, and `icons`. If several profiles exist, add `--zen-profile "$zen_directory"`.
   - Use `--arc-profile "$directory_name"` for visits from the selected Arc profile. Repeat the option for each additional directory.
   - For other Chromium or Firefox profiles, use `--chromium-history "$profile/History"` or `--firefox-history "$profile/places.sqlite"`. Select each source only once.
2. Make a separate copy of `$work/new/Afterglow` and assign its path to `copy`. Launch the installed app twice with `--user-data-dir="$copy"`, quitting normally each time. Avoid opening private URLs or printing titles or addresses. Run `python3 -B "$migrate" --verify "$copy"` after shutdown and compare counts and integrity results. If the browser version has changed, check the target formats for `History`, `Afterglow Workspace`, and `Bookmarks` first.
3. Quit the target normally. Run `python3 -B "$migrate" --activate "$work/new"` only for a new installation or an authorized full replacement. Add `--replace` only with explicit permission to replace the existing data for this migration. Activation moves the old directory into a private backup and saves a complete history snapshot in case retention rules remove older visits. To roll back, close Afterglow, preserve the migrated data, and restore the entire original Afterglow directory.
4. Verify the sources, visible spaces, bookmarks, and history in the active profile before handling any selected passwords. Remove temporary copies. Report the results, skipped data, types of sites that require a new sign-in, and backup path. Keep personal URLs, usernames, and passwords out of reports.

## Passwords and signed-in sessions

Use only browser or system import and export features. In Firefox, use the password manager menu. In Chromium browsers, select the correct profile before opening password manager settings. In Afterglow, go to `chrome://password-manager/settings`. Verify the intended local profile and avoid accidental cloud sync.

- With the user present and authorization in place, use a private local directory with mode `0700`. Export, import, verify, and delete each plaintext CSV before handling the next one. Keep it out of Documents, cloud storage, the repository, and shared download locations. Never open the CSV, display its contents, request a system password, or send the file in chat. If interrupted, prioritize deleting the plaintext copies created during this migration.
- Import the primary source first, then follow the user's conflict preferences. Ask before any undecided overwrite. Report both accepted imports and net additions because the importer may count duplicates as successes.
- Handle signed-in sessions separately. Check for native cookie migration support. Never read session tokens, bypass system protections, or copy login or cookie databases directly. If migration is unsupported, preserve the source browser and explain where the user will need to sign in again. Address passkeys, extensions, and container isolation separately.
