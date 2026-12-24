# WebUI performance and browser stability, 24 December 2026

The baseline was the local Apple Silicon build on macOS 26.7.3, Xcode 27.3, Chromium 159.0.8154.113 (`d5259508ce`), `out/Local`, component linking and `is_debug=false`. The outer checkout was on `main` at `4d50d0b`, nine commits ahead. The Chromium checkout was detached with 215 changed paths. The starting tree included work on the macOS and menu patches, appearance, panels, CSS, one material call and an interaction test. These changes were held constant for the browser comparisons and excluded from this commit. No installed application or personal browser profile was used.

## One frame per invalidation scope

`ui/src/frame_task.ts` supplies a cancellable frame task owned by a view or gesture. `request()` coalesces requests on the owner's window. The callback reads current state and releases its handle before painting, so an invalidation during paint can schedule the next frame. `cancel()` drops unneeded work. `flush()` delivers pending work synchronously and cancels the scheduled callback. Zero is a valid frame identifier.

- Keep persistent model changes on the normal workspace path. A full draw cancels narrower frame requests and re-renders their current state. A tab selection can flush the pending frame in a microtask when macOS suspends background frames.
- Use independent Lit roots for command results and the switcher. Selection, provider results and preview images stay local. Opening or closing an overlay still updates focus, inert state, keyboard bindings, layout and transition classes together. The two stable `display:contents` hosts cost two DOM elements.
- Keep only one command ranking until input, provider data or workspace state changes. Clear it even before a queued full draw so a fast Return cannot reuse a previous workspace action. Keep provider IDs and the existing explicit-selection rules.
- For a gesture, keep input sampling and gesture thresholds synchronous. Coalesce visual writes, flush a final thumb position and discard a cancelled pose. Pen samples are path data and must remain ordered. Do not defer native focus, tab activation or search submission to an animation frame.
- Settings owns its own window clock. Replacing or closing that window cancels its frame. Child tasks never depend on a hidden parent receiving a frame.

Verify the lifecycle in `frame_task.test.ts`, command input in `WebUIBrowserTest.CommandBar*`, switcher and split behavior in the workspace tests, and the cost of repeated updates with `MANUAL_CommandFrameCost`. The architecture applies to transient UI that can repaint from current state. It is unsuitable for durable events or motion that must integrate every sample.

## Implemented performance changes

All 60 changes below are implemented. Thirteen fall within timed workloads, 23 have a behavior check or a code invariant, and 24 still need a dedicated profile. Each row identifies an observable source of work in the starting code and the implemented change. Paths below are relative to `ui/src`. **Frame** and **Load** indicate a path exercised by a timed workload, whose result is measured as a whole. **Check** indicates a deterministic regression check or an invariant verified in code. **Profile** marks a remaining measurement on real hardware or a particular interaction. The latter rows are implemented, with individual performance impact still unmeasured.

