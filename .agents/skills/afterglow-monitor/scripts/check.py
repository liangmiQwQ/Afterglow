"""Check Mac Stable and, on a newer release, Afterglow's UI dependencies."""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path


def check_dependencies(ui):
    result = subprocess.run(
        ["vp", "outdated", "--format", "json"], cwd=ui, capture_output=True, text=True, timeout=60
    )
    # pnpm exits with 1 for both available updates and registry errors.
    if result.returncode not in (0, 1) or not result.stdout.strip():
        raise ValueError(result.stderr.strip() or f"vp outdated exited with {result.returncode}")
    packages = json.loads(result.stdout)
    if not isinstance(packages, dict) or (result.returncode and not packages):
        raise ValueError("Unexpected vp outdated output")
    if "error" in packages:
        raise ValueError(packages["error"]["message"])
    # Vite+ selects its bundled versions, which can lag independent registry releases.
    for managed in ("vite", "@voidzero-dev/vite-plus-core", "vitest"):
        packages.pop(managed, None)
    if not packages:
        print("UI dependencies | current")
    for name, package in sorted(packages.items()):
        print(f"UI dependency | {name} {package['current']} -> {package['latest']}")
    return packages


def upgrade_dependencies(ui, packages):
    if "vite-plus" in packages:
        version = packages["vite-plus"]["latest"]
        if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
            raise ValueError(f"Expected a stable Vite+ release, got {version!r}")
        subprocess.run(
            ["vp", "dlx", "-p", f"vite-plus@{version}", "vp", "migrate", "--no-interactive"],
            cwd=ui, check=True,
        )
    ordinary = sorted(packages.keys() - {"vite-plus"})
    if ordinary:
        subprocess.run(["vp", "up", "--latest", *ordinary], cwd=ui, check=True)
    subprocess.run(["vp", "install", "--frozen-lockfile"], cwd=ui, check=True)
    if check_dependencies(ui):
        raise ValueError("Review remaining UI updates before building")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--upgrade-ui", metavar="TARGET",
        help="Apply UI updates before switching to this newer Mac Stable tag",
    )
    args = parser.parse_args(argv)
    scripts = Path.cwd() / "scripts"
    if not (scripts / "afterglow.py").is_file():
        sys.exit("Run this from the Afterglow repository root.")
    sys.path.insert(0, str(scripts))
    import afterglow

    pin = afterglow.VERSION.read_text().strip()
    afterglow.tag(pin)
    stable = afterglow.latest_stable()
    afterglow.tag(stable)
    current = tuple(map(int, pin.split(".")))
    target = tuple(map(int, stable.split(".")))
    if target > current:
        status = "update"
    elif target == current:
        status = "current"
    else:
        status = "ahead"
    print(f"{status} | pinned {pin} | Mac Stable {stable}", flush=True)
    if args.upgrade_ui is not None and (status != "update" or args.upgrade_ui != stable):
        sys.exit("UI upgrade requires the newer Mac Stable target from this check.")
    if status == "update":
        try:
            packages = check_dependencies(afterglow.UI)
            if args.upgrade_ui:
                upgrade_dependencies(afterglow.UI, packages)
        except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
            if args.upgrade_ui:
                sys.exit(f"UI dependency upgrade failed: {error}")
            print(f"UI dependency check failed: {error}", file=sys.stderr)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError) as error:
        sys.exit(f"Mac Stable check failed: {error}")
