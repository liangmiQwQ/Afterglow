"""Wrap a standalone Afterglow.app in a Finder disk image."""

import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
INSTALLER = ROOT / "chromium/src/chrome/installer/mac"
ARTWORK = Path(__file__).with_suffix(".svg")


def run(*args, cwd=None):
    subprocess.run(args, check=True, cwd=cwd, stdout=subprocess.DEVNULL)


def layout(volume, work):
    # Use the pinned Chromium checkout's Finder metadata and alias writer.
    sys.path.insert(0, str(INSTALLER))
    import generate_dsstore

    (volume / "Applications").symlink_to("/Applications")
    run("SetFile", "-a", "C", volume)
    background = volume / ".background/install.tiff"
    background.parent.mkdir()
    for width, name in (("560", "arrow.tiff"), ("1120", "arrow@2x.tiff")):
        run("sips", "-s", "format", "tiff", "-Z", width, ARTWORK, "--out", work / name)
    run(
        "tiffutil",
        "-cathidpicheck",
        "arrow.tiff",
        "arrow@2x.tiff",
        "-out",
        background,
        cwd=work,
    )

    store = str(volume / ".DS_Store")
    generate_dsstore.main(
        [
            store,
            "--volume-name=Afterglow",
            "--app-name=Afterglow.app",
            "--background-image=/.background/install.tiff",
            "--window-width=560",
            "--window-height=300",
            "--window-x=476",
            "--window-y=360",
            "--icon-size=112",
            "--text-size=13",
            "--app-x=128",
            "--app-y=104",
            "--link-x=432",
            "--link-y=104",
        ]
    )
    # Chromium uses a single space for the shortcut. Keep its label visible.
    with generate_dsstore.DSStore.open(store, "r+") as db:
        db["Applications"]["Iloc"] = db[" "]["Iloc"]
        del db[" "]["Iloc"]


def package(app, output):
    checksum = output.with_suffix(".dmg.sha256")
    if output.suffix != ".dmg" or app.name != "Afterglow.app":
        sys.exit("Usage: just dmg /path/to/Afterglow.app [output.dmg]")
    if output.exists() or checksum.exists():
        sys.exit(f"Image or checksum already exists for {output}. Choose a new name.")
    if not (INSTALLER / "generate_dsstore.py").is_file():
        sys.exit("Run 'just setup' to fetch Chromium's Mac packaging tools.")

    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as temp:
        work = Path(temp)
        icon = work / ".VolumeIcon.icns"
        shutil.copyfile(app / "Contents/Resources/app.icns", icon)
        disk = work / "writable.dmg"
        volume = work / "volume"
        # Multiple sources keep the app bundle intact at the root of the image.
        # makehybrid adds FinderInfo inside the bundle, breaking strict verification.
        run(
            "hdiutil",
            "create",
            "-fs",
            "HFS+",
            "-format",
            "UDRW",
            "-volname",
            "Afterglow",
            "-srcfolder",
            app,
            "-srcfolder",
            icon,
            disk,
        )
        run(
            "hdiutil", "attach", "-nobrowse", "-noautoopen", "-mountpoint", volume, disk
        )
        try:
            layout(volume, work)
            run("codesign", "--verify", "--deep", "--strict", volume / app.name)
        finally:
            run("hdiutil", "detach", volume)
        run(
            "hdiutil",
            "convert",
            disk,
            "-format",
            "UDZO",
            "-imagekey",
            "zlib-level=9",
            "-o",
            output,
        )

    with checksum.open("xb") as file:
        subprocess.run(
            ["shasum", "-a", "256", "--", output.name],
            cwd=output.parent,
            stdout=file,
            check=True,
        )
    print(output)


if __name__ == "__main__":
    try:
        package(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).absolute())
    except (OSError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
