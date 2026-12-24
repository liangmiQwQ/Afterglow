"""Prepare, check, and activate a fresh Afterglow profile on macOS."""

import argparse
import configparser
import os
import sqlite3
import subprocess
import tempfile
import time
from pathlib import Path

from history import favicons, import_history
from profiles import (
    ARC,
    LIVE,
    SUPPORT,
    WORKSPACE,
    check_closed,
    create_profile,
    load,
    read_db,
    save,
)
from zen import bookmarks, workspace


def active_zen():
    zen = SUPPORT / "zen"
    ini = configparser.ConfigParser()
    ini.read(zen / "profiles.ini")
    candidates = [
        zen / s["Default"] for s in ini.values() if s.name.startswith("Install") and "Default" in s
    ]
    profiles = {p.resolve() for p in candidates if (p / "places.sqlite").is_file()}
    profiles.update(p.parent.resolve() for p in (zen / "Profiles").glob("*/places.sqlite"))
    for section in ini.values():
        if section.name.startswith("Profile") and section.get("Path"):
            path = zen / section["Path"]
            if (path / "places.sqlite").is_file():
                profiles.add(path.resolve())
    if len(profiles) != 1:
        raise ValueError("Use --zen-profile to select one profile")
    return profiles.pop()


def arc_names():
    return (
        list(load(ARC / "User Data/Local State")["profile"]["info_cache"]) if ARC.is_dir() else []
    )


def snapshot(path, dest):
    dest.mkdir(mode=0o700, parents=True, exist_ok=True)
    files = [path, path.with_name(path.name + "-wal"), path.with_name(path.name + "-journal")]

    def versions():
        return [(f.name, f.stat().st_size, f.stat().st_mtime_ns) for f in files if f.exists()]

    for _ in range(6):
        try:
            before = versions()
            for f in files:
                out = dest / f.name
                out.unlink(missing_ok=True)
                if f.is_file():
                    subprocess.run(["cp", "-c", str(f), str(out)], check=True)
            if before == versions():
                break
        except FileNotFoundError:
            pass
        time.sleep(0.5)
    else:
        raise RuntimeError("Source is busy, retry after it finishes saving")
    out = dest / path.name
    if not out.is_file():
        raise FileNotFoundError(path.name)
    with sqlite3.connect(out) as db:
        if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise ValueError("Unstable snapshot")
        db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()
        db.execute("PRAGMA journal_mode=DELETE")
    db.close()
    return out


def count_links(node):
    return int(node["type"] == "url") + sum(count_links(c) for c in node.get("children", []))


def verify(root):
    check_closed(root)
    profile = root / "Default"
    if set(load(root / "Local State")["profile"]["info_cache"]) != {"Default"}:
        raise ValueError("Expected one Afterglow profile")
    if load(profile / "Preferences")["profile"]["exit_type"] != "Normal":
        raise ValueError("Afterglow did not close normally")
    for name in ["History", WORKSPACE, "Favicons"]:
        with read_db(profile / name) as db:
            if (
                db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]
                or db.execute("PRAGMA foreign_key_check").fetchone()
            ):
                raise ValueError(f"Invalid {name} database")
    with read_db(profile / "History") as db:
        if db.execute(
            "SELECT 1 FROM visits v LEFT JOIN urls u ON u.id=v.url WHERE u.id IS NULL LIMIT 1"
        ).fetchone():
            raise ValueError("Orphan history entry")
        if db.execute(
            "SELECT 1 FROM visit_source s LEFT JOIN visits v ON v.id=s.id WHERE v.id IS NULL LIMIT 1"
        ).fetchone():
            raise ValueError("Orphan visit source")
        result = dict(
            db.execute(
                """SELECT CASE s.source WHEN 3 THEN 'firefox_visits' WHEN 7 THEN 'chromium_visits' ELSE 'other' END,
                          count(*) FROM visit_source s JOIN visits v ON s.id=v.id GROUP BY 1"""
            )
        )
        result["downloads"] = db.execute("SELECT count(*) FROM downloads").fetchone()[0]
        result["urls"] = db.execute("SELECT count(*) FROM urls").fetchone()[0]
    with read_db(profile / WORKSPACE) as db:
        result.update(
            dict(
                db.execute(
                    "SELECT CASE WHEN closed>0 THEN 'archived' ELSE section END,count(*) FROM tabs GROUP BY 1"
                )
            )
        )
        for table in ["spaces", "folders"]:
            result[table] = db.execute("SELECT count(*) FROM " + table).fetchone()[0]
    store = profile / "Bookmarks"
    result["bookmarks"] = (
        sum(count_links(r) for r in load(store)["roots"].values()) if store.exists() else 0
    )
    return result


