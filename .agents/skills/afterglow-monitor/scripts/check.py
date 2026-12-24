"""Compare Afterglow's pin with Mac Stable without inspecting chromium/src."""

import sys
from pathlib import Path


def main():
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


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError) as error:
        sys.exit(f"Mac Stable check failed: {error}")
