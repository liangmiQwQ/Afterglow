"""Compare Afterglow's pin with Mac Stable without inspecting chromium/src."""

import argparse
import sys
from pathlib import Path


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--require-update", metavar="TARGET",
        help="Fail unless TARGET is still Mac Stable and newer than the pin",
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
    print(f"{status} | pinned {pin} | Mac Stable {stable}")
    if args.require_update is not None and (status != "update" or args.require_update != stable):
        sys.exit("Expected a newer Mac Stable release matching the requested target.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError) as error:
        sys.exit(f"Mac Stable check failed: {error}")
