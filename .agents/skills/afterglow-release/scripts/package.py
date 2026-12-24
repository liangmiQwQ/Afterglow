"""Sign and test a private copy of the standalone build and create release assets."""

import argparse
import gzip
import hashlib
import plistlib
import re
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[4]
OUT = ROOT / "chromium/src/out/Release"
RELEASE = ROOT / "release"


def assets(tag):
    if not re.fullmatch(r"v(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", tag):
        raise ValueError("Use an Afterglow tag such as v1.2.3.")
    image = RELEASE / f"Afterglow-{tag[1:]}-arm64.dmg"
    return image, image.with_suffix(".dmg.sha256")


def digest(path):
    sha = hashlib.sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            sha.update(block)
    return sha.hexdigest()


def check_checksum(image, checksum):
    expected = f"{digest(image)}  {image.name}"
    if checksum.read_text().strip() != expected:
        raise ValueError(f"Checksum mismatch for {image}")
    return expected


def check_ui(app, framework):
    # Use the resource IDs and pack reader from the same Chromium build.
    sys.path.insert(0, str(ROOT / "chromium/src/tools/grit"))
    from grit.format import data_pack

    ui = OUT.with_name("ReleaseUI")
    for name in ("Assets.car", "app.icns"):
        if (app / "Contents/Resources" / name).read_bytes() != (ui / name).read_bytes():
            raise ValueError(f"Stale {name} in the app")
    header = (OUT / "gen/chrome/grit/webui_browser_resources.h").read_text()
    pack = data_pack.ReadDataPack(str(framework / "Resources/resources.pak"))
    for ext in ("css", "js"):
        key = re.search(rf"#define IDR_AFTERGLOW_AFTERGLOW_{ext.upper()} (\d+)", header)
        if not key:
            raise ValueError(f"Missing resource ID for afterglow.{ext}")
        data = pack.resources[int(key[1])]
        if data.startswith(b"\x1f\x8b"):
            data = gzip.decompress(data)
        if data != (ui / f"afterglow.{ext}").read_bytes():
            raise ValueError(f"Stale afterglow.{ext} in resources.pak")


def bundle_version(app):
    if app.is_symlink() or not (app / "Contents/MacOS/Afterglow").is_file():
        raise ValueError(f"Expected an Afterglow app at {app}")
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    if info["CFBundleIdentifier"] != "dev.liangmi.Afterglow":
        raise ValueError(f"Unexpected bundle identifier at {app}")
    return info["CFBundleShortVersionString"]


def check_links(app):
    for path in app.rglob("*"):
        if path.is_symlink() and (
            path.readlink().is_absolute() or not path.resolve(strict=True).is_relative_to(app)
        ):
            raise ValueError(f"Nonportable bundle link at {path}")


def sign_copy(app):
    check_links(app)
    pin = (ROOT / "chromium_version.txt").read_text().strip()
    framework = app / "Contents/Frameworks/Afterglow Framework.framework"
    if (
        bundle_version(app) != pin
        or (framework / "Versions/Current").resolve(strict=True).name != pin
        or (framework / "Libraries/libchrome_dll.dylib").exists()
    ):
        raise ValueError(f"Expected standalone Afterglow based on Chromium {pin}")
    check_ui(app, framework)
    for binary in (app / "Contents/MacOS/Afterglow", framework / "Afterglow Framework"):
        if subprocess.check_output(["lipo", "-archs", binary], text=True).strip() != "arm64":
            raise ValueError(f"Expected arm64 at {binary}")

    # Seal nested code first. Only the staging copy receives an ad hoc signature.
    libraries = (framework / "Libraries").glob("*.dylib")
    helpers = (framework / "Helpers").iterdir()
    for path in [*libraries, *helpers, framework, app]:
        subprocess.run(["codesign", "--force", "--sign", "-", path], check=True)
    subprocess.run(["codesign", "--verify", "--deep", "--strict", app], check=True)


def package(tag):
    image, checksum = assets(tag)
    if any(path.exists() or path.is_symlink() for path in (image, checksum)):
        raise ValueError(
            f"Image or checksum already exists for {tag}. Inspect both before retrying."
        )
    source = OUT / "Afterglow.app"
    args = b"\n".join((ROOT / "build" / name).read_bytes() for name in ("common.gn", "release.gn"))
    if source.is_symlink() or not source.is_dir() or (OUT / "args.gn").read_bytes() != args:
        raise ValueError("Run 'just release' to build the standalone app first.")

    with TemporaryDirectory(prefix="afterglow-release-") as stage:
        app = Path(stage).resolve() / source.name
        subprocess.run(["cp", "-cR", source, app], check=True)
        sign_copy(app)
        subprocess.run([sys.executable, "-B", ROOT / "tests/macos_shutdown.py", app], check=True)
        subprocess.run(["just", "dmg", app, image], cwd=ROOT, check=True)
    subprocess.run(["hdiutil", "verify", image], check=True)
    print(check_checksum(image, checksum))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tag", help="Afterglow tag vX.Y.Z")
    try:
        package(parser.parse_args().tag)
    except (OSError, KeyError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
