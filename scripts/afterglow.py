"""Manage the local Chromium checkout from the Afterglow justfile."""

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

import patches
import release_version
import ui_types

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / "depot_tools"
CLIENT = ROOT / "chromium"
SRC = CLIENT / "src"
BUILD = ROOT / "build"
VERSION = ROOT / "chromium_version.txt"
UI = ROOT / "ui"
SYNCED = CLIENT / ".afterglow-synced"

UPSTREAM = "https://chromium.googlesource.com/chromium/src.git"
DEPOT = "https://chromium.googlesource.com/chromium/tools/depot_tools.git"
STABLE = (
    "https://chromiumdash.appspot.com/fetch_releases?channel=Stable&platform=Mac&num=1"
)


def run(*args, cwd=SRC):
    subprocess.run(args, cwd=cwd, check=True)


def git(*args, index=None, data=None):
    env = os.environ.copy()
    if index:
        env["GIT_INDEX_FILE"] = str(index)
    return subprocess.check_output(["git", *args], cwd=SRC, input=data, env=env)


def tag(version):
    if not re.fullmatch(r"[0-9]+(?:\.[0-9]+){3}", version):
        sys.exit(f"Invalid Chromium version: {version!r}")
    return f"refs/tags/{version}"


def check_base(version):
    if not (SRC / ".git").is_dir():
        sys.exit("No Chromium checkout. Run 'just setup' first.")
    if git("config", "--get", "remote.origin.url").decode().strip() != UPSTREAM:
        sys.exit("Unexpected chromium/src origin. Leaving the checkout untouched.")
    result = subprocess.run(
        ["git", "merge-base", "--is-ancestor", tag(version), "HEAD"],
        cwd=SRC,
        check=False,
    )
    if result.returncode:
        sys.exit(
            f"chromium/src must be based on {version}. Check its HEAD and the version file."
        )


def diff(version, *options, index=None):
    return git(
        "diff",
        *options,
        "--binary",
        "--full-index",
        "--no-renames",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--ignore-submodules=all",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        tag(version),
        "--",
        index=index,
    )


def working_diff(version):
    if git("ls-files", "--unmerged"):
        sys.exit("Resolve the merge conflicts in chromium/src first.")
    # Adding the whole tree makes Git inspect hundreds of dependency checkouts.
    new_files = git("ls-files", "--others", "--exclude-standard", "-z")
    if not new_files:
        return diff(version)
    with TemporaryDirectory(dir=CLIENT) as folder:
        index = Path(folder) / "index"
        # Preserve the index timestamp so Git rechecks same-second, same-size edits.
        shutil.copy2(SRC / ".git/index", index)
        git(
            "--literal-pathspecs",
            "add",
            "--intent-to-add",
            "--pathspec-from-file=-",
            "--pathspec-file-nul",
            index=index,
            data=new_files,
        )
        return diff(version, index=index)


def snapshot(version):
    return patches.ordered(working_diff(version))


def sync(version):
    print(f"Syncing dependencies for Chromium {version}...", flush=True)
    SYNCED.unlink(missing_ok=True)
    # depot_tools skips LFS downloads, but a stale required filter can still break checkout.
    env = os.environ.copy()
    if not shutil.which("git-lfs"):
        count = int(env.get("GIT_CONFIG_COUNT", "0"))
        for key in ("process", "smudge", "clean", "required"):
            env[f"GIT_CONFIG_KEY_{count}"] = f"filter.lfs.{key}"
            env[f"GIT_CONFIG_VALUE_{count}"] = "false" if key == "required" else ""
            count += 1
        env["GIT_CONFIG_COUNT"] = str(count)
    subprocess.run(
        [TOOLS / "gclient", "sync", "--no-history"], cwd=CLIENT, env=env, check=True
    )
    SYNCED.write_text(version + "\n")
    print(f"Chromium {version} ready. Run 'just build'.")