| ID | Location | Work removed or bounded | Evidence or next check |
| --- | --- | --- | --- |
| P01 | `afterglow.ts refreshCommand` | Hover and provider replies used to redraw the full workspace. Paint just the command root. | Frame, mutation count |
| P02 | `afterglow.ts refreshSwitcher` | Selecting another preview or receiving its image used to repaint the stage and sidebar. Update the switcher root alone. | Profile, hold Control and cycle |
| P03 | `afterglow.ts showSwitcher` | Repeated show requests could recapture all previews. Cancel the delay and ignore an already visible switcher. | Check, one capture batch per opening |
| P04 | `afterglow.ts endSwitch` | Pending image promises retained the old map and every completed image. Clear it before replacing it. | Profile, close during captures |
| P05 | `afterglow.ts switcher` | Pointer movement inside the selected button scheduled redundant paints. Ignore the same index. | Check, compare indices |
| P06 | `afterglow.ts switcher` | Each split repeated the membership scan for icons, title and count. Group once per render only when needed. | Profile, six multi-pane previews |
| P07 | `session_restore.ts switcherTabs` | The switcher built an unbounded ordered map and sliced it. Stop at six distinct live groups and bound the fallback too. | Load, stale entries and duplicate panes |
| P08 | `afterglow.ts sidebarSwipe, refresh` | A swipe material paint could run before a pending full paint that recomputes material. The full draw takes ownership. | Check, cancel pending subtask |
| P09 | `preferences.ts refresh, pagehide` | A closed popup could retain pending work and a document through the old frame. Cancel on replacement and teardown. | Check, independent fake clocks |
| P10 | `afterglow.ts draw` | Avoid reflecting the page container's inert property when its state is unchanged. | Frame, DOM attributes |
| P11 | `afterglow.ts draw, stage.ts paneCenter` | Address editing recomputed editor bounds while locating the pane center. Read bounds once and reuse them in local paints. | Profile, edit an address in a developer split |
| P12 | `afterglow.ts draw` | Computing the pane count allocated a one-element array for the common unsplit case. Derive it directly. | Check, blank, single and split counts |
| P13 | `command_bar.ts results` | Completion, navigation and rendering repeatedly ranked identical inputs. Share one invalidatable result set. | Frame, pending suggestions and selection tests |
| P14 | `command_bar.ts navigate, reset` | Key repeats queued multiple scroll callbacks targeting the same final selection. Coalesce and cancel on reset. | Check, rapid arrows then Escape |
| P15 | `command_bar.ts updateSuggestions, select` | The 175 ms provider fallback survived a successful response or explicit choice. Cancel it on resolution, selection or reset. | Check, pending suggestions test |
| P16 | `command_bar.ts matches` | Searching allocated an array of title and aliases per action, even for an empty key. Short-circuit and search existing fields. | Frame, action mode |
| P17 | `command_bar.ts destination` | All actions scanned Space names. Only a Space action needs that lookup after the pin case. | Frame, action mode |
| P18 | `command_bar.ts matches` | Sorting preferred commands called both `includes` and `indexOf` on the priority list. Use the index once. | Check, retain fallback rank |
| P19 | `command_bar.ts matches` | Combining recent and saved tabs built a full temporary concatenation. Insert directly into the ordered set. | Profile, large command search |
| P20 | `command_history.ts pageMatcher` | Per-candidate scheme tests and prefix/suffix construction now run once per query. | Load, keyword ranking |
| P21 | `command_history.ts pageMatcher` | Splitting each URL allocated a one-element array. Slice only if a query or fragment exists. | Load, keyword ranking |
| P22 | `command_history.ts historyMatches, displayLocation` | Host and label extraction reparsed each visit. Reuse the parsed host and path. | Load, redirect and keyword tests |
| P23 | `command_history.ts historyMatches` | Empty provider results still built a matcher, candidates and sorting state. Return an empty result directly. | Check, empty history |
| P24 | `command_matches.ts knownWebsite` | Completion parsed each tab twice to validate it. Use a single nullable URL and retain credential checks. | Load, last matching tab |
| P25 | `command_matches.ts knownWebsite` | The entered host was recomputed for deep-path candidates. Determine it once before the loop. | Check, host and path completions |
| P26 | `command_matches.ts tabMatches` | Each matching split filtered the entire workspace. Build a lazy group index and preserve pane order. | Load, five groups from 1,200 tabs |
| P27 | `workspace.ts pageLabel` | A display label performed a validation parse and a second host parse. Use one parse with the original fallback. | Check, malformed and hostless addresses |
| P28 | `workspace.ts cleaned` | Tracking cleanup parsed addresses without parameters. Return early if no question mark exists. | Check, link cleaning tests |
| P29 | `workspace.ts address` | Address validation repeated the parse used for protocol checks. Validate the returned URL object. | Load, history and local address tests |
| P30 | `permissions.ts sync` | Idle frames searched for both chip types without a pending chip or tracked anchor. Skip this scan when empty. | Frame, idle workspace |
| P31 | `permissions.ts sync` | Each width transition created a new media query. Reuse the live reduced-motion query. | Profile, toggle reduced motion |
| P32 | `permissions.ts sync` | A completed width animation remained on the tracked anchor. Release it on completion. | Profile, inspect retained animations |
| P33 | `stage.ts toggleExpanded, updateSecurity, dock callback` | Temporary layout and security updates called the workspace writer. Request only a visual refresh and ignore stale verdicts. | Check, no writer call in these callbacks |
| P34 | `stage.ts sync, session.ts LivePage` | Automatic PiP parsed the same page on successive draws. Cache origins by exact URL and share parsing with Boosts, retaining their stricter checks. | Check, parsed URL origin test |
| P35 | `stage.ts sync` | PiP exceptions were linearly searched per page. Build one lookup per enabled, nonempty pass. | Profile, many live pages and exceptions |
| P36 | `stage.ts sync` | A new potentially large origin-plus-CSS string was constructed per page. Compare the two fields directly. | Profile, long Boost stylesheets |
| P37 | `stage.ts sync` | Common link gesture flags were recomputed for each page. Hoist them and add only the per-tab toolbar offset. | Check, preserve bit encoding |
| P38 | `stage.ts sync, devtools_dock.ts dockTools` | Reassigning identical DevTools `cssText` reprocessed layout declarations. Cache the most recent geometry. | Profile, docked developer tools |
| P39 | `stage.ts sync` | Docked tools received redundant inert writes even with identical visibility. Update only on transition. | Profile, Peek over tools |
| P40 | `stage.ts resize` | Every split movement marked the workspace dirty. Redraw the provisional split and persist on release. | Check, cancel restores the origin |
| P41 | `split_layout.ts dragDivider` | Movement outside a clamped range kept writing weights and repainting. Report whether weight actually changed. | Check, clamp and reversal test |
| P42 | `stage.ts resizeKey` | Irrelevant keys and Enter read layout before key dispatch. Filter them before the geometry read. | Check, direction-specific keys |
| P43 | `stage.ts dragPeek` | Every sampled pointer position wrote CSS to the stage. Apply one pose per frame while testing all gesture distances. | Profile, high-rate pointer input |
| P44 | `controls.ts trackPointer` | Native release and lost-capture timers retained completed gestures. Bound each fallback and clear both on abort. | Profile, cross a window then release |
| P45 | `sidebar.ts resize` | Sidebar resizing repeatedly scheduled persistence. Commit a changed final width or dock state once, restoring cancelled state locally. | Profile, continuous resize |
| P46 | `sidebar.ts checkScroll` | Non-overflowing lists read selection and list rectangles. Skip both reads and reset direction. | Check, no overflow |
| P47 | `sidebar.ts checkScroll` | An empty scroll range started an 850 ms fade timer. Cancel it and remove the scrolling state on collapse. | Profile, close tabs while scrolling |
| P48 | `sidebar.ts dragThumb` | Each move reread scroll extents. Capture the scroll-to-track ratio when scrubbing starts. | Profile, long tab lists |
| P49 | `sidebar.ts dragThumb` | Unbounded scroll writes generated extra events. Apply the latest target per frame and flush the release position. | Check, frame burst and flush tests |
| P50 | `sidebar_motion.ts beforeRender` | Hidden or reduced-motion draws built a layout signature they could not animate. Drop it and prime again when visible. | Profile, hide and restore sidebar |
| P51 | `sidebar_motion.ts updateLayout` | Each ordinary draw allocated a new flat snapshot and scanned it again. Compare in place, truncate removed rows and skip unchanged geometry. | Profile, title updates on many tabs |
| P52 | `sidebar_motion.ts enter` | The latest entry animation retained its target after completion. Release on finish or cancellation, checking animation identity. | Profile, rapid Space reversals |
| P53 | `sidebar_motion.ts follow` | Repeated equal edge pulls wrote the same ring CSS and armed state. Update only on change. | Profile, swipe in a middle Space |
| P54 | `sidebar_motion.ts beforeRender` | Removing previews and inserting a clone preceded width and scroll reads. Take the reads before mutating the list. | Profile, reverse a partial swipe |
| P55 | `library.ts clearBadge` | Replaced badges left thumbnails in the cache and removals left expiry work. Evict the previous preview and cancel its timer. | Profile, consecutive short downloads |
| P56 | `library.ts changed, downloadRemoved` | A late notification could re-add a completed identifier to the started set. Clear the latest pointer on completion and removal. | Check, terminal event ordering |
| P57 | `library.ts indicator, progressTitle` | Both render paths materialized all transfers. Inspect size directly and stream values into `overallProgress`. | Check, byte-weighted iterator test |
| P58 | `easel.ts checkpoint, library_items.ts copyDrawing` | Structured cloning serialized the drawing on every checkpoint. Copy flat records and share immutable strings. | Check, mutate both records after snapshot |
| P59 | `easel.ts draw` | Multiple samples rounding to the same pixel grew the SVG path. Skip identical consecutive rounded points. | Profile, stylus at subpixel increments |
| P60 | `easel.ts move` | Dragging a sticky note against a boundary kept repainting unchanged coordinates. Compare the bounded position first. | Profile, drag beyond a corner |