def source_paths(args):
    if any(n not in arc_names() or Path(n).name != n or n in (".", "..") for n in args.arc_profile):
        raise ValueError("Choose an existing Arc profile directory")
    chromium = [
        ARC / "User Data" / name / "History" for name in args.arc_profile
    ] + args.chromium_history
    firefox = list(args.firefox_history)
    zen = None
    if args.zen_data:
        zen = args.zen_profile or active_zen()
        if "history" in args.zen_data:
            firefox.append(zen / "places.sqlite")
    elif args.zen_profile:
        raise ValueError("Select the desired Zen categories with --zen-data")
    sources = chromium + firefox
    if not sources and not args.zen_data:
        raise ValueError("Select one or more sources and categories explicitly")
    if len({p.resolve() for p in sources}) != len(sources):
        raise ValueError("The same history was selected twice")
    if any(p.name != "History" or not p.is_file() for p in chromium):
        raise ValueError("Expected a Chromium History database")
    if any(p.name != "places.sqlite" or not p.is_file() for p in firefox):
        raise ValueError("Expected a Firefox places.sqlite database")
    return zen, chromium, firefox


def prepare(folder, args):
    zen, chromium, firefox = source_paths(args)
    folder.mkdir(mode=0o700)
    root = folder / "Afterglow"
    root.mkdir(mode=0o700)
    create_profile(root, "Default")
    target = root / "Default"
    categories = set(args.zen_data)
    with tempfile.TemporaryDirectory(dir=folder) as stage:
        copies = {}

        def copy(path):
            key = path.resolve()
            if key not in copies:
                copies[key] = snapshot(path, Path(stage) / str(len(copies)))
            return copies[key]

        places = copy(zen / "places.sqlite") if categories & {"downloads", "bookmarks"} else None
        report = import_history(
            target,
            [copy(p) for p in chromium],
            [copy(p) for p in firefox],
            places if "downloads" in categories else None,
            zen_history=copy(zen / "places.sqlite") if "history" in categories else None,
        )
        if "icons" in categories:
            report["icon_links"] = favicons(target, copy(zen / "favicons.sqlite"))
        if "bookmarks" in categories:
            report.update(bookmarks(target, places))
        if "workspace" in categories:
            report.update(workspace(target, zen))
    actual = verify(root)
    if any(
        actual.get(k, 0) != v
        for k, v in report.items()
        if k
        not in ("icon_links", "unsupported_bookmarks", "unsupported_tabs", "unsupported_visits")
    ):
        raise ValueError("Staged profile counts differ")
    save(
        folder / "summary.json",
        {
            "arc_profiles": args.arc_profile,
            "zen_data": sorted(categories),
            "chromium_sources": len(chromium),
            "firefox_sources": len(firefox),
            "counts": actual,
            "details": report,
        },
    )
    print("Prepared", report)


