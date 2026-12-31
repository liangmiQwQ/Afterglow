#!/bin/sh
# Exercise the recipes against real shallow clones, without downloading Chromium.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_GLOBAL="$tmp/gitconfig" GIT_ALLOW_PROTOCOL=file
unset AFTERGLOW_JOBS
git config --global advice.detachedHead false
git config --global user.name Test
git config --global user.email test@example.invalid
git config --global "url.file://$tmp/upstream.insteadOf" https://chromium.googlesource.com/chromium/src.git
git init -q "$tmp/upstream"
(
    cd "$tmp/upstream"
    echo original > file.cc
    mkdir -p third_party/node
    touch LICENSE third_party/node/TYPES_LICENSE
    echo 'declare const browser: Browser;' > browser.d.ts
    echo unused > old.cc
    echo /out/ > .gitignore
    mkdir -p tools v8/tools/builtins-pgo
    cat > tools/update_pgo_profiles.py <<'PYTHON'
import sys
from pathlib import Path

assert sys.argv[1:] == [
    "--target=mac-arm", "update",
    "--gs-url-base=chromium-optimization-profiles/pgo_profiles",
]
Path("out/mac-arm.profdata").touch()
PYTHON
    cat > v8/tools/builtins-pgo/download_profiles.py <<'PYTHON'
import os
import sys
from pathlib import Path

assert sys.argv[1:] == [
    "download", "--depot-tools", "third_party/depot_tools", "--check-v8-revision", "--quiet",
]
if os.getenv("FAIL_V8_PROFILE"):
    sys.exit("V8 profile unavailable")
Path("out/v8.profile").touch()
PYTHON
    assets=chrome/app/theme/chromium/mac/Assets.xcassets
    mkdir -p "$assets/AppIcon.appiconset" "$assets/Icon.iconset" tools/mac/icons
    echo chromium > "$assets/AppIcon.appiconset/icon.png"
    echo badge > "$assets/Icon.iconset/icon.png"
    cat > tools/mac/icons/compile_car.py <<'PYTHON'
import sys
from pathlib import Path

catalog = Path(sys.argv[1])
assert (catalog / "Icon.iconset/icon.png").is_file()
assert not (catalog / "AppIcon.appiconset").exists()
icon = catalog.parent / "AppIcon.icon"
(catalog.parent / "Assets.car").write_bytes((icon / "icon.json").read_bytes())
(catalog.parent / "app.icns").write_text("generated")
PYTHON
    git add .
    git commit -qm first
    git tag 1.0.0.0
    echo upstream > added.cc
    git add added.cc
    git commit -qm second
    git tag 1.0.0.1
    echo conflict > file.cc
    git commit -qam third
    git tag 1.0.0.2
)

mkdir -p "$tmp/app/depot_tools" "$tmp/app/patches" "$tmp/app/ui"
cp -R justfile scripts build "$tmp/app/"
cp .agents/skills/afterglow-monitor/scripts/check.py "$tmp/app/monitor.py"
cp .agents/skills/afterglow-upgrade/scripts/check.py "$tmp/app/check_upgrade.py"
cp -R ui/AppIcon.icon "$tmp/app/ui/"
cd "$tmp/app"
mkdir tests
cat > tests/macos_shutdown.py <<'PYTHON'
import sys
from pathlib import Path

app = Path(sys.argv[1])
assert app == Path.cwd() / "out/Local/Afterglow.app"
app.with_suffix(".shutdown-tested").touch()
PYTHON
export PATH="$PWD/depot_tools:$PATH"
echo 1.0.0.0 > chromium_version.txt
# Exercise the monitor without Chromium, installed UI packages or registry access.
python3 -B - <<'PYTHON'
import io
import sys
from contextlib import redirect_stderr, redirect_stdout
from subprocess import CompletedProcess
from unittest.mock import patch

sys.path.insert(0, "scripts")
import afterglow
import monitor

