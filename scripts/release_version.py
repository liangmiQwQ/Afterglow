"""Record the Afterglow release version before building the app."""

import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VERSION = ROOT / "afterglow_version.txt"


def parse_tag(tag):
    if not re.fullmatch(r"v(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", tag):
        raise ValueError("Use an Afterglow tag such as v1.2.3.")
    return tag[1:]


def current():
    return parse_tag("v" + VERSION.read_text().strip())


def prepare(tag):
    version = parse_tag(tag)
    previous = current()
    if subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT):
        raise ValueError("Commit or set aside other changes before releasing.")
    if version == previous:
        print(f"Afterglow {tag} is already recorded.")
        return
    if tuple(map(int, version.split("."))) < tuple(map(int, previous.split("."))):
        raise ValueError(f"Afterglow {tag} is older than v{previous}.")
    if subprocess.check_output(["git", "tag", "--list", tag], cwd=ROOT):
        raise ValueError(f"Tag {tag} already exists.")

    message = f"chore(release): {tag}"
    VERSION.write_text(version + "\n")
    try:
        subprocess.run(
            ["git", "commit", "--only", "-m", message, "--", VERSION.name],
            cwd=ROOT,
            check=True,
        )
    except (OSError, subprocess.CalledProcessError):
        if VERSION.read_text() == version + "\n":
            VERSION.write_text(previous + "\n")
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tag", help="Afterglow tag vX.Y.Z")
    try:
        prepare(parser.parse_args().tag)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
