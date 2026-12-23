"""Exercise macOS browser shutdown, helper lifetime and ANGLE component loading."""

import shutil
import signal
import sqlite3
import subprocess
import sys
import time
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory, mkdtemp


def wait_until(condition, timeout, failure):
    deadline = time.monotonic() + timeout
    while not condition():
        if time.monotonic() >= deadline:
            raise AssertionError(failure)
        time.sleep(0.1)


def bundle_processes(app):
    # The cleanup helper enters a new process group and can outlive its parent.
    # Crashpad may report /var even when the browser uses /private/var.
    prefix = str(app.resolve()) + "/"
    prefixes = (prefix,)
    if prefix.startswith("/private/var/"):
        prefixes += (prefix.removeprefix("/private"),)
    processes = subprocess.check_output(["ps", "-wwaxo", "pid=,comm="], text=True)
    pids = set()
    for line in processes.splitlines():
        fields = line.split(None, 1)
        if len(fields) == 2 and fields[1].startswith(prefixes):
            pids.add(fields[0])
    return pids


def browser_command(executable, profile):
    # On macOS --user-data-dir does not redirect Crashpad. Keep its database
    # with the private runtime so a failure survives profile cleanup.
    database = executable.parents[3] / "Crashpad"
    return [
        executable,
        f"--user-data-dir={profile}",
        f"--breakpad-dump-location={database}",
        "--headless",
        "--no-proxy-server",
        "--use-mock-keychain",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-notifications",
        "--disable-background-networking",
        "--disable-component-update",
        "--mute-audio",
    ]


def check_diagnostics(diagnostics, name):
    for error in (
        b"Library not loaded:",
        b"FATAL:",
        b"watchdog expired",
        b"Symbol not found:",
        b"Class ANGLESwapCGLLayer is implemented in both",
        b"Failed to stop GPU process on session end",
        b"Failed to launch the signing clone cleanup helper",
        b"Failed to remove the temporary signing clone",
        b"posix_spawnp(",
    ):
        if error in diagnostics:
            line = next(line for line in diagnostics.splitlines() if error in line)
            raise AssertionError(f"{name} logged {line!r}")
    for line in diagnostics.splitlines():
        if b"waitpid(" in line and b"No child processes" in line:
            raise AssertionError(f"{name} tried to reap a helper twice {line!r}")


def verify_exit(app, executable, links, log, name):
    wait_until(
        lambda: executable.stat().st_nlink == links,
        10,
        f"{name} left a signing clone after browser exit",
    )
    wait_until(
        lambda: not bundle_processes(app),
        10,
        f"{name} left helper processes running",
    )
    check_diagnostics(log.read_bytes(), name)
    if not (app.parent / "Crashpad/settings.dat").is_file():
        raise AssertionError(f"{name} did not initialize the private Crashpad database")


def check_shutdown(app, request):
    executable = app / "Contents/MacOS/Afterglow"
    # Chromium hard-links the main executable into its temporary signing clone.
    # Check that the link is both created and released. Never enumerate or
    # delete clone directories, which may belong to a different session.
    links = executable.stat().st_nlink
    with TemporaryDirectory(prefix="afterglow-shutdown-") as scratch:
        profile = Path(scratch) / "profile"
        workspace = profile / "Default/Afterglow Workspace"
        log = Path(scratch) / "browser.log"
        command = [*browser_command(executable, profile), "about:blank"]
        with log.open("wb") as output:
            browser = subprocess.Popen(command, stdout=output, stderr=output, start_new_session=True)

            def ready():
                check_diagnostics(log.read_bytes(), request.name)
                if browser.poll() is not None:
                    raise AssertionError(f"Early exit with status {browser.returncode}")
                if not workspace.is_file() or executable.stat().st_nlink <= links:
                    return False
                # The schema exists before the shell saves the first window. The
                # live database is locked exclusively. Inspect a disposable copy.
                snapshot = Path(scratch) / "snapshot"
                shutil.copyfile(workspace, snapshot)
                with closing(sqlite3.connect(snapshot)) as db:
                    schema = db.execute("SELECT 1 FROM sqlite_master WHERE name='windows'")
                    if not schema.fetchone():
                        return False
                    return db.execute("SELECT 1 FROM windows WHERE id=''").fetchone()

            try:
                wait_until(ready, 30, "No initialized workspace and signing clone")
                browser.send_signal(request)
                code = browser.wait(timeout=25)
            finally:
                if browser.poll() is None:
                    browser.terminate()
                    browser.wait(timeout=25)
            if code:
                raise AssertionError(f"{request.name} exit status {code}")
        verify_exit(app, executable, links, log, request.name)
        with closing(sqlite3.connect(workspace.as_uri() + "?mode=ro", uri=True)) as db:
            if db.execute("SELECT count(*) FROM windows WHERE id=''").fetchone() != (1,):
                raise AssertionError(f"{request.name} did not save the main window")
            if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                raise AssertionError(f"{request.name} damaged the workspace")
            if db.execute("PRAGMA foreign_key_check").fetchone():
                raise AssertionError(f"{request.name} left broken workspace references")
        print(f"{request.name} saved the workspace and released the signing clone.", flush=True)