with patch("subprocess.run") as commands:
    def check(stable, *args):
        output = io.StringIO()
        with patch.object(afterglow, "latest_stable", return_value=stable):
            with redirect_stdout(output), redirect_stderr(output):
                monitor.main(args)
        return output.getvalue()

    assert check("1.0.0.0").startswith("current |")
    assert check("0.9.0.0").startswith("ahead |")
    commands.assert_not_called()
    updates = '{"pnpm":{"current":"12.0.0","latest":"12.1.0"}}'
    commands.return_value = CompletedProcess([], 1, updates)
    report = check("1.0.0.1")
    assert report.startswith("update |") and "pnpm 12.0.0 -> 12.1.0" in report
    assert commands.call_args.args[0] == ["vp", "outdated", "--format", "json"]
    assert commands.call_args.kwargs["cwd"] == afterglow.UI
    commands.return_value = CompletedProcess([], 0, "{}")
    assert "UI dependencies | current" in check("1.0.0.1")
    commands.return_value = CompletedProcess([], 1, '{"error":{"message":"offline"}}')
    report = check("1.0.0.1")
    assert report.startswith("update |") and "UI dependency check failed: offline" in report

    commands.reset_mock()
    for stable in ("1.0.0.0", "0.9.0.0", "1.0.0.2"):
        try:
            check(stable, "--upgrade-ui", "1.0.0.1")
        except SystemExit as error:
            assert "newer Mac Stable" in str(error)
        else:
            raise AssertionError("Accepted a stale UI upgrade target")
    commands.assert_not_called()
    try:
        check("1.0.0.1", "--upgrade-ui", "1.0.0.1")
    except SystemExit as error:
        assert "UI dependency upgrade failed: offline" in str(error)
    else:
        raise AssertionError("Continued after a failed registry lookup")
    assert commands.call_count == 1
    commands.reset_mock()
    toolchain = """{
        "vite-plus": {"current":"1.11.1","latest":"1.12.0"},
        "@voidzero-dev/vite-plus-core": {"current":"8.4.0","latest":"8.5.0"},
        "lit-html": {"current":"3.3.0","latest":"3.3.3"},
        "pnpm": {"current":"12.0.0","latest":"12.1.0"}
    }"""
    core = '{"@voidzero-dev/vite-plus-core":{"current":"8.4.5","latest":"8.5.0"}}'
    commands.side_effect = [CompletedProcess([], 1, toolchain), None, None, None, CompletedProcess([], 1, core)]
    check("1.0.0.1", "--upgrade-ui", "1.0.0.1")
    assert [call.args[0] for call in commands.call_args_list] == [
        ["vp", "outdated", "--format", "json"],
        ["vp", "dlx", "-p", "vite-plus@1.12.0", "vp", "migrate", "--no-interactive"],
        ["vp", "up", "--latest", "lit-html", "pnpm"],
        ["vp", "install", "--frozen-lockfile"],
        ["vp", "outdated", "--format", "json"],
    ]
    commands.side_effect = [CompletedProcess([], 1, updates), None, None, CompletedProcess([], 1, updates)]
    try:
        check("1.0.0.1", "--upgrade-ui", "1.0.0.1")
    except SystemExit as error:
        assert "remaining UI updates" in str(error)
    else:
        raise AssertionError("Accepted an incomplete UI upgrade")
PYTHON

cat > depot_tools/gclient <<'SH'
#!/bin/sh
case "$1" in
    config) touch .gclient ;;
    sync) test -f .gclient && test "$2" = --no-history ;;
    *) exit 1 ;;
esac
SH
printf '#!/bin/sh\nexit 0\n' > depot_tools/xcodebuild
cat > depot_tools/vp <<'SH'
#!/bin/sh
set -eu
case "$*" in
    "install --frozen-lockfile") touch installed ;;
    "run build --outDir dist/"*)
        test -f installed
        mkdir -p "$4"
        echo "$4" > "$4/afterglow.js"
        echo navigation > "$4/sidebar.js"
        echo styles > "$4/afterglow.css"
        echo icon > "$4/app.icns"
        ;;
    "run test"|"check") test -f dist/InterfaceUI/afterglow.js ;;
    *) exit 1 ;;