def setup(version):
    if " " in str(ROOT):
        sys.exit("Chromium requires a checkout path without spaces.")
    run("vp", "install", "--frozen-lockfile", cwd=UI)
    if not (TOOLS / "gclient").is_file():
        run("git", "clone", DEPOT, TOOLS, cwd=ROOT)
    CLIENT.mkdir(exist_ok=True)
    if not (CLIENT / ".gclient").is_file():
        run(
            TOOLS / "gclient",
            "config",
            "--unmanaged",
            "--name",
            "src",
            UPSTREAM,
            cwd=CLIENT,
        )
    if not (SRC / ".git").exists():
        run("git", "clone", "--depth=1", "--branch", version, UPSTREAM, SRC, cwd=CLIENT)
    check_base(version)
    patch = patches.load()
    if patch:
        current = snapshot(version)
        if not current:
            git("apply", "--whitespace=nowarn", "-", data=patch)
        elif current != patch:
            sys.exit(
                "Local changes differ from the saved patch. Review them before running 'just save'."
            )
    sync(version)


def stage_ui(ui_out):
    version = release_version.current()
    dist = UI / "dist" / ui_out.name
    run("vp", "run", "build", "--outDir", dist.relative_to(UI), cwd=UI)
    resources = sorted(p.name for p in dist.iterdir() if p.suffix in (".js", ".css"))
    if not {"afterglow.js", "afterglow.css"}.issubset(resources):
        sys.exit("Vite+ did not produce the browser entry point and stylesheet.")
    ui_out.mkdir(parents=True, exist_ok=True)
    # Preserve timestamps for unchanged inputs to avoid relinking Chromium.
    for name in [*resources, "app.icns"]:
        install_input(ui_out / name, (dist / name).read_bytes())
    install_input(ui_out / "version.txt", version.encode())
    resources.append("version.txt")
    manifest = json.dumps(resources, indent=2).encode() + b"\n"
    install_input(ui_out / "resources.json", manifest)


def stage_icon(ui_out):
    icon = UI / "AppIcon.icon"
    assets = SRC / "chrome/app/theme/chromium/mac/Assets.xcassets"
    compiler = SRC / "tools/mac/icons/compile_car.py"
    output = ui_out / "Assets.car"
    # actool generates new rendition IDs even for identical inputs.
    if output.exists():
        built = output.stat().st_mtime_ns
        inputs = [compiler, Path(__file__), icon, assets, *icon.rglob("*"), *assets.rglob("*")]
        if all(path.stat().st_mtime_ns <= built for path in inputs):
            return

    with TemporaryDirectory() as folder:
        # Retain the document badges, but exclude Chromium's app icon bitmaps.
        work = Path(folder)
        catalog = shutil.copytree(
            assets, work / assets.name, ignore=shutil.ignore_patterns("AppIcon.appiconset")
        )
        shutil.copytree(icon, work / icon.name)
        run(sys.executable, compiler, catalog)
        # Keep the original app.icns instead of actool's reduced-size export.
        install_input(output, (work / "Assets.car").read_bytes())


def install_input(output, data):
    if not output.exists() or output.read_bytes() != data:
        temp = output.with_suffix(".tmp")
        temp.write_bytes(data)
        temp.replace(output)


# Run the full Afterglow shell suites, including new crash regressions.
NATIVE_TESTS = {
    "afterglow_unit_tests": ":".join([
        "BubbleAnchorUtil*",
        "TabsStripServiceMojoTraitsTest.*",
        "WorkspaceDatabaseTest.*",
        "KeychainKeyProvider*.*",
        "CodeSignCloneManagerTest.*",
    ]),
    "afterglow_worker_tests": "WorkerWatcherTest.*",
    "afterglow_browser_tests": ":".join([
        "WebUIBrowserTest.*",
        "WebUIBrowserSurfaceEmbedPixelTest.*",
        "WebUIBrowserEnterpriseIsolatedTest.*",
        "WorkspaceMigrationBrowserTest.*",
        "AfterglowMenusTest.*",
    ]),
}


