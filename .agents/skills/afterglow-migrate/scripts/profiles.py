"""Create local Afterglow profiles with the installed browser in a new, private directory."""

import json
import signal
import sqlite3
import subprocess
import time
from pathlib import Path

SUPPORT = Path.home() / "Library/Application Support"
LIVE = SUPPORT / "Afterglow"
ARC = SUPPORT / "Arc"
APP = Path("/Applications/Afterglow.app/Contents/MacOS/Afterglow")
WORKSPACE = "Afterglow Workspace"
FLAGS = [
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-notifications",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
]


def load(path):
    return json.loads(path.read_bytes())


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))


def check_closed(root):
    if (root / "SingletonLock").is_symlink() or (root / "SingletonLock").exists():
        raise RuntimeError("This profile is in use. Quit Afterglow normally and retry.")


def read_db(path):
    # A cleanly closed Chromium database may retain the WAL mode flag without a WAL.
    wal = path.with_name(path.name + "-wal")
    mode = "?mode=ro" if wal.exists() and wal.stat().st_size else "?mode=ro&immutable=1"
    return sqlite3.connect(path.resolve().as_uri() + mode, uri=True)


def create_profile(root, profile):
    check_closed(root)
    if (root / profile).exists() or root.resolve() == LIVE.resolve():
        raise ValueError("Expected a new, isolated profile")
    command = [str(APP), f"--user-data-dir={root}", f"--profile-directory={profile}", *FLAGS]
    process = subprocess.Popen(
        command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    )
    workspace = root / profile / WORKSPACE
    try:
        for _ in range(120):
            if process.poll() is not None:
                raise RuntimeError("Afterglow did not initialize a new profile")
            if workspace.exists() and workspace.stat().st_size > 0:
                time.sleep(1)
                break
            time.sleep(0.2)
        else:
            raise RuntimeError("Workspace did not initialize")
    finally:
        if process.poll() is None:
            process.send_signal(signal.SIGINT)
            process.wait(timeout=20)
    check_closed(root)
    with read_db(workspace) as db:
        if db.execute("SELECT count(*) FROM windows WHERE id=''").fetchone() != (1,):
            raise RuntimeError("Missing primary window")
    if load(root / profile / "Preferences")["profile"]["exit_type"] != "Normal":
        raise RuntimeError("Profile did not shut down normally")