## Native failures and fixes

The initial screen used 55 isolated `WebUIBrowserTest` cases, one action or presentation per process. The harness used a test clipboard, an embedded local HTTPS server and synthetic UI data. **45 processes crashed**. Fifteen received SIGSEGV, 26 failed a CHECK or NOTREACHED and four failed a DCHECK. Eight controls survived. The other two probes incorrectly expected QR and Send Tab to be enabled before insertion. Both were disabled in both builds, and neither is counted. The same 45 triggers survived on the patched build. The compact permanent regressions below cover all of those triggers, verify the disabled states and check that a real tab works after insertion. Grouped tests stop at the first process crash if run on old code. For individual before/after reproduction, invoke a single listed action per test process.

Count one issue for each distinct failing operation below. Cut, copy and paste share one edit dispatch problem. Pin and unpin are one toolbar problem. Back and forward are one history traversal problem. Shopping actions seen with and without a tab are counted once per feature. Four DCHECK-only cases are documented separately. This gives **35 fixed failure cases**. They share several causes, especially a missing active tab and the absence of a Views toolbar. The count describes failing operations. Root causes overlap and everyday incidence is unknown. None of the old failures already fixed in `STABILITY_AUDIT.md` contribute to this count.

Native paths are relative to `chrome/browser/ui`. Test names refer to `webui_browser/webui_browser_browsertest.cc`. Where shown, line numbers refer to the pre-change source. Signal means SIGSEGV. An action name is the suffix of its `kAction` identifier.