def update_pgo_profiles():
    # Run the two PGO hooks from Chromium's DEPS that apply to Apple Silicon.
    # Both reuse local profiles when they match the checked-out revisions.
    run(
        sys.executable,
        "tools/update_pgo_profiles.py",
        "--target=mac-arm",
        "update",
        "--gs-url-base=chromium-optimization-profiles/pgo_profiles",
    )
    run(
        sys.executable,
        "v8/tools/builtins-pgo/download_profiles.py",
        "download",
        "--depot-tools",
        "third_party/depot_tools",
        "--check-v8-revision",
        "--quiet",
    )


def build(version, mode):
    interface = mode == "ui"
    release = mode == "release"
    jobs = os.environ.get("AFTERGLOW_JOBS")
    if jobs and not re.fullmatch(r"[1-9][0-9]*", jobs):
        sys.exit("AFTERGLOW_JOBS must be a positive integer.")
    check_base(version)
    if not SYNCED.exists() or SYNCED.read_text().strip() != version:
        sys.exit("Dependencies need syncing. Run 'just setup'.")
    developer = Path("/Applications/Xcode.app/Contents/Developer")
    if developer.is_dir():
        os.environ.setdefault("DEVELOPER_DIR", str(developer))
    if subprocess.run(["xcodebuild", "-version"], cwd=SRC, check=False).returncode:
        sys.exit(
            "Install and open Xcode, then point DEVELOPER_DIR to Xcode.app/Contents/Developer."
        )
    if release:
        update_pgo_profiles()
    out = SRC / "out" / {"ui": "Interface", "release": "Release"}.get(mode, "Local")
    # Keep staged inputs outside GN's output tree and private to each build.
    ui_out = out.with_name(out.name + "UI")
    stage_ui(ui_out)
    if not interface:
        stage_icon(ui_out)
    out.mkdir(parents=True, exist_ok=True)
    local_args = out / "args.gn"
    profile = "release.gn" if release else "dev.gn"
    args = (BUILD / "common.gn").read_bytes() + b"\n" + (BUILD / profile).read_bytes()
    changed = not local_args.exists() or local_args.read_bytes() != args
    if changed:
        local_args.write_bytes(args)
    # The PGO filename comes from a script at GN generation time. Refresh
    # it after a Chromium upgrade even when the release flags are unchanged.
    if release or changed or not (out / "build.ninja").is_file():
        run(TOOLS / "gn", "gen", out.relative_to(SRC), "--fail-on-unused-args")
    limit = ["-j", jobs] if jobs else []
    ninja = [TOOLS / "autoninja", "-C", out.relative_to(SRC), *limit]
    if interface:
        # Row lifecycle tests use the same Lit bundle as Chromium's WebUI.
        run(*ninja, "chrome/browser/resources/webui_browser:resources", "third_party/lit/v3_0:build_min_js")
        run("vp", "run", "test", cwd=UI)
        run("vp", "check", cwd=UI)
        ui_types.save(version, snapshot(version))
    elif mode == "native":
        targets = [f"chrome/browser/ui/webui_browser:{name}" for name in NATIVE_TESTS]
        run(*ninja, *targets)
        # Browser tests have a separate launcher and skip production shutdown.
        run(sys.executable, ROOT / "tests/macos_shutdown.py", out / "Afterglow.app")
        for name, tests in NATIVE_TESTS.items():
            # The HTTPS fixture maps test hostnames to loopback. A system
            # proxy would resolve those names outside the local test server.
            flags = ["--headless"]
            if name == "afterglow_browser_tests":
                flags += [
                    "--no-proxy-server",
                    "--screen-info={3024x1964 devicePixelRatio=2}",
                    "--disable-notifications",
                    "--mute-audio",
                ]
            run(
                out / name,
                f"--gtest_filter={tests}",
                "--test-launcher-jobs=1",
                "--test-launcher-retry-limit=0",
                *flags,
            )
    else:
        run(*ninja, "chrome")
        app = out / "Afterglow.app"
        # macOS caches icons by the bundle's modification date.
        if (ui_out / "Assets.car").stat().st_mtime_ns > app.stat().st_mtime_ns:
            app.touch()
        print(app)