def check_webgl(app, webgpu):
    executable = app / "Contents/MacOS/Afterglow"
    links = executable.stat().st_nlink
    name = "WebGLOnWebGPU" if webgpu else "WebGL"
    with TemporaryDirectory(prefix="afterglow-graphics-") as scratch:
        profile = Path(scratch) / "profile"
        page = Path(scratch) / "graphics.html"
        page.write_text("""<!doctype html><body><script>
            const results = [];
            for (const api of ["webgl", "webgl2"]) {
                const canvas = document.createElement("canvas");
                canvas.width = canvas.height = 4;
                const gl = canvas.getContext(api);
                if (!gl) { results.push("no context"); continue; }
                const initial = gl.getError();
                gl.clearColor(1, 0, 1, 1);
                gl.clear(gl.COLOR_BUFFER_BIT);
                const pixel = new Uint8Array(4);
                gl.readPixels(1, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
                results.push([api, initial, gl.getError(), ...pixel].join(","));
            }
            document.body.textContent = results.join("|");
        </script>""")
        command = [*browser_command(executable, profile), "--enable-gpu", "--dump-dom"]
        if webgpu:
            command.append("--enable-blink-features=WebGLOnWebGPU")
        log = Path(scratch) / "browser.log"
        dom = Path(scratch) / "dom"
        with dom.open("wb") as output, log.open("wb") as errors:
            browser = subprocess.Popen(
                [*command, page.as_uri()], stdout=output, stderr=errors, start_new_session=True
            )
            try:
                code = browser.wait(timeout=45)
            finally:
                # A timeout must still give the browser a chance to clean up.
                if browser.poll() is None:
                    browser.terminate()
                    browser.wait(timeout=25)
        verify_exit(app, executable, links, log, name)
        if code:
            raise AssertionError(f"{name} exit status {code}")
        result = dom.read_bytes()
        if b"webgl,0,0,255,0,255,255|webgl2,0,0,255,0,255,255" not in result:
            raise AssertionError(f"{name} failed context creation or pixel readback {result!r}")
        print(f"{name} created both contexts and read back the expected pixels.", flush=True)


def run_checks(source):
    # Ninja can replace the framework while a renderer is launching. Clone
    # the app and its sibling component libraries together on APFS. A private
    # executable also makes link counts independent of other browser runs.
    stage = Path(mkdtemp(prefix="afterglow-runtime-")).resolve()
    bundle = stage / source.name
    try:
        libraries = sorted(source.parent.glob("*.dylib"))
        subprocess.run(["cp", "-cRp", source, *libraries, stage], check=True)
        for shutdown in (signal.SIGINT, signal.SIGTERM):
            check_shutdown(bundle, shutdown)
        # Exercise early shutdown with the development layout above, then
        # exercise the GPU with components inside the framework as shipped.
        # Keep the sibling paths for the development Crashpad executable.
        libdir = bundle / "Contents/Frameworks/Afterglow Framework.framework/Versions/Current/Libraries"
        for library in libraries:
            target = libdir / library.name
            if not target.exists():
                target.hardlink_to(stage / library.name)
        for use_webgpu in (False, True):
            check_webgl(bundle, use_webgpu)
    finally:
        # Even after a failed check a late helper may still need its libraries.
        wait_until(
            lambda: not bundle_processes(bundle),
            20,
            f"Helpers still using the test bundle. Kept {stage}",
        )
        dump = next((stage / "Crashpad").rglob("*.dmp"), None)
        if dump:
            raise AssertionError(f"Crashpad generated a dump. Kept {dump}")
        shutil.rmtree(stage)


if __name__ == "__main__":
    run_checks(Path(sys.argv[1]).resolve())
