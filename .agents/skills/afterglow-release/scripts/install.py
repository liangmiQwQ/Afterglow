"""Install the verified release image only after a separate local update decision."""

import subprocess
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path

from package import bundle_version, check_links
from signing import verify_signature

DESTINATION = Path("/Applications/Afterglow.app")
SUPPORT = Path.home() / "Library/Application Support"


def check_inactive(dest, data):
    if dest.is_symlink() or data.is_symlink():
        raise RuntimeError("Inspect the existing link before installation.")
    if dest.exists():
        bundle_version(dest)
    lock = data / "SingletonLock"
    prefix = str(dest.resolve()) + "/"
    processes = subprocess.check_output(["ps", "-wwaxo", "comm="], text=True)
    if (
        lock.is_symlink()
        or lock.exists()
        or any(p.startswith(prefix) for p in processes.splitlines())
    ):
        raise RuntimeError("Quit Afterglow normally before installing. Do not remove lock files.")


@contextmanager
def mounted_app(image):
    with tempfile.TemporaryDirectory(prefix="afterglow-mount-") as folder:
        volume = Path(folder).resolve() / "volume"
        subprocess.run(
            [
                "hdiutil",
                "attach",
                "-readonly",
                "-nobrowse",
                "-noautoopen",
                "-mountpoint",
                volume,
                image,
            ],
            check=True,
        )
        try:
            source = volume / "Afterglow.app"
            bundle_version(source)
            check_links(source)
            yield source
        finally:
            subprocess.run(["hdiutil", "detach", volume], check=True)


def stage_image(image, app):
    with mounted_app(image) as source:
        subprocess.run(["ditto", source, app], check=True)
    verify_signature(app)


def install(image, dest=DESTINATION, support=SUPPORT):
    data = support / "Afterglow"
    check_inactive(dest, data)
    with tempfile.TemporaryDirectory(prefix=".afterglow-stage-", dir=dest.parent) as stage:
        app = Path(stage) / "Afterglow.app"
        stage_image(image, app)
        version = bundle_version(app)
        check_inactive(dest, data)

        backup = previous = None
        if data.exists() or dest.exists():
            parent = support / "Afterglow Backups"
            parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            backup = Path(
                tempfile.mkdtemp(prefix=time.strftime("install-%Y%m%d-%H%M%S-"), dir=parent)
            )
            print("Rollback directory:", backup, flush=True)
            if data.exists():
                subprocess.run(["cp", "-cRp", data, backup / "Afterglow"], check=True)
            check_inactive(dest, data)

            if dest.exists():
                previous = backup / "Afterglow.app.previous"
                dest.rename(previous)
        try:
            app.rename(dest)
        except OSError:
            if previous and not dest.exists():
                previous.rename(dest)
            raise
    print(f"Installed {dest} (Chromium {version})")
    return backup
