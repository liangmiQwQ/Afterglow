"""Exercise macOS browser shutdown, helper lifetime and GPU rendering."""

import os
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


def check_default_profile(app):
    executable = app / "Contents/MacOS/Afterglow"
    links = executable.stat().st_nlink
    with TemporaryDirectory(prefix="afterglow-home-") as scratch:
        home = Path(scratch).resolve()
        support = home / "Library/Application Support"
        log = home / "browser.log"
        # An empty switch prevents headless mode from substituting a random profile.
        command = [*browser_command(executable, ""), "--dump-dom", "about:blank"]
        with log.open("wb") as output:
            subprocess.run(
                command,
                env={**os.environ, "HOME": str(home), "CFFIXED_USER_HOME": str(home)},
                stdout=output,
                stderr=output,
                timeout=45,
                check=True,
            )
        verify_exit(app, executable, links, log, "Default profile")
        if (support / "Afterglow").exists() or not (support / "Afterglow Dev/Local State").is_file():
            raise AssertionError("Uninstalled app did not isolate its default user data")
        print("Uninstalled app used the development profile.", flush=True)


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


def check_svg_ripple(app):
    # A single SVG animation combining opacity and scale used to crash Blink
    # at compositor commit. Wait for real frames, beyond the initial page load.
    executable = app / "Contents/MacOS/Afterglow"
    links = executable.stat().st_nlink
    with TemporaryDirectory(prefix="afterglow-svg-") as scratch:
        page = Path(scratch) / "ripple.html"
        page.write_text("""<!doctype html>
            <style>
              rect { fill: none; stroke: currentColor; stroke-width: 2; opacity: 0 }
              [data-done=true] rect { animation: ripple 0.9s ease-out 0.3s }
              @keyframes ripple {
                from { opacity: 0.7; scale: 1 }
                to { opacity: 0; scale: 1.45 }
              }
            </style>
            <svg width="360" viewBox="-80 -43 160 98" data-done="false">
              <rect x="-50" y="-50" width="100" height="100" rx="18"
                    transform="matrix(0.87 0.46 -0.87 0.46 0 0)" />
            </svg>
            <script>
              const rect = document.querySelector('rect');
              const width = rect.getBoundingClientRect().width;
              let expandedWhileFading = false;
              function sample() {
                const style = getComputedStyle(rect);
                if (style.opacity > 0 && style.opacity < 0.7 && style.scale > 1 &&
                    rect.getBoundingClientRect().width > width) {
                  expandedWhileFading = true;
                } else {
                  requestAnimationFrame(sample);
                }
              }
              rect.onanimationstart = () => requestAnimationFrame(sample);
              rect.onanimationend = () => {
                const passed = expandedWhileFading && getComputedStyle(rect).opacity === '0';
                console.log(passed ? 'SVG ripple completed' : 'SVG ripple failed');
              };
              setTimeout(() => rect.ownerSVGElement.dataset.done = 'true', 900);
            </script>""")
        log = Path(scratch) / "browser.log"
        command = [
            *browser_command(executable, Path(scratch) / "profile"),
            "--enable-gpu",
            "--enable-logging=stderr",
            "--window-size=1200,800",
            page.as_uri(),
        ]
        with log.open("wb") as output:
            browser = subprocess.Popen(
                command, stdout=output, stderr=output, start_new_session=True
            )

            def completed():
                diagnostics = log.read_bytes()
                check_diagnostics(diagnostics, "SVG ripple")
                if browser.poll() is not None:
                    raise AssertionError(f"Early exit with status {browser.returncode}")
                if b"SVG ripple failed" in diagnostics:
                    raise AssertionError("SVG ripple did not expand and fade")
                return b"SVG ripple completed" in diagnostics

            try:
                wait_until(completed, 30, "SVG ripple did not finish")
            finally:
                if browser.poll() is None:
                    browser.terminate()
                    browser.wait(timeout=25)
        verify_exit(app, executable, links, log, "SVG ripple")
        if browser.returncode:
            raise AssertionError(f"SVG ripple exit status {browser.returncode}")
        print("SVG ripple expanded and faded to transparent.", flush=True)


def run_checks(source):
    # Ninja can replace the framework while a renderer is launching. Clone
    # the app and its sibling component libraries together on APFS. A private
    # executable also makes link counts independent of other browser runs.
    stage = Path(mkdtemp(prefix="afterglow-runtime-")).resolve()
    bundle = stage / source.name
    try:
        libraries = sorted(source.parent.glob("*.dylib"))
        subprocess.run(["cp", "-cRp", source, *libraries, stage], check=True)
        check_default_profile(bundle)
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
        check_svg_ripple(bundle)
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
