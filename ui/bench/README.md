# Sidebar row experiment

This benchmark runs in headless Chromium with the generated Chromium Lit bundle and Afterglow CSS. It uses a fresh page for each sample and serves all resources from memory. The browser app has no import from this directory.

From the repository root after `just setup`, run the following commands.

```sh
pnpm --dir ui install --frozen-lockfile
just ui
(cd chromium/src && ../../depot_tools/autoninja -C out/Interface third_party/lit/v3_0:build_min_js)
cd ui
pnpm exec playwright-core install chromium --only-shell
pnpm run bench:rows
```

## What the comparison covers

All three cases mount the real Sidebar around a fixed list of Today tabs. The session and native calls are stand-ins. The two prototypes have the same limited interactions and reuse the existing Lit archive button.

- `sidebar` calls `Sidebar.render(workspaceOutline(state))` on every update, including the existing row cache.
- `lit` gives each row a Lit render target. A title change updates one row. Selection updates the previous and next rows.
- `solid` uses Solid 2 signals and the DOM-based `@solidjs/h` JSX runtime. It flushes pending changes before measuring layout.

The page enforces Trusted Types with only Chromium's `lit-html-desktop` policy allowed. A separate probe checks that the default Solid template helper fails without a TrustedHTML policy. The JSX sample must render without any policy violations. The browser test also checks literal title text, tooltips, accessible names, focus after a title change, keyboard selection, and a single archive request for the right tab.

## Reading the output

Times are milliseconds. Mount includes fixture setup and initial layout. Title and Enter measure synchronous DOM updates through forced layout. Each result is the median of three fresh pages with rotated run order. Each page discards one warmup batch and reports the median of 11 batches of 20 actions, divided by 20. Heap is the increase in used JS heap after garbage collection, in MiB.

One run on Apple Silicon with headless Chromium 161.0.8219.4 and Solid 2.0.6 yielded these medians.

| Tabs | Renderer  | Mount | Title | Enter | Heap MiB |
| ---: | --------- | ----: | ----: | ----: | -------: |
|  100 | Sidebar   |  32.6 | 0.065 | 0.035 |    0.635 |
|  100 | Local Lit |   9.9 | 0.025 | 0.015 |    0.437 |
|  100 | Solid     |  14.1 | 0.035 | 0.015 |    1.022 |
|  500 | Sidebar   |  45.0 | 0.175 | 0.090 |    2.047 |
|  500 | Local Lit |  19.7 | 0.085 | 0.025 |    1.207 |
|  500 | Solid     |  28.3 | 0.095 | 0.020 |    3.277 |
| 1000 | Sidebar   |  58.9 | 0.305 | 0.165 |    3.791 |
| 1000 | Local Lit |  30.3 | 0.170 | 0.045 |    2.078 |
| 1000 | Solid     |  41.8 | 0.175 | 0.025 |    5.964 |

Both prototypes reduce the work per update. Local Lit uses less heap and mounts faster in this sample. Solid has the shortest Enter time at 1000 tabs. Small timing differences can vary between runs.

The production sidebar supports more interactions and renders additional controls. Treat it as context for the two matched prototypes. This exercise excludes native tab activation, paint, drag, editing, audio, Peek, splits and changes to list membership. It cannot establish full browser latency or behavior parity for a migration.