### A live page in a WebUI window

Open a second HTTPS page, resolve the enabled item under its window's `BrowserActions` root and call `InvokeAction`. These probes intentionally deliver actions that might normally have lost their visible affordance, such as a payment bubble after navigation. `PageActionsAfterTabSwitch` checks the page and tab count after stale callbacks.

| ID | Operation and original failure | Implemented behavior and test |
| --- | --- | --- |
| C01 | Cut, Copy, Paste • `browser_actions.cc` 2450, 2467, 2484 checked a missing BrowserView | Preserve Views editing and forward macOS editing only to the owning active key window. `EditActionsWithoutToolbar` checks process survival and the selected page. |
| C02 | ShowMemorySaverChip • `memory_saver_bubble_controller.cc` 52 checked a missing BrowserView | Resolve the shared WebUI anchor and avoid duplicate bubbles. `SidebarMemorySaver` checks a visible dialog and destruction. |
| C03 | ShowCookieControls • `browser_actions.cc` 1667 required a native toolbar | Check current chip eligibility and let the cookie coordinator use the tab's window anchor. `PageActionsAfterTabSwitch` |
| C04 | PinActionToToolbar, UnpinActionFromToolbar • `browser_actions.cc` 2335, 2358 checked a missing BrowserView | Only update the native pinned-actions container when it exists. `PageActionsAfterTabSwitch` |
| C05 | ShowCollaborationRecentActivity • `browser_actions.cc` 2204 required native controls before resolving the group | Recheck group, coordinator and available anchor. `PageActionsAfterTabSwitch` |
| C06 | OffersAndRewardsForPage • `browser_commands.cc` 2239 checked an absent offer controller | Reshow only a current visible offer. `PageActionsAfterTabSwitch` |
| C07 | SaveCreditCardForPage • signal in `chrome::SaveCreditCard` with no card prompt | Validate the active card controller and icon. `PageActionsAfterTabSwitch` |
| C08 | SaveIbanForPage • signal in `chrome::SaveIban` with no bank prompt | Check the IBAN controller and its icon before reshowing. `PageActionsAfterTabSwitch` |
| C09 | SaveAutofillAddress • signal in `chrome::SaveAutofillAddress` without an address flow | Check for an active address bubble before clicking. `PageActionsAfterTabSwitch` |
| C10 | AutofillMandatoryReauth • signal dispatching to a missing mandatory reauthentication controller | Check current controller and icon in `browser_actions.cc` before queuing. `PageActionsAfterTabSwitch` |
| C11 | CommerceDiscounts • `discounts_page_action_view_controller.cc` 83 required nonempty discounts. Also failed before first insertion. | Check active tab, page controller, commerce helper and available discounts. `PageActionsAfterTabSwitch` and `ActionsBeforeFirstTab` |
| C12 | CommercePriceInsights • `commerce_ui_tab_helper.cc` 381 required a registered entry. Also failed without a tab helper. | Require the current tab and a helper advertising the insights icon. Same two tests as C11. |
| C13 | ShowJsOptimizationsIcon • `browser_actions.cc` 1005 checked a missing BrowserView | Resolve a real anchor and current optimizer controller. `SidebarOptimizer` verifies a visible widget and close. |
| C14 | ManagePasswordsForPage • `password_bubble_view_base.cc` 190 reached NOTREACHED with inactive state 0 | Reject an inactive model before promotion and presentation. `PageActionsAfterTabSwitch` |

