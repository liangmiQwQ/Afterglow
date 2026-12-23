# Afterglow Agent Guide

Afterglow is a personal Chromium build for a single Apple Silicon Mac.

## Project Overview

The outer Git repository stores recipes, the version pin, build arguments, a numbered series of binary-capable patches, and the Vite+ interface in `ui/`. The ignored `chromium/src` tree has its own Git history. Its local edits can be the only copy of work in progress.

## Toolchain

Use `just` and Python's standard library for checkout and build recipes. Edit the interface in `ui/src/` and use Vite+ with pnpm in `ui/`. Run `just ui` to check the UI against Chromium bindings and run Vitest. The recipes use the local depot_tools checkout for gclient, GN, and autoninja. Run `sh tests/workflow.sh` to exercise the recipes offline.

## Rules

Check the status of both repositories before editing Chromium. Run `just save` after Chromium source changes and review the exported files in `patches/`. The series excludes separate dependency repositories such as V8.

When testing Afterglow, remember to remove the test browser's notification item in System Settings.

If you find AGENTS.md is outdated, please notice users to change in response.

Use existing dependencies and tools. Feel free to add dependencies. Don't reinvent the wheel.

Commit messages and PR titles follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).

Add `.gitkeep` file when creating new empty directory.
