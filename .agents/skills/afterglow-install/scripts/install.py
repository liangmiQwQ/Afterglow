"""Package an already built Apple Silicon Afterglow and test it before local installation."""

import argparse
import plistlib
import shutil
import signal
import sqlite3
import subprocess
import tempfile
import time
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
DEFAULT_OUT = ROOT / "chromium/src/out/Local"
DESTINATION = Path("/Applications/Afterglow.app")
SUPPORT = Path.home() / "Library/Application Support"
FRAMEWORK = Path("Contents/Frameworks/Afterglow Framework.framework")
EXECUTABLE = Path("Contents/MacOS/Afterglow")
BUNDLE_ID = "dev.liangmi.Afterglow"


def run(*args, cwd=None):
    return subprocess.check_output(args, cwd=cwd, text=True)


def metadata(app):
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    if info.get("CFBundleIdentifier") != BUNDLE_ID or not (app / EXECUTABLE).is_file():
        raise ValueError("Unexpected application bundle")
    return info["CFBundleShortVersionString"]


def fingerprint(out):
    app = out / "Afterglow.app"
    paths = [*out.glob("*.dylib"), *app.rglob("*")]
    return {p: (p.stat().st_mtime_ns, p.stat().st_size) for p in paths if p.is_file()}


def dependencies(out, app):
    # otool-classic treats trailing parentheses in helper names as archive members.
    inputs = [p.name for p in out.glob("*.dylib")]
    roots = []
    for path in app.rglob("*"):
        if path.is_symlink() or not path.is_file():
            continue
        if not (
            path.suffix == ".dylib"
            or path.parent.name == "MacOS"
            or path.name in ("Afterglow Framework", "chrome_crashpad_handler")
        ):
            continue
        if "(" in path.name:
            alias = app.parent / f"helper{len(roots)}"
            alias.symlink_to(path)
            path = alias
        roots.append(str(path))
    links = {}
    for line in run("otool", "-L", *inputs, *roots, cwd=out).splitlines():
        if line.endswith(":"):
            binary = line[:-1]
            links[binary] = []
            continue
        name = line.strip().split(" (compatibility version")[0]
        if name.startswith("@rpath/lib") and name.endswith(".dylib"):
            links[binary].append(Path(name).name)
        elif name.startswith(("/Users/", str(out) + "/")):
            raise RuntimeError("Found an absolute build dependency")
    queue = deque(roots)
    for lib in ("libEGL.dylib", "libGLESv2.dylib"):
        if lib in links:
            queue.append(lib)
    needed = set()
    while queue:
        name = queue.popleft()
        if name in needed:
            continue
        needed.add(name)
        queue.extend(links.get(name, ()))
    libraries = app / FRAMEWORK / "Libraries"
    result = sorted(n for n in needed - set(roots) if not (libraries / n).exists())
    missing = [name for name in result if not (out / name).is_file()]
    if missing:
        raise RuntimeError(f"Missing component libraries: {missing}")
    return result


def check_links(app):
    if app.is_symlink():
        raise ValueError("Use an application bundle, not a symbolic link")
    for link in app.rglob("*"):
        if link.is_symlink() and not link.resolve(strict=True).is_relative_to(app.resolve()):
            raise RuntimeError("Bundle still points outside the staged application")


def package(out, stage):
    source = out / "Afterglow.app"
    if source.is_symlink() or not source.is_dir():
        raise FileNotFoundError("No complete Afterglow.app in the selected output")
    version = metadata(source)
    before = fingerprint(out)
    app = stage / "Afterglow.app"
    run("cp", "-cR", source, app)
    check_links(app)
    libraries = app / FRAMEWORK / "Libraries"
    needed = dependencies(out, app)
    if needed:
        run("cp", "-cp", *needed, libraries, cwd=out)
    if before != fingerprint(out):
        raise RuntimeError("The build changed during packaging. Retry after it finishes.")
    check_links(app)
    handler = app / FRAMEWORK / "Helpers/chrome_crashpad_handler"
    if handler.exists():
        paths = run("otool", "-l", handler)
        if (
            "@rpath/libbase.dylib" in run("otool", "-L", handler)
            and "@loader_path/../Libraries " not in paths
        ):
            old_path = "@loader_path/../../../../../../.."
            if f"path {old_path} " in paths:
                run("install_name_tool", "-rpath", old_path, "@loader_path/../Libraries", handler)
            else:
                run("install_name_tool", "-add_rpath", "@loader_path/../Libraries", handler)
            run("codesign", "--force", "--sign", "-", handler)
            run("codesign", "--verify", handler)
        run(handler, "--version")
    print(f"Packaged Afterglow {version} with {len(needed)} component libraries.")
    return app


