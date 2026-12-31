# Afterglow Agent Guide

Afterglow is a personal Chromium build for a single Apple Silicon Mac.

## Project Overview

The outer Git repository stores recipes, the version pin, build arguments, a numbered series of binary-capable patches, and the Vite+ interface in `ui/`. The ignored `chromium/src` tree has its own Git history. Its local edits can be the only copy of work in progress.

## Toolchain

Use `just` and Python's standard library for checkout and build recipes. Edit the interface in `ui/src/` and use Vite+ with pnpm in `ui/`. Run `just ui` to check the UI against Chromium bindings and run Vitest. The recipes use the local depot_tools checkout for gclient, GN, and autoninja. Run `sh tests/workflow.sh` to exercise the recipes offline.

## Rules

Check the status of both repositories before editing Chromium. Run `just save` after Chromium source changes and review the exported files in `patches/`. The series excludes separate dependency repositories such as V8.

If you find AGENTS.md is outdated, please notice users to change in response.

Use existing dependencies and tools. Feel free to add dependencies. Don't reinvent the wheel.

Commit messages and PR titles follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).

Add `.gitkeep` file when creating new empty directory.

## Browser isolation

Leave the daily browser and its data in `~/Library/Application Support/Afterglow` alone. Only restart it for an approved release update. Reopen `/Applications/Afterglow.app` by full path and verify that the PID in `SingletonLock` runs `/Applications/Afterglow.app/Contents/MacOS/Afterglow`. Never delete the lock or launch a browser by name or bundle ID.

Use the project's isolated test runners. Never open a build from `out/` or `release/` for daily browsing. Other copies default to `Afterglow Dev`, which also belongs to the user. For manual tests, run the test executable directly with `--user-data-dir` and `--breakpad-dump-location` in a private temporary directory, `--no-default-browser-check` and `--disable-notifications`. Test default paths only in an isolated temporary home.

Track test processes by PID and verify their executable and user data paths before controlling them. Quit only the test instances before rebuilding their binaries or cleaning up their temporary files. Preserve the daily browser, Dock entry and default browser settings. Remove only notification entries created by the test browser in System Settings.
