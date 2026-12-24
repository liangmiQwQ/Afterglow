---
name: afterglow-install
description: Install, update, test, or roll back a standalone Afterglow app on an Apple Silicon Mac using a completed local build.
---

# Install or update Afterglow

Read the project's `AGENTS.md` and `README.md`. Inspect the finished build in `chromium/src/out/Local` by default. Check the architecture, version, and modification times of the resource packs and main shared library. If a build is running, wait for it to finish before packaging.

An app update leaves the checkout and patches untouched. There is no need to switch branches, pull changes, edit source files, or export patches. Follow the project's build process only if the user asks for a rebuild.

## Validate or install

Run one of these commands from the repository root. For a different build, append `--out "$build_directory"` with the actual output path.

```sh
# Package and test in a temporary directory.
python3 -B .agents/skills/afterglow-install/scripts/install.py

# Run the same checks and install in /Applications/Afterglow.app.
python3 -B .agents/skills/afterglow-install/scripts/install.py --install
```

If Afterglow needs to quit, confirm the user has agreed, identify the instance by its full app path, quit normally, and wait for the profile lock to clear. Leave other test instances running. Never delete lock files or force a personal session to quit.

For component builds, the script follows Mach-O dependencies and copies the required shared libraries into the framework's `Libraries` directory. It adjusts the staged Crashpad handler's load paths and applies an ad hoc signature if needed. The original build stays intact.

The test uses a fresh, isolated profile to check startup, runtime paths, workspace initialization, and clean shutdown. The installer saves the previous app and a copy of the closed profile in the private rollback directory it prints. Preserve the user's default browser, Dock, Keychain, and migration choices.

## Verify and recover

Launch the installed app by its full path. Check the running executable path, sidebar, existing profile, and version. Investigate any lock or validation error before retrying.

If the app fails to start, quit the affected instance, keep the failed bundle for diagnosis, and restore `Afterglow.app.previous` as `/Applications/Afterglow.app`. Before restoring the entire previous profile, preserve any changes made since the upgrade and confirm that the user wants to roll back their data.

Report the installed path, version, checks, and backup location. The installed copy is a snapshot. Later builds require another installation.
