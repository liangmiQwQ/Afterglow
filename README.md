# Afterglow

Afterglow is a desktop browser built with Electron, SolidJS, TypeScript and Vite+. It organizes tabs into Spaces and lets you preview links before deciding whether to keep them.

## Run on macOS

Use Node.js 26 and the [Vite+ CLI](https://viteplus.dev/). The repository pins pnpm in `package.json`.

```sh
vp install
vp run dev
```

The development command builds the renderer, Electron main process and preloads, then launches the app. Run it again after editing the source. Use `vp run start` to reopen the last build.

Run `vp run package` to create a local app bundle in `release/`. On macOS the command signs the bundle ad hoc and verifies it locally. On Apple silicon, open `release/Afterglow-darwin-arm64/Afterglow.app`. The bundle declares HTTP and HTTPS support. It leaves the system default browser unchanged.

## Try a browsing session

1. Press **⌘T** and enter `example.com`. Use **⌘D** to pin it. Double-click the row to rename it.
2. Follow the link to another site. It opens in Peek. Press **Esc** to return to the pin, **⌘O** to keep the preview in Today, or click **Open in Split** to compare both pages.
3. Choose **New Space** from the sidebar’s **+** menu. Give it a name, pick a profile and adjust the theme. An empty Space can keep the current document visible without copying the tab into its list.
4. Open the Command Bar and type `new folder`. Name the folder, select a tab and type `move to` followed by the folder name. Use `reset tab` on a pin to return to its saved URL.
5. Close a Today tab and open **Library → Archived Tabs** to restore it. Closing a pin or Favorite leaves the saved entry available.

## Search and Little Afterglow

Type `x.c` in **⌘T**. Afterglow selects the remaining `om`. Return reuses an open X home page in the same profile, Down then Return searches for the literal query, and Tab enters X search. Backspace in an empty site search restores the prefix. The Command Bar also recognizes YouTube, GitHub, Wikipedia, Google, DuckDuckGo, MDN, npm and Stack Overflow. Suggestions from the web are off by default. In **Settings → General** you can choose Google or DuckDuckGo to receive text as you type, independently of the search engine used on Return.

**⌥⌘N** opens a launcher near the top right. Enter an address to expand it into a reading window. **⌘L** edits its URL and **⌘[** goes back within that window. **⌘O** sends the current URL to the named Space. Use the disclosure arrow to pick another Space, or **⌘W** to close the window and leave the original page alone.

**Settings → Links** includes an optional system-wide ⌥⌘N shortcut while Afterglow is running. It starts off to avoid taking the shortcut from another app. External links routed to Afterglow use Little Afterglow by default. **Air Traffic Control** can direct matching URLs to specific Spaces.

## Keyboard and pointer controls

| macOS shortcut               | Action                                                                   |
| ---------------------------- | ------------------------------------------------------------------------ |
| ⌘T · ⌘L                      | Start a fresh search or edit the selected page’s address                 |
| ⌘D                           | Move a tab between Today and the pinned section                          |
| ⌘S · ⇧⌘D                     | Toggle the sidebar or the toolbar                                        |
| ⌘1–8 · ⌘9                    | Select a tab in sidebar order or jump to the last tab                    |
| ⌃Tab · ⌃1–9                  | Switch between recent tabs or select a Space                             |
| ⌘W · ⇧⌘T · ⇧⌘K               | Close the selection, restore one archived tab or clear Today             |
| ⌃⇧= · ⌃⇧1–4 · ⌃⇧−            | Add, focus or remove a split pane                                        |
| ⌘-click · ⇧-click · ⌥⌘-click | Open a link in the background, another window or Little Afterglow        |
| ⌥⌘N · ⌘O                     | Open a compact window or promote its page to a Space                     |
| ⇧⌘N                          | Open a separate Incognito window                                         |
| ⌥⌘← · ⌥⌘→                    | Move between adjacent Spaces, also available by swiping over the sidebar |
| ⇧⌘C · ⌥⇧⌘C                   | Copy a cleaned URL or a Markdown link                                    |
| ⌃D · ⌥⌘I                     | Toggle Developer Mode for the site or show and hide docked DevTools      |
| ⌥⌘C · ⌥⌘J                    | Inspect an element or toggle the JavaScript Console                      |
| ⌥⌘U                          | Open the current HTTP or HTTPS page’s source in a new tab                |
| ⇧⌘J · ⇧⌘L · ⌘,               | Open Downloads, Library or Settings                                      |

Use **Settings → Shortcuts** to resolve conflicts with a website. **Use Both** sends the first press to the website and a quick second press to Afterglow. In **Settings → Links**, enable Shift-click previews or route incoming links by URL. Rules are evaluated in list order.

Hover over a link or reach it with Tab to preview its destination at the bottom of the page. Localhost and loopback addresses start in Developer Mode. Each profile remembers the setting by hostname. Drag the divider to resize DevTools and double-click to reset it. The source viewer uses Chromium’s syntax highlighting and supports Line wrap for the current document.

## Verify a change

```sh
vp run check
vp run test
vp run build
vp run smoke
```

- `check` runs Vite+ checks and TypeScript. Oxlint loads `eslint-plugin-solid` through `jsPlugins` in `vite.config.ts`.
- `test` runs the Vitest cases for workspace state, URL handling, site shortcuts and suggestion filtering.
- `smoke` launches the built browser with a temporary user directory and serves local test pages. It exercises completion, link previews, DevTools focus, source wrapping, pin motion, Peek, split panes, window and Space changes, downloads, settings and profile isolation. It requires a graphical desktop. To exercise the packaged app, set `AFTERGLOW_EXECUTABLE` to its executable path.

## Local data and limitations

The main window stores the workspace, including URLs and archived tabs, in local browser storage. Normal windows share the workspace. Each profile has its own persistent Electron partition for cookies and site storage and its own Favorites. Profiles share workspace metadata. There is no cloud sync. Download history lasts for the running session.

Incognito windows use separate in-memory sessions for the browser interface and guest pages. They do not sync with the normal workspace or request live suggestions. Files saved to disk remain after closing a window. Little windows opened from the normal workspace use the originating Space’s profile.

The browser follows the recorded [Arc for macOS workflows](https://github.com/liangmiQwQ/arc-research). The sidebar and Command Bar use the macOS system font with bundled Inter Variable as a fallback. Tab moves, Space transitions and Peek respect Reduce Motion. Quick Control-Tab switches immediately. Drag thresholds, hover timing, command ranking and automatic archiving use local defaults. Picture in Picture floats inside the browser window.

A fresh workspace starts with a single Space and a hidden Favorites hint. The old single Personal starter layout also adopts these defaults if its theme is unchanged and it has no pins or Favorites. Your tabs and archive stay in place. You can bring back the hint or enable a landscape in General settings.

This is a development build for macOS. It has no notarization or automatic updates. Web content runs in sandboxed guests, with site permission requests limited to fullscreen. Some sign-in popups and sites requiring camera, microphone or location access will not work.
