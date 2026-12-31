"""Check an Afterglow checkout with the same snapshot rules as just upgrade."""

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import mkdtemp


def project():
    scripts = Path.cwd() / "scripts"
    if not (scripts / "afterglow.py").is_file():
        sys.exit("Run this from the Afterglow repository root.")
    if "GIT_INDEX_FILE" in os.environ:
        sys.exit("Run outside the temporary-index environment.")
    sys.path.insert(0, str(scripts))
    import afterglow

    return afterglow


def check_target(app, pin, target):
    app.tag(pin)
    app.tag(target)
    print(f"Target {target}")
    if tuple(map(int, target.split("."))) < tuple(map(int, pin.split("."))):
        sys.exit(
            f"Target {target} is older than pin {pin}. Do not downgrade automatically."
        )


def inspect_checkout(app, backup=False):
    patches = app.patches
    pin = app.VERSION.read_text().strip()
    ref = app.tag(pin)
    synced = app.SYNCED.read_text().strip() if app.SYNCED.exists() else None
    print(f"Pin {pin} | dependency sync {synced or 'missing'}")
    app.check_base(pin)
    head = app.git("rev-parse", "HEAD").decode().strip()
    exact = head == app.git("rev-parse", f"{ref}^{{commit}}").decode().strip()
    print(f"HEAD {head} | {'at tag' if exact else 'local commits above tag'}")

    known = {f"{name}.patch" for name in patches.SERIES} | {patches.LEGACY.name}
    extra = {p.name for p in patches.DIRECTORY.glob("*.patch")} - known
    if extra:
        sys.exit(
            f"The patch loader ignores {', '.join(sorted(extra))}. Review these files."
        )
    saved = patches.load()
    current = app.snapshot(pin)
    if backup:
        folder = Path(mkdtemp(prefix="afterglow-backup-"))
        shutil.copy2(app.VERSION, folder)
        shutil.copytree(patches.DIRECTORY, folder / "patches")
        (folder / "ui").mkdir()
        for name in ("package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml"):
            shutil.copy2(app.UI / name, folder / "ui")
        (folder / "HEAD").write_text(head + "\n")
        if current != saved:
            (folder / "snapshot").mkdir()
            for group, data in patches.split(current).items():
                (folder / "snapshot" / f"{group}.patch").write_bytes(data)
        print(f"Backup {folder}", flush=True)
    if saved and not current:
        sys.exit(
            "Saved patches are absent from chromium/src. Review before just setup."
        )
    if current != saved:
        before, after = patches.split(saved), patches.split(current)
        changed = [k for k in patches.SERIES if before.get(k) != after.get(k)]
        groups = ", ".join(changed) or "patch order"
        sys.exit(
            f"Review {groups} before saving. The snapshot differs from the series."
        )
    print(f"Snapshot matches patches ({len(saved):,} bytes).")
    return pin, head, saved, exact, synced


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--target", metavar="VERSION", help="Four-part tag or 'stable' for Mac"
    )
    mode.add_argument("--verify", metavar="VERSION", help="Check the completed upgrade")
    mode.add_argument(
        "--backup",
        action="store_true",
        help="Save pin, HEAD, patches and UI dependency files in a private directory",
    )
    args = parser.parse_args()
    app = project()
    if args.target is not None:
        target = app.latest_stable() if args.target == "stable" else args.target
        check_target(app, app.VERSION.read_text().strip(), target)
    pin, _, _, exact, synced = inspect_checkout(app, args.backup)
    if args.verify is not None:
        app.tag(args.verify)
        if pin != args.verify or not exact or synced != pin:
            sys.exit(f"Expected pin, HEAD and dependency sync at {args.verify}.")
        print(f"Verified Chromium {pin}.")
    elif args.target is not None and target == pin:
        print("Already pinned. Use --verify to check the tag and dependency sync.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
