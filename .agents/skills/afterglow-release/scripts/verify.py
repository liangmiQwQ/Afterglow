"""Compare a GitHub draft or published release with the local tag and tested assets."""

import argparse
import json
import subprocess
import sys
from pathlib import Path

from install import install, mounted_app
from package import ROOT, assets, check_checksum, digest
from signing import verify_signature


def read(*args):
    return subprocess.check_output(args, cwd=ROOT, text=True).strip()


def verify_tag(tag, commit, repo, checksum_line):
    ref = f"refs/tags/{tag}"
    local = read("git", "rev-parse", "--verify", ref)
    read("git", "verify-tag", local)
    remote = read("gh", "api", f"repos/{repo}/git/ref/tags/{tag}", "--jq", ".object.sha")
    if local != remote or read("git", "rev-parse", f"{local}^{{commit}}") != commit:
        raise ValueError(f"Local and remote {tag} must both point to the verified commit")
    if checksum_line not in read("git", "cat-file", "tag", local).splitlines():
        raise ValueError(f"The {tag} annotation does not match the DMG checksum")


def verify(tag, commit, repo, notes, state):
    image, checksum = assets(tag)
    line = check_checksum(image, checksum)
    verify_tag(tag, commit, repo, line)
    with mounted_app(image) as app:
        verify_signature(app)

    fields = "tagName,targetCommitish,name,isDraft,isPrerelease,body,assets,url,publishedAt"
    release = json.loads(read("gh", "release", "view", tag, "--repo", repo, "--json", fields))
    if (
        release["tagName"] != tag
        or release["targetCommitish"] != commit
        or release["name"] != f"Afterglow {tag[1:]}"
        or release["isDraft"] != (state == "draft")
        or release["isPrerelease"]
        or release["body"].replace("\r\n", "\n").strip() != notes.read_text().strip()
    ):
        raise ValueError(f"Unexpected {state} release metadata or notes for {tag}")

    expected = {image.name: (image, line.split()[0]), checksum.name: (checksum, digest(checksum))}
    uploaded = release["assets"]
    if len(uploaded) != len(expected) or {a["name"] for a in uploaded} != expected.keys():
        raise ValueError(f"Expected only {image.name} and {checksum.name}")
    for asset in uploaded:
        path, sha = expected[asset["name"]]
        if (
            asset["state"] != "uploaded"
            or asset["size"] != path.stat().st_size
            or asset["digest"] != f"sha256:{sha}"
        ):
            raise ValueError(f"Upload mismatch for {path.name}")

    if state == "published":
        if not release["publishedAt"]:
            raise ValueError(f"No publication time for {tag}")
        for asset in uploaded:
            print(asset["url"])
    print(f"Verified {state} release {release['url']}")
    return image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("state", choices=("draft", "published"))
    parser.add_argument("tag")
    parser.add_argument("--repo", required=True, help="GitHub OWNER/REPO")
    parser.add_argument("--commit", required=True, help="Full verified commit SHA")
    parser.add_argument("--notes", required=True, type=Path)
    parser.add_argument(
        "--install", action="store_true", help="Install the verified published DMG in /Applications"
    )
    args = parser.parse_args()
    if args.install and args.state != "published":
        parser.error("Only a published release can be installed.")
    image = verify(args.tag, args.commit, args.repo, args.notes, args.state)
    if args.install:
        install(image)


if __name__ == "__main__":
    try:
        main()
    except (OSError, KeyError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