### Actions delivered before the first tab

`ActionsBeforeFirstTab` creates a normal second browser window, verifies the empty selection and injects deliveries synchronously before the first insertion. The ID-based command controller already checks selection. An enabled `ActionItem` can be invoked directly and bypass that controller. `browser_actions.cc BindTabAction` now checks deletion and active-tab state at invocation for 39 tab-dependent bindings. Window-level commands remain available. The regression verifies that these callbacks leave the empty window intact, then inserts a tab, navigates and opens and closes Find. The test establishes the failure under that ordering. It does not establish how often a menu or keyboard event can arrive in this interval.

| ID | Operation | Downstream failure prevented by the dispatch check |
| --- | --- | --- |
| C15 | Federation | Signal accessing the active tab's unowned data host for the account selector |
| C16 | ShowZoomBubble | Signal updating zoom visibility via a missing tab controller |
| C17 | VirtualCardEnroll | `browser_actions.cc` 1090 checked the tab before looking up enrollment |
| C18 | FilledCardInformation | `browser_actions.cc` 1123 checked the tab before displaying filled-card details |
| C19 | ShowIntentPicker | `bookmark_utils.cc` 147 required contents to compute a launch URL |
| C20 | ShowFileSystemAccess | `file_system_access_bubble_controller.cc` 28 required contents to locate access grants |
| C21 | SplitTab | Signal testing `IsSplit` on an absent selected tab |
| C22 | ShowPasswordsBubbleOrPage | `passwords_model_delegate.cc` 11 required contents to choose a password destination |
| C23 | CopyUrl | Signal extracting a URL in `chrome::CopyURL` |
| C24 | Stop | Signal stopping navigation in `chrome::Stop` |
| C25 | Back, Forward | `browser_commands.cc` 679 checked the current tab and `chrome::GoForward` signalled on an absent target |
| C26 | SavePage | `browser_commands.cc` 2422 required a current tab to save |
| C27 | RouteMedia | `chrome_browser_main_extra_parts_views.cc` 131 checked contents when routing a source |
| C28 | Reload | `browser_commands.cc` 757 required an active tab for reload. The regression also covers both cache variants. |

Four more crash paths were observed with DCHECKs active. SharingHub and SharingHubScreenshot looked up WebContents user data without contents (`web_contents_user_data.h` 57). Find used a null contents key at line 80. OpenCurrentUrl reached `browser_navigator.cc` 1035 with an empty URL. In addition to the dispatch check, `chrome::OpenCurrentURL` rejects missing or invalid navigation parameters on a live WebUI tab. These four are outside the 35. No global assertion setting, watchdog or reporting behavior changed.

### Non-command presentations and ownership

| ID | Operation and original failure | Implemented behavior and test |
| --- | --- | --- |
| C29 | Idle policy warning • signal accessing the app menu in `views/idle_bubble.cc` | Use the WebUI anchor when needed, preserve the close callback if no host remains. `SidebarIdlePolicy` |
| C30 | Storage pressure for a synthetic origin • signal in `StoragePressureBubbleView::ShowBubble` | Use the active window's anchor and require a parent before creating a widget. `SidebarStoragePressure` |
| C31 | Install a crash overlay for an embedded tab • `sad_tab_controller.cc` 32 checked for a BrowserView | Treat an embed without a native overlay host as unattached and preserve controller ownership across a move. `EmbeddedSadTab` exercises detach and reinsertion. This test simulates the crash UI, without killing a renderer. |
| C32 | Update recommendation • signal in `RelaunchRecommendedBubbleView::ShowBubble` | Fall back to a WebUI anchor and observe a widget only if creation succeeded. `SidebarRelaunch` |
| C33 | Extension dialog • signal resolving a default toolbar anchor in `extension_dialog_utils_views.cc` | Use an available WebUI anchor or the owning native modal parent. `SidebarExtensionDialog` |
| C34 | Focus a hosted application tab in a normal window • `web_app_launch_utils.cc` 987 checked for a BrowserView | Activate via the browser window interface after selecting the requested index. `ActivateHostedAppTab` |
| C35 | Read a closed side panel • signal in `WebUIBrowserSidePanelUI::GetWebContentsForId` | Require a matching current key and embedded WebView. `ReadClosedSidePanel` checks queries on both sides of a close notification. |