def activate(folder, replace):
    check_closed(LIVE)
    root = folder / "Afterglow"
    if folder.stat().st_uid != os.getuid() or folder.stat().st_mode & 0o077:
        raise ValueError("Choose the private folder created by --prepare")
    if (
        root.is_symlink()
        or root.resolve() == LIVE.resolve()
        or LIVE.resolve() in root.resolve().parents
        or LIVE.is_symlink()
    ):
        raise ValueError("Choose a separate local staging path")
    report = load(folder / "summary.json")
    if verify(root) != report["counts"]:
        raise ValueError("Staged profile changed. Prepare it again")
    previous = LIVE.stat() if LIVE.exists() else None
    if previous and not replace:
        raise ValueError("Existing profile. Activation requires explicit replacement permission")
    if root.stat().st_dev != SUPPORT.stat().st_dev:
        raise ValueError("Prepare on the same disk as Application Support")
    parent = SUPPORT / "Afterglow Backups"
    parent.mkdir(exist_ok=True, mode=0o700)
    backup = Path(tempfile.mkdtemp(prefix=time.strftime("%Y%m%d-%H%M%S-"), dir=parent))
    with (
        read_db(root / "Default/History") as src,
        sqlite3.connect(backup / "History.complete.sqlite") as dest,
    ):
        src.backup(dest)
        dest.execute("PRAGMA journal_mode=DELETE")
        if dest.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise ValueError("History snapshot failed")
    save(backup / "migration.json", report)
    check_closed(LIVE)
    check_closed(root)
    if LIVE.is_symlink() or LIVE.exists() != bool(previous):
        raise RuntimeError("Destination changed during preparation")
    if previous:
        if not replace or not os.path.samestat(previous, LIVE.stat()):
            raise RuntimeError("Destination changed during preparation")
        LIVE.rename(backup / "Afterglow")
    try:
        root.rename(LIVE)
    except OSError:
        if not LIVE.exists() and (backup / "Afterglow").exists():
            (backup / "Afterglow").rename(LIVE)
        raise
    print("Active", verify(LIVE))
    print("Backup", backup)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    operation = parser.add_mutually_exclusive_group()
    operation.add_argument("--prepare", type=Path, metavar="NEW_DIRECTORY")
    operation.add_argument("--activate", type=Path, metavar="PREPARED_DIRECTORY")
    operation.add_argument("--verify", type=Path, metavar="CLOSED_USER_DATA")
    parser.add_argument("--replace", action="store_true")
    parser.add_argument(
        "--zen-profile", type=Path, help="Zen profile directory if automatic detection is ambiguous"
    )
    parser.add_argument(
        "--zen-data",
        choices=["bookmarks", "workspace", "history", "downloads", "icons"],
        nargs="+",
        default=[],
    )
    parser.add_argument(
        "--chromium-history",
        type=Path,
        action="append",
        default=[],
        metavar="HISTORY_FILE",
        help="Include visits from a Chromium History file",
    )
    parser.add_argument(
        "--firefox-history",
        type=Path,
        action="append",
        default=[],
        metavar="PLACES_FILE",
        help="Include visits from a Firefox places.sqlite file",
    )
    parser.add_argument(
        "--arc-profile",
        action="append",
        default=[],
        help="Include visits only. Repeat to include additional named directories.",
    )
    args = parser.parse_args()
    if args.replace and not args.activate:
        parser.error("--replace only applies to --activate")
    if not args.prepare and any(
        (
            args.zen_data,
            args.zen_profile,
            args.arc_profile,
            args.chromium_history,
            args.firefox_history,
        )
    ):
        parser.error("Source parameters apply to --prepare only")
    if args.prepare:
        prepare(args.prepare.resolve(), args)
    elif args.activate:
        activate(args.activate.resolve(), args.replace)
    elif args.verify:
        print(verify(args.verify.resolve()))
    else:
        print(
            "Zen candidates:",
            [p.parent.name for p in (SUPPORT / "zen/Profiles").glob("*/places.sqlite")],
        )
        print("Available Arc profile directories:", arc_names())
        print(
            "Existing Afterglow:", LIVE.is_dir(), "locked:", (LIVE / "SingletonLock").is_symlink()
        )


if __name__ == "__main__":
    main()
