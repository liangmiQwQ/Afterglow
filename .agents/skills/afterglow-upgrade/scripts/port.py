"""Resume a conflicting Afterglow upgrade using a separate Git index."""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory, mkdtemp

from check import check_target, inspect_checkout, project


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--prepare", metavar="VERSION", help="Reproduce a failed merge")
    mode.add_argument(
        "--review", type=Path, metavar="DIR", help="Export a candidate for review"
    )
    mode.add_argument(
        "--apply", type=Path, metavar="DIR", help="Switch to the reviewed result"
    )
    args = parser.parse_args()
    app = project()
    os.environ["PATH"] += os.pathsep + str(app.TOOLS)
    pin, head, saved, _, _ = inspect_checkout(app)
    if args.prepare is not None:
        target = args.prepare
    else:
        folder = (args.review or args.apply).resolve()
        state = json.loads((folder / "state.json").read_text())
        target = state["target"]
    check_target(app, pin, target)
    if target == pin or not saved:
        sys.exit("No upgrade conflict to port.")
    ref = app.tag(target)
    commit = app.git("rev-parse", "--verify", f"{ref}^{{commit}}").decode().strip()
    expected = {
        "root": str(app.ROOT),
        "pin": pin,
        "head": head,
        "target": target,
        "commit": commit,
    }

    if args.prepare is not None:
        folder = Path(mkdtemp(prefix="afterglow-port-"))
        print(f"Conflict directory {folder}", flush=True)
        (folder / "state.json").write_text(json.dumps(expected))
        (folder / "original.patch").write_bytes(saved)
        index = folder / "index"
        app.git("read-tree", commit, index=index)
        try:
            app.git(
                "apply",
                "--cached",
                "--3way",
                "--whitespace=nowarn",
                "-",
                index=index,
                data=saved,
            )
        except subprocess.CalledProcessError:
            conflicts = app.git("ls-files", "--unmerged", index=index)
            if not conflicts:
                sys.exit(
                    "No conflict stages. Check Git errors before rebuilding the temporary index."
                )
            print(conflicts.decode(errors="replace"))
            return
        sys.exit(
            "No conflicts reproduced. Check the original error and retry just upgrade."
        )

    if state != expected or (folder / "original.patch").read_bytes() != saved:
        sys.exit("Checkout, tag or patches changed. Reassess before porting.")
    index = folder / "index"
    if not index.is_file() or app.git("ls-files", "--unmerged", index=index):
        sys.exit("Missing temporary index or unresolved entries.")
    candidate = app.patches.ordered(app.diff(target, "--cached", index=index))
    if not candidate:
        sys.exit("Empty candidate. Check for a failed merge or dropped patches.")
    review = folder / "review.patch"
    if args.review:
        with TemporaryDirectory(dir=folder) as temp:
            fresh = Path(temp) / "index"
            app.git("read-tree", commit, index=fresh)
            app.git(
                "apply",
                "--cached",
                "--check",
                "--whitespace=nowarn",
                "-",
                index=fresh,
                data=candidate,
            )
        review.write_bytes(candidate)
        print(app.git("diff", "--cached", "--stat", commit, "--", index=index).decode())
        print(f"Review {review} against original.patch before applying.")
        return

    if not review.is_file() or review.read_bytes() != candidate:
        sys.exit(
            "Missing or outdated review. Run --review and inspect the result first."
        )
    # Match the pre-switch guard and final steps of scripts/afterglow.py:upgrade.
    if (
        app.snapshot(pin) != saved
        or app.patches.load() != saved
        or app.VERSION.read_text().strip() != pin
        or app.git("rev-parse", "HEAD").decode().strip() != head
        or app.git("rev-parse", f"{ref}^{{commit}}").decode().strip() != commit
    ):
        sys.exit("Local changes detected during review.")
    app.switch_source(pin, commit, candidate)
    app.patches.save(candidate)
    app.VERSION.write_text(target + "\n")
    app.sync(target)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