Other defensive changes are uncounted. Validate replacement panel contents before detaching the previous view, finish a close locally if the page is gone, and recheck the host before forwarding activation, fullscreen, bookmark, focus, reload and panel callbacks. These protections address possible lifetime races without claiming another reproduced crash. Valid live payment, collaboration and AppKit responder flows still need interactive coverage. The clipboard test verifies safe delivery. A complete system paste round trip remains unverified.

## Measurement protocol and results

Run `just ui` and `AFTERGLOW_JOBS=11 just build`. The native recipe invokes a macOS test using `Path.hardlink_to`. On this Mac the system Python lacked that method. The local depot_tools interpreter (Python 3.11.9) worked with the original recipe.

```sh
PATH="$PWD/depot_tools/$(cat depot_tools/python3_bin_reldir.txt):$PATH" AFTERGLOW_JOBS=11 just native

(cd chromium/src && out/Local/afterglow_browser_tests \
  --gtest_filter=WebUIBrowserTest.MANUAL_CommandFrameCost \
  --run-manual --enable-precise-memory-info --js-flags=--expose-gc \
  --headless --no-proxy-server '--screen-info={3024x1964 devicePixelRatio=2}' \
  --disable-notifications --mute-audio --test-launcher-print-test-stdio=always \
  --test-launcher-jobs=1 --test-launcher-retry-limit=0 --gtest_repeat=3)

(cd ui && AFTERGLOW_MEASURE=1 vp test run tests/workspace_load.test.ts)
```

Use the same workload on each side. For a pre-change comparison, add only the `MANUAL_CommandFrameCost` fixture and its command-line include to the starting native test file and copy `workspace_load.test.ts` to the starting UI. Build the same targets. Keep the same desktop, dimensions, test flags and pre-existing edits. The native launcher makes a temporary profile and the test server provides the page. These test-only GC flags do not belong in an everyday browser launch.

### Command bar

Each process warms one cycle, then opens the bar, switches to action mode, selects the first three rows in rotation over 24 frames, verifies each highlight, closes the bar and waits eight frames. Repeat eight times, giving 192 measured intervals per process. Each column below is the median of three runs. There were 576 intervals on each side.

| Metric | Starting | Patched |
| --- | ---: | ---: |
| Frame interval p50 / p95 / p99, ms | 16.7 / 16.7 / 16.8 | 16.7 / 16.7 / 16.8 |
| Intervals above 25 ms across three runs | 0 | 0 |
| Time from frame timestamp through layout read p50 / p95 / p99, ms | 3.1 / 3.8 / 4.1 | 2.7 / 3.2 / 3.3 |
| Body child-list and attribute mutation records, eight cycles | 936 | 744 |
| Document elements after warm-up and after each close | 291 | 293 |
| Used JS heap after warm-up GC, bytes | 5,763,880 | 5,417,949 |
| Used JS heap after final GC, bytes | 6,150,752 | 5,977,975 |
| Median within-run heap increase, bytes | 386,872 | 560,014 |

The per-run p95 layout-read observations were 3.8, 3.8, 3.8 ms and 3.1, 3.2, 3.3 ms. The end-of-run heap samples were 6,145,616 / 6,150,752 / 6,181,060 and 5,977,979 / 5,977,975 / 5,977,963 bytes. The observed work window shortened by about 16% at p95 and mutation records fell 20.5%. The layout read includes scheduling delay and any forced style or layout work before the read. Compositing, GPU presentation and end-to-end input latency are outside that interval. The headless display used a timer fallback. This workload showed no measurable change in frame cadence or slow-frame count.

