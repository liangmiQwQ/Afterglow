# Afterglow

Afterglow is a desktop browser built with Electron, SolidJS, TypeScript and Vite+. It organizes tabs into Spaces and lets you preview links before deciding whether to keep them.

## Run on macOS

Use Node.js 26 and the [Vite+ CLI](https://viteplus.dev/). The repository pins pnpm in `package.json`.

```sh
vp install
vp run dev
```

The development command builds the renderer, Electron main process and preloads, then launches the app. Run it again after editing the source. Use `vp run start` to reopen the last build.

Run `vp run package` to create a local app bundle in `release/`. On Apple silicon, open `release/Afterglow-darwin-arm64/Afterglow.app`. The bundle declares HTTP and HTTPS support. It leaves the system default browser unchanged.

## Try a browsing session

1. Press **⌘T** and enter `example.com`. Use **⌘D** to pin it. Double-click the row to rename it.
2. Follow the link to another site. It opens in Peek. Press **Esc** to return to the pin, **⌘O** to keep the preview in Today, or click **Open in Split** to compare both pages.
3. Choose **New Space** from the sidebar’s **+** menu. Give it a name, pick a profile and adjust the theme. An empty Space can keep the current document visible without copying the tab into its list.
4. Open the Command Bar and type `new folder`. Name the folder, select a tab and type `move to` followed by the folder name. Use `reset tab` on a pin to return to its saved URL.
5. Close a Today tab and open **Library → Archived Tabs** to restore it. Closing a pin or Favorite leaves the saved entry available.

## Keyboard and pointer controls

| macOS shortcut               | Action                                                            |
| ---------------------------- | ----------------------------------------------------------------- |
| ⌘T · ⌘L                      | Start a fresh search or edit the selected page’s address          |
| ⌘S · ⇧⌘D                     | Toggle the sidebar or the toolbar                                 |
| ⌘1–8 · ⌘9                    | Select a tab in sidebar order or jump to the last tab             |
| ⌃Tab · ⌃1–9                  | Switch between recent tabs or select a Space                      |
| ⌘W · ⇧⌘T · ⇧⌘K               | Close the selection, restore one archived tab or clear Today      |
| ⌃⇧= · ⌃⇧1–4 · ⌃⇧−            | Add, focus or remove a split pane                                 |
| ⌘-click · ⇧-click · ⌥⌘-click | Open a link in the background, another window or Little Afterglow |
| ⌥⌘N · ⌘O                     | Open a compact window or promote its page to a Space              |
| ⇧⌘C · ⌥⇧⌘C                   | Copy a cleaned URL or a Markdown link                             |
| ⌃D · ⌥⌘I                     | Toggle the page’s developer toolbar or open DevTools              |
| ⇧⌘J · ⇧⌘L · ⌘,               | Open Downloads, Library or Settings                               |

Use **Settings → Shortcuts** to resolve conflicts with a website. **Use Both** sends the first press to the website and a quick second press to Afterglow. In **Settings → Links**, enable Shift-click previews or route incoming links by URL. Rules are evaluated in list order.

## Verify a change

```sh
vp run check
vp run test
vp run build
vp run smoke
```

- `check` runs Vite+ checks and TypeScript. Oxlint loads `eslint-plugin-solid` through `jsPlugins` in `vite.config.ts`.
- `test` runs the Vitest cases for workspace state and URL handling.
- `smoke` launches the built browser with a temporary user directory and serves local test pages. It exercises navigation, tab organization, Peek, split panes, window and Space changes, downloads, settings and profile isolation. It requires a graphical desktop. To exercise the packaged app, set `AFTERGLOW_EXECUTABLE` to its executable path.

## Local data and limitations

The main window stores the workspace, including URLs and archived tabs, in local browser storage. Normal windows share the workspace. Each profile has its own persistent Electron partition for cookies and site storage and its own Favorites. Profiles share workspace metadata. There is no cloud sync. Download history lasts for the running session.

The browser follows the recorded [Arc for macOS workflows](https://github.com/liangmiQwQ/arc-research). A new workspace starts with a landscape. After the last tab closes, the empty canvas uses the Space tint unless you enable the landscape in General settings. Quick Control-Tab switches immediately. Drag thresholds, hover timing, command ranking and automatic archiving use local defaults. Picture in Picture floats inside the browser window.

This is a development build for macOS. It has no notarization or automatic updates. Web content runs in sandboxed guests, with site permission requests limited to fullscreen. Some sign-in popups and sites requiring camera, microphone or location access will not work.