esac
SH
cat > depot_tools/gn <<'SH'
#!/bin/sh
set -eu
test "$1" = gen
test "$3" = --fail-on-unused-args
grep -qx 'target_cpu = "arm64"' "$2/args.gn"
grep -qx 'disable_fieldtrial_testing_config = true' "$2/args.gn"
case "$2" in
    out/Release)
        test -f out/mac-arm.profdata
        test -f out/v8.profile
        grep -qx 'is_component_build = false' "$2/args.gn"
        grep -qx 'is_official_build = true' "$2/args.gn"
        grep -qx 'chrome_pgo_phase = 2' "$2/args.gn"
        grep -qx 'angle_enable_wgpu = true' "$2/args.gn"
        grep -qx 'use_thin_lto = true' "$2/args.gn" ;;
    out/Local|out/Interface)
        grep -qx 'is_component_build = true' "$2/args.gn"
        grep -qx 'is_official_build = false' "$2/args.gn"
        if grep -q 'chrome_pgo_phase = 2' "$2/args.gn"; then exit 1; fi ;;
    *) exit 1 ;;
esac
test -f "${2}UI/app.icns"
grep -q sidebar.js "${2}UI/resources.json"
grep -qx "dist/${2##*/}UI" "${2}UI/afterglow.js"
touch "$2/build.ninja"
SH
cat > depot_tools/autoninja <<'SH'
#!/bin/sh
case "$*" in
    "-C out/Local chrome"|"-C out/Local -j 10 chrome") ;;
    "-C out/Release -j 10 chrome")
        test -f out/Release/build.ninja && touch out/Release/Afterglow.app
        exit "$?" ;;
    "-C out/Local chrome/browser/ui/webui_browser:afterglow_unit_tests chrome/browser/ui/webui_browser:afterglow_worker_tests chrome/browser/ui/webui_browser:afterglow_browser_tests")
        for name in afterglow_unit_tests afterglow_worker_tests afterglow_browser_tests; do
            cat > "out/Local/$name" <<'TEST'
#!/bin/sh
set -eu
test "$2" = --test-launcher-jobs=1
test "$3" = --test-launcher-retry-limit=0
test "$4" = --headless
case "$1" in
    --gtest_filter=*BubbleAnchorUtil*TabsStripServiceMojoTraitsTest.*KeychainKeyProvider*CodeSignCloneManagerTest.*) test "$#" = 4 ;;
    '--gtest_filter=WorkerWatcherTest.*') test "$#" = 4 ;;
    --gtest_filter=WebUIBrowserTest.*WebUIBrowserSurfaceEmbedPixelTest.*WorkspaceMigrationBrowserTest.*AfterglowMenusTest.*)
        test "$5" = --no-proxy-server
        test "$6" = '--screen-info={3024x1964 devicePixelRatio=2}'
        test "$7" = --disable-notifications
        test "$8" = --mute-audio ;;
    *) exit 1 ;;
esac
touch "$0.ran"
TEST
            chmod +x "out/Local/$name"
        done
        exit 0 ;;
    "-C out/Interface chrome/browser/resources/webui_browser:resources third_party/lit/v3_0:build_min_js")
        test -f out/Interface/build.ninja
        exit "$?" ;;
    *) exit 1 ;;