def bundle_running(app):
    prefix = str(app.resolve()) + "/"
    return any(path.startswith(prefix) for path in run("ps", "-wwaxo", "comm=").splitlines())


def wait_for_helpers(app):
    # Chromium launches its code-sign clone cleanup helper in a new process
    # group at shutdown. Its libraries must stay in place until it exits.
    deadline = time.monotonic() + 20
    while bundle_running(app):
        if time.monotonic() >= deadline:
            raise RuntimeError(f"Helper still running. Left staged app at {app}")
        time.sleep(0.1)


def smoke_test(app, out):
    with tempfile.TemporaryDirectory(prefix="afterglow-test-") as scratch:
        data = Path(scratch) / "profile"
        log = Path(scratch) / "startup.log"
        workspace = data / "Default/Afterglow Workspace"
        command = [
            app / EXECUTABLE,
            f"--user-data-dir={data}",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-notifications",
            "--disable-sync",
            "--disable-background-networking",
            "--disable-component-update",
        ]
        with log.open("wb") as stderr:
            proc = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=stderr, stderr=stderr)
            try:
                for _ in range(150):
                    if proc.poll() is not None:
                        raise RuntimeError("Startup failed")
                    if workspace.is_file() and workspace.stat().st_size:
                        time.sleep(1.5)
                        break
                    time.sleep(0.2)
                else:
                    raise RuntimeError("No initialized workspace")
                files = run("lsof", "-p", str(proc.pid), "-Fn")
                if str(out.resolve()) + "/" in files:
                    raise RuntimeError("Runtime still loads files from the checkout")
            finally:
                if proc.poll() is None:
                    proc.send_signal(signal.SIGINT)
                    proc.wait(timeout=20)
                wait_for_helpers(app)
        failures = (
            b"Library not loaded:",
            b"FATAL:",
            b"Unable to load library",
            b"Symbol not found:",
        )
        if proc.returncode or any(err in log.read_bytes() for err in failures):
            raise RuntimeError("Failed to start and exit cleanly")
        with sqlite3.connect(workspace.as_uri() + "?mode=ro&immutable=1", uri=True) as db:
            if db.execute("SELECT count(*) FROM windows WHERE id=''").fetchone() != (
                1,
            ) or db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                raise RuntimeError("Workspace startup check failed")
    print("Isolated launch, runtime paths, workspace and graceful shutdown verified.")


def check_inactive(dest, data):
    if dest.is_symlink() or data.is_symlink():
        raise RuntimeError("Inspect the existing link before installation")
    if dest.exists():
        metadata(dest)
    lock = data / "SingletonLock"
    if lock.is_symlink() or lock.exists() or bundle_running(dest):
        raise RuntimeError("Quit Afterglow normally before installing. Do not remove lock files.")


def install(app, dest, support):
    metadata(app)
    check_links(app)
    data = support / "Afterglow"
    check_inactive(dest, data)
    backup = None
    if data.exists() or dest.exists():
        parent = support / "Afterglow Backups"
        parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        backup = Path(tempfile.mkdtemp(prefix=time.strftime("install-%Y%m%d-%H%M%S-"), dir=parent))
        if data.exists():
            run("cp", "-cRp", data, backup / "Afterglow")
        print("Rollback directory:", backup)
        check_inactive(dest, data)
    if dest.exists():
        dest.rename(backup / "Afterglow.app.previous")
    try:
        app.rename(dest)
    except OSError:
        if backup and (backup / "Afterglow.app.previous").exists() and not dest.exists():
            (backup / "Afterglow.app.previous").rename(dest)
        raise
    print("Installed", metadata(dest), dest)
    return backup


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument(
        "--install",
        action="store_true",
        help="Install after validation. Omit for an isolated test.",
    )
    args = parser.parse_args()
    out = args.out.resolve()
    if args.install:
        check_inactive(DESTINATION, SUPPORT / "Afterglow")
    parent = DESTINATION.parent if args.install else None
    stage = Path(tempfile.mkdtemp(prefix=".afterglow-stage-", dir=parent)).resolve()
    try:
        app = package(out, stage)
        smoke_test(app, out)
        if args.install:
            install(app, DESTINATION, SUPPORT)
    finally:
        # A hung test process still needs the staged files. Never force it out.
        if not bundle_running(stage / "Afterglow.app"):
            shutil.rmtree(stage)


if __name__ == "__main__":
    main()
