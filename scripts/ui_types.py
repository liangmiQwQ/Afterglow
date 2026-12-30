"""Export the Chromium declarations used by the UI and restore them in CI."""

import hashlib
import re
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import patches

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / "ui"
SRC = ROOT / "chromium/src"
ARCHIVE = UI / "chromium-types.zip"


def fingerprint(version, patch):
    # Ignore unrelated changes in the same numbered patch, such as C++ edits.
    digest = hashlib.sha256()
    for change in re.split(rb"(?m)(?=^diff --git )", patch):
        if change.partition(b"\n")[0].endswith(
            (b".mojom", b".typemap", b".ts", b".gn", b".gni")
        ):
            digest.update(change)
    return f"Chromium {version}\nBindings {digest.hexdigest()}".encode()


def declarations(output):
    # Chromium ships a mix of .d.ts files and preprocessed .ts modules.
    # Have the same compiler that resolves the imports emit the missing types.
    result = subprocess.run(
        [
            UI / "node_modules/.bin/tsc",
            "--listFiles",
            "--declaration",
            "--emitDeclarationOnly",
            "--noEmit",
            "false",
            "--rootDir",
            "..",
            "--outDir",
            output,
        ],
        cwd=UI,
        check=False,
        text=True,
        stdout=subprocess.PIPE,
    )
    if result.returncode:
        sys.exit(result.stdout)
    node = SRC / "third_party/node"
    modules = node / "node_modules"
    extras = {SRC / "LICENSE", node / "TYPES_LICENSE"}
    for line in result.stdout.splitlines():
        path = Path(line)
        if not path.is_relative_to(SRC):
            continue
        name = path.relative_to(SRC)
        if path.name.endswith(".d.ts"):
            yield name, path
        else:
            declaration = name.with_suffix(".d.ts")
            yield declaration, output / "chromium/src" / declaration

        # Lit uses package exports to resolve imports between its declarations.
        if path.is_relative_to(modules):
            parts = path.relative_to(modules).parts
            package = (
                modules.joinpath(*parts[:2])
                if parts[0].startswith("@")
                else modules / parts[0]
            )
            if (package / "package.json").exists():
                extras.update([package / "package.json", package / "LICENSE"])
    for path in extras:
        yield path.relative_to(SRC), path


def save(version, patch):
    with TemporaryDirectory(dir=UI) as folder:
        output = Path(folder)
        archive = output / ARCHIVE.name
        with ZipFile(archive, "w") as bundle:
            bundle.comment = fingerprint(version, patch)
            for name, path in sorted(declarations(output)):
                # ZipInfo defaults to a fixed timestamp for reproducible output.
                bundle.writestr(
                    ZipInfo(name.as_posix()), path.read_bytes(), ZIP_DEFLATED
                )
        if not ARCHIVE.exists() or archive.read_bytes() != ARCHIVE.read_bytes():
            archive.replace(ARCHIVE)
            print("Updated ui/chromium-types.zip")


def restore():
    version = (ROOT / "chromium_version.txt").read_text().strip()
    if not ARCHIVE.is_file():
        sys.exit("Missing ui/chromium-types.zip. Run 'just ui' to generate it.")
    with ZipFile(ARCHIVE) as bundle:
        if bundle.comment != fingerprint(version, patches.load()):
            sys.exit(
                "Chromium types are stale. Run 'just ui' and commit ui/chromium-types.zip."
            )
        if SRC.exists():
            sys.exit(
                "Refusing to extract CI declarations over an existing Chromium checkout."
            )
        SRC.mkdir(parents=True)
        bundle.extractall(SRC)


if __name__ == "__main__":
    restore()