esac
test -f out/Local/build.ninja && touch out/Local/Afterglow.app
SH
chmod +x depot_tools/*

mkdir -p ui/node_modules/.bin
cat > ui/node_modules/.bin/tsc <<'SH'
#!/bin/sh
set -eu
while test "$1" != --outDir; do shift; done
mkdir -p "$2/chromium/src/out"
echo 'interface Browser {}' > "$2/chromium/src/out/api.d.ts"
cd ../chromium/src
printf '%s\n' "$PWD/browser.d.ts" "$PWD/out/api.ts"
SH
chmod +x ui/node_modules/.bin/tsc

just setup
for file in package.json pnpm-workspace.yaml pnpm-lock.yaml; do
    echo "$file" > "ui/$file"
done
TMPDIR="$tmp" python3 -B check_upgrade.py --backup > "$tmp/backup.log"
backup=$(sed -n 's/^Backup //p' "$tmp/backup.log")
for file in package.json pnpm-workspace.yaml pnpm-lock.yaml; do
    cmp "ui/$file" "${backup:?}/ui/$file"
done
just ui

# A fresh CI checkout needs both existing and compiler-emitted declarations.
mkdir -p "$tmp/ci/ui"
cp -R scripts patches chromium_version.txt "$tmp/ci/"
cp ui/chromium-types.zip "$tmp/ci/ui/"
(
    cd "$tmp/ci"
    python3 scripts/ui_types.py
    cmp chromium/src/browser.d.ts "$tmp/app/chromium/src/browser.d.ts"
    grep -qx 'interface Browser {}' chromium/src/out/api.d.ts
    if python3 scripts/ui_types.py 2> error; then exit 1; fi
    grep -q 'existing Chromium checkout' error
    mv chromium restored

    echo 1.0.0.1 > chromium_version.txt
    if python3 scripts/ui_types.py 2> error; then exit 1; fi
    grep -q 'stale' error
    echo 1.0.0.0 > chromium_version.txt
    echo 'diff --git a/api.mojom b/api.mojom' > patches/059-bindings.patch
    if python3 scripts/ui_types.py 2> error; then exit 1; fi
    grep -q 'stale' error
    test ! -e chromium
)

just build | grep -q '/Afterglow.app$'
src=chromium/src
test -f "$src/out/Local/Afterglow.app"
cmp ui/AppIcon.icon/icon.json "$src/out/LocalUI/Assets.car"
cmp ui/dist/LocalUI/app.icns "$src/out/LocalUI/app.icns"
AFTERGLOW_JOBS=10 just build
just native
test -f "$src/out/Local/Afterglow.shutdown-tested"
test -f "$src/out/Local/afterglow_unit_tests.ran"
test -f "$src/out/Local/afterglow_worker_tests.ran"
test -f "$src/out/Local/afterglow_browser_tests.ran"
test ! -e "$src/out/mac-arm.profdata"
test ! -e "$src/out/v8.profile"
cmp "$src/out/Local/args.gn" "$src/out/Interface/args.gn"
cp "$src/out/Local/args.gn" "$tmp/dev.gn"
if FAIL_V8_PROFILE=1 just release > "$tmp/pgo.log" 2>&1; then exit 1; fi
grep -q 'V8 profile unavailable' "$tmp/pgo.log"
test ! -e "$src/out/Release/build.ninja"
AFTERGLOW_JOBS=10 just release > "$tmp/release.log"
grep -q '/out/Release/Afterglow.app$' "$tmp/release.log"
test -f "$src/out/Release/Afterglow.app"
cmp ui/AppIcon.icon/icon.json "$src/out/ReleaseUI/Assets.car"
cmp "$tmp/dev.gn" "$src/out/Local/args.gn"
cp "$src/out/Release/args.gn" "$tmp/release.gn"
just build
cmp "$tmp/release.gn" "$src/out/Release/args.gn"
grep -qx 'dist/ReleaseUI' "$src/out/ReleaseUI/afterglow.js"
grep -qx 'dist/LocalUI' "$src/out/LocalUI/afterglow.js"
mkdir -p "$src/chrome/app" "$src/chrome/browser/ui/webui_browser"
echo branded > "$src/chrome/app/brand.cc"
echo extra > "$src/chrome/BUILD.gn.extra"
echo native > "$src/chrome/browser/ui/webui_browser/handler.cc"
echo other > "$src/chrome/browser/ui/webui_browser/webui_browser.cc.extra"
echo quoted > "$src/chrome/browser/ui/webui_browser/quoted\".cc"
# Exercise the specific paths that must win over chrome/app and webui_browser.
cat > "$tmp/features" <<'FEATURES'
009-strings chrome/app/chromium_strings.grd
015-settings chrome/browser/resources/signin/profile_picker/profile_picker_app.css
020-features chrome/browser/ui/lens/lens_overlay_entry_point_controller.cc
020-features chrome/browser/ui/lens/lens_search_controller.cc
040-macos chrome/browser/chrome_browser_main_mac.h
040-macos chrome/browser/chrome_browser_main_mac.mm
040-macos chrome/browser/lifetime/application_lifetime_desktop.cc
040-macos chrome/browser/mac/code_sign_clone_manager.h
040-macos chrome/browser/mac/code_sign_clone_manager.mm
040-macos chrome/browser/mac/code_sign_clone_manager_unittest.mm
040-macos components/os_crypt/async/browser/keychain_key_provider.h
040-macos components/os_crypt/async/browser/keychain_key_provider.mm
040-macos components/os_crypt/async/browser/keychain_key_provider_unittest.mm
040-macos content/browser/browser_process_io_thread.cc
040-macos third_party/blink/renderer/modules/webgl/BUILD.gn
040-macos third_party/blink/renderer/modules/webgl/DEPS
040-macos third_party/blink/renderer/modules/webgl/webgl_rendering_context_webgpu_base.cc
040-macos ui/gl/init/BUILD.gn
040-macos ui/gl/init/gl_initializer_angle.cc
040-macos ui/gl/init/gl_initializer_angle.h
040-macos chrome/browser/ui/webui_browser/webui_browser_window_mac.mm
040-macos components/remote_cocoa/app_shim/browser_native_widget_window_mac.h
040-macos components/remote_cocoa/app_shim/browser_native_widget_window_mac.mm
040-macos components/remote_cocoa/app_shim/native_widget_mac_nswindow.mm
040-macos components/remote_cocoa/app_shim/native_widget_ns_window_bridge.mm
040-macos content/browser/renderer_host/browser_compositor_view_mac.mm
040-macos chrome/browser/ui/webui_browser/workspace_material_mac.h
040-macos chrome/browser/ui/webui_browser/workspace_material_mac.mm
051-workspace-database chrome/browser/ui/webui_browser/workspace_database.cc
052-workspace-service chrome/browser/ui/webui_browser/workspace_service.cc
052-workspace-service chrome/browser/ui/webui_browser/workspace_handler.cc
053-window chrome/browser/ui/webui_browser/webui_browser_window.cc
054-preferences chrome/browser/prefs/browser_prefs.cc
054-preferences chrome/browser/ui/webui_browser/workspace_preferences.cc
055-extensions chrome/browser/resources/extensions/manager.css
055-extensions chrome/browser/ui/extensions/extension_dialog_utils_views.cc
055-extensions chrome/browser/ui/webui_browser/extension_actions.cc
056-workspace-tests chrome/browser/ui/webui_browser/afterglow_browser_test_utils.h
056-workspace-tests chrome/browser/ui/webui_browser/afterglow_browser_tests_main.cc
056-workspace-tests chrome/browser/ui/webui_browser/workspace_database_unittest.cc
056-workspace-tests content/public/test/browser_test_base.cc
056-workspace-tests ui/views/test/views_test_helper_mac.mm
057-menus chrome/browser/ui/webui_browser/context_actions_mac.mm
057-menus chrome/browser/ui/webui_browser/workspace_menus_mac.mm
058-restoration chrome/browser/ui/webui_browser/workspace_restore.cc
058-restoration chrome/browser/ui/webui_browser/workspace_session.h
058-restoration components/performance_manager/worker_watcher.cc
058-restoration components/performance_manager/worker_watcher_unittest.cc
059-bindings chrome/browser/ui/webui_browser/browser.mojom
060-browser chrome/browser/ui/webui_browser/webui_browser_page_handler.cc
063-downloads chrome/browser/resources/downloads/manager.css
065-bubbles chrome/browser/ui/autofill/payments/chrome_payments_autofill_client.cc
065-bubbles chrome/browser/ui/performance_controls/memory_saver_bubble_controller.cc
065-bubbles chrome/browser/ui/qrcode_generator/qrcode_generator_bubble_controller.cc
065-bubbles chrome/browser/ui/sharing_hub/sharing_hub_window_controller.cc
065-bubbles chrome/browser/ui/views/bubble_anchor_util_views.cc
065-bubbles chrome/browser/ui/views/passwords/password_bubble_view_base.cc
065-bubbles chrome/browser/ui/webid/identity_dialog_controller.cc
070-focus content/browser/media/session/media_session_controller.cc
070-focus content/browser/media/session/media_session_impl.cc
070-focus content/browser/renderer_host/render_frame_host_impl.cc
070-focus content/browser/web_contents/web_contents_impl.cc
075-rendering cc/trees/compositor_commit_data.cc
075-rendering cc/trees/compositor_commit_data.h
075-rendering cc/trees/proxy_impl.cc
075-rendering cc/trees/proxy_impl.h
075-rendering third_party/blink/renderer/core/animation/compositor_animations.cc
075-rendering third_party/blink/renderer/core/frame/web_frame_widget_impl.cc
075-rendering third_party/blink/renderer/core/layout/DEPS
075-rendering third_party/blink/renderer/core/layout/inline/line_break_candidate.cc
075-rendering third_party/blink/renderer/core/layout/layout_view.cc
075-rendering third_party/blink/renderer/core/layout/layout_view.h
075-rendering third_party/blink/renderer/platform/graphics/color.cc
FEATURES
while read -r feature file; do
    mkdir -p "$src/${file%/*}"
    echo "$feature" > "$src/$file"
done < "$tmp/features"
echo staged > "$src/file.cc"
git -C "$src" add file.cc
echo custom > "$src/file.cc"
rm "$src/old.cc"
printf '\000\377' > "$src/new asset"
just save
git -C "$src" show :file.cc | grep -qx staged
test -s patches/010-branding.patch
test -s patches/060-browser.patch
test -s patches/900-local.patch
grep -q 'BUILD.gn.extra' patches/900-local.patch
grep -q 'webui_browser.cc.extra' patches/060-browser.patch
grep -q 'quoted' patches/060-browser.patch
while read -r feature file; do
    grep -Fqx "diff --git a/$file b/$file" "patches/$feature.patch"
done < "$tmp/features"
test ! -e patches/050-navigation.patch
cp -R patches "$tmp/saved"
just save
diff -r patches "$tmp/saved"
# Removing the last file in a group removes just that patch.
rm "$src/chrome/app/brand.cc"
just save
test ! -e patches/010-branding.patch
cmp patches/060-browser.patch "$tmp/saved/060-browser.patch"
echo branded > "$src/chrome/app/brand.cc"
just save
diff -r patches "$tmp/saved"

# Restore into a fresh clone, then repeat setup without applying the patch twice.
mv chromium "$tmp/original"
just setup
git -C "$src" stash push --include-untracked -m keep
previous=$(git -C "$src" rev-parse refs/stash)
just setup
just setup
cmp "$src/new asset" "$tmp/original/src/new asset"
test ! -e "$src/old.cc"
grep -qx custom "$src/file.cc"
grep -qx branded "$src/chrome/app/brand.cc"
grep -qx native "$src/chrome/browser/ui/webui_browser/handler.cc"
while read -r feature file; do
    grep -Fqx "$feature" "$src/$file"
done < "$tmp/features"

echo unsaved >> "$src/file.cc"
if just upgrade 1.0.0.1 > "$tmp/unsaved.log" 2>&1; then exit 1; fi
grep -q 'Unsaved Chromium changes' "$tmp/unsaved.log"
grep -qx unsaved "$src/file.cc"
diff -r patches "$tmp/saved"
echo custom > "$src/file.cc"
just upgrade 1.0.0.1
test "$(git -C "$src" rev-parse refs/stash)" = "$previous"
grep -qx 1.0.0.1 chromium_version.txt
grep -qx upstream "$src/added.cc"
grep -qx custom "$src/file.cc"
cmp "$src/new asset" "$tmp/original/src/new asset"
test ! -e "$src/old.cc"

cp -R patches "$tmp/upgraded-patches"
if just upgrade 1.0.0.2 > "$tmp/conflict.log" 2>&1; then exit 1; fi
grep -q 'Patch conflict' "$tmp/conflict.log"
git -C "$src" describe --tags --exact-match | grep -qx 1.0.0.1
grep -qx 1.0.0.1 chromium_version.txt
grep -qx custom "$src/file.cc"
diff -r patches "$tmp/upgraded-patches"
# Preserve the distinct staged copy when upgrading a partially staged file.
mv chromium "$tmp/upgraded"
mv "$tmp/original" chromium
echo 1.0.0.0 > chromium_version.txt
mv patches "$tmp/current-series"
mkdir patches
cat "$tmp/saved/"*.patch > patches/afterglow.patch
just save
test ! -e patches/afterglow.patch
diff -r patches "$tmp/saved"
just upgrade 1.0.0.1
git -C "$src" show 'refs/stash^2:file.cc' | grep -qx staged
grep -qx custom "$src/file.cc"
echo 'Workflow passed.'