def save(version):
    check_base(version)
    patch = snapshot(version)
    count = patches.save(patch)
    if patch:
        print(f"Saved {len(patch):,} bytes in {count} patches under patches/.")
    else:
        print("No Chromium changes.")


def latest_stable():
    with urlopen(STABLE, timeout=30) as response:
        releases = json.load(response)
    if not releases:
        sys.exit(
            "Chromium Dash returned no Mac releases. Try 'just upgrade <version>'."
        )
    return releases[0]["version"]


def rebase_patch(version, patch):
    if not patch:
        return b""
    # A conflict here never touches the real index or working files.
    with TemporaryDirectory(dir=CLIENT) as folder:
        index = Path(folder) / "index"
        git("read-tree", tag(version), index=index)
        try:
            git(
                "apply",
                "--cached",
                "--3way",
                "--whitespace=nowarn",
                "-",
                index=index,
                data=patch,
            )
        except subprocess.CalledProcessError:
            sys.exit(
                f"Patch conflict on {version}. The old checkout and patch are unchanged."
            )
        return diff(version, "--cached", index=index)


def latest_stash():
    return git("stash", "list", "-1", "--format=%H").decode().strip()


def switch_source(version, ref, patch):
    previous = git("rev-parse", "HEAD").decode().strip()
    status = git("status", "--porcelain", "--no-renames", "--ignore-submodules=all")
    backup = None
    if status:
        before = latest_stash()
        git("stash", "push", "--include-untracked", "-m", f"Afterglow {version}")
        backup = latest_stash()
        if not backup or backup == before:
            sys.exit("Could not back up the local files. Upgrade stopped.")

    try:
        git("checkout", "--detach", "--no-overwrite-ignore", ref)
        if patch:
            git("apply", "--whitespace=nowarn", "-", data=patch)
    except subprocess.CalledProcessError:
        git("checkout", "--detach", "--no-overwrite-ignore", previous)
        if backup:
            git("stash", "apply", "--index", backup)
        raise

    # A patch captures the working files, so retain any separately staged versions.
    if backup:
        staged = any(line[0:1] not in (b" ", b"?") for line in status.splitlines())
        if staged or backup != latest_stash():
            print(f"Kept the original Git index in the Chromium stash {backup}.")
        else:
            git("stash", "drop", "stash@{0}")


def upgrade(version, target):
    check_base(version)
    patch = patches.load()
    current = snapshot(version)
    if patch and not current:
        sys.exit("Run 'just setup' to restore the saved patch before upgrading.")
    if current != patch:
        sys.exit("Unsaved Chromium changes. Run 'just save' before upgrading.")
    target = target or latest_stable()
    ref = tag(target)
    if target == version:
        print(f"Already on Chromium {version}.")
        return
    print(f"Upgrading Chromium {version} -> {target}", flush=True)
    git("fetch", "--depth=1", "--no-tags", "origin", f"{ref}:{ref}")
    updated = rebase_patch(target, patch)

    # Fetching a new release can take minutes. Recheck before moving local edits.
    if snapshot(version) != patch or patches.load() != patch:
        sys.exit("Changes detected during the download. Review them and retry.")
    switch_source(version, ref, updated)
    patches.save(updated)
    VERSION.write_text(target + "\n")
    sync(target)


def main():
    os.environ["PATH"] += os.pathsep + str(TOOLS)
    version = VERSION.read_text().strip()
    tag(version)
    command = sys.argv[1]
    if command == "upgrade":
        upgrade(version, sys.argv[2])
    elif command in ("build", "release", "ui", "native"):
        build(version, command)
    else:
        {"setup": setup, "save": save}[command](version)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(f"Failed: {error.cmd}.")
    except (OSError, ValueError) as error:
        sys.exit(str(error))