The short run ended with a 2.8% smaller JS heap, but the patched run started lower and allocated more between warm-up and the first measured cycle. JS heap includes runtime warm-up and the measurement arrays. Element counts exclude detached nodes and shadow trees. Neither metric measures process RSS or proves leak freedom.

### Longer repeated opening and closing

For a paired UI-only comparison, the same rebuilt native test binary ran once per UI snapshot. Only the generated WebUI resources changed between the runs. Append `--afterglow-long-sample --test-launcher-timeout=210000 --ui-test-action-max-timeout=165000` to the browser command and use `--gtest_repeat=1`. There are 64 measured cycles and 1,536 highlight intervals per build.

| Used JS heap in bytes after forced GC | Warm | Cycle 8 | Cycle 16 | Cycle 24 | Cycle 32 | Cycle 40 | Cycle 48 | Cycle 56 | Cycle 64 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Starting UI | 5,770,934 | 6,146,802 | 6,622,186 | 7,249,106 | 7,263,126 | 7,279,190 | 7,292,110 | 7,333,474 | 7,348,362 |
| Patched UI | 5,396,549 | 5,979,147 | 6,040,299 | 6,103,471 | 6,159,791 | 6,190,191 | 6,218,155 | 6,260,343 | 6,275,443 |

The patched 64-cycle endpoint was 1,072,919 bytes lower (14.6%). **Both runs were still growing.** Over cycles 32 to 64 the starting UI added 85,236 bytes and the patched UI added 115,652. The lower endpoint alone cannot establish a lower long-term growth rate. A longer run with retained-object snapshots and separate renderer, browser and GPU process sampling would be needed to attribute that growth. There were 291 and 293 elements after every close. Frame interval p95 was 16.7 ms on each side, with zero intervals above 25 ms. Layout-read p95 went from 4.1 to 3.2 ms and mutation records from 7,488 to 5,952.

### Large workspace

`workspace_load.test.ts` uses synthetic data only, 1,200 tabs in 300 four-pane splits, reversed recency and 300 history rows. Each timed invocation checks the result, warms a batch and takes the median of 11 batches of 30 calls. The table reports the median of three alternating old/new runs under Vite+ and Vitest 5.1.2. Durations are milliseconds per call. The default test asserts correctness without timing thresholds.

| Function and input | Starting | Patched |
| --- | ---: | ---: |
| `switcherTabs`, six recent groups | 0.0412 | 0.0165 |
| `tabMatches`, five split results | 0.0509 | 0.0313 |
| `knownWebsite`, last tab matches | 0.5135 | 0.4597 |
| `historyMatches`, keyword ranking | 0.2926 | 0.1751 |

These are JavaScript function timings. Normal workspace sizes, drawing and IPC can change their share of a UI interaction.

## Verification and scope

| Check | Result |
| --- | --- |
| `just ui` | Generated Chromium bindings, lint, type and format checks passed. The working copy passed 171 tests in 21 files. |
| Staged UI in a temporary export | Vite+ build, source and test checks and 170 tests passed. One pre-existing unstaged interaction test accounts for the difference. |
| `just build` and GN | Development app built. `gn check` passed for the affected actions, commands, bubble, web application and WebUI targets. |
| `just native` with depot_tools Python | SIGINT and SIGTERM shutdown, WebGL and WebGL on WebGPU passed. 56 unit tests and 15 worker tests passed. The browser launcher selected 126 cases, with 125 passing and one feature-gated skip. |
| `WebUIBrowserTest.DiscardEmbeddedBackgroundTab` | Passed separately with `--enable-features=WebContentsDiscard`. The default desktop configuration was left unchanged. |
| Native regressions | The 12 new non-manual regressions passed, including all direct action, window and dialog cases above. |
| Patch transport | `sh tests/workflow.sh` passed. `just save` exported the changes into 050, 053, 055, 058, 059, 060 and 065. The staged 22-patch series applied to the pinned Chromium revision in a separate temporary Git index. All 26 touched native files matched byte for byte. |

Native measurements and integration tests used the existing patched checkout, including its starting local changes. Only patch replay and the separate UI export isolate the exact staged tree. There was no release/PGO build, visible 120 Hz display measurement, system-wide memory comparison or long-running daily profile test. No changes to user animation preferences or application installation were required.
