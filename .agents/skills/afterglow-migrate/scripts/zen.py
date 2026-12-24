"""Translate the active Zen workspace and bookmark tree to a new Afterglow profile."""

import ctypes
import hashlib
import json
import re
import sqlite3
import time
import uuid
from collections import defaultdict

from history import CHROMIUM_EPOCH, address
from profiles import WORKSPACE, read_db, save

ROOTS = [
    ("bookmark_bar", "Bookmarks bar", "0bc5d13f-2cba-5d74-951f-3f233fe6c908"),
    ("other", "Other bookmarks", "82b081ec-3dd3-529c-8475-ab6c344590dd"),
    ("synced", "Mobile bookmarks", "4cf2e351-0e85-532b-bb37-df045d8f8d0f"),
]


def read_session(path):
    data = path.read_bytes()
    size = int.from_bytes(data[8:12], "little")
    if data[:8] != b"mozLz40\0" or not 0 < size <= 256 * 1024 * 1024:
        raise ValueError("Unexpected Zen session format")
    output = ctypes.create_string_buffer(size)
    lz4 = ctypes.CDLL("/opt/homebrew/lib/liblz4.dylib")
    written = lz4.LZ4_decompress_safe(data[12:], output, len(data) - 12, size)
    if written != size:
        raise ValueError("Incomplete Zen session")
    return json.loads(output.raw)


def window_data(profile):
    data = read_session(profile / "zen-sessions.jsonlz4")
    data["closed"] = []
    recent = profile / "sessionstore-backups/recovery.jsonlz4"
    if (profile / "sessionstore.jsonlz4").exists():
        recent = profile / "sessionstore.jsonlz4"
    if not recent.exists():
        return data
    session = read_session(recent)
    by_id = {t.get("zenSyncId"): i for i, t in enumerate(data["tabs"]) if t.get("zenSyncId")}
    for window in session["windows"]:
        if window.get("isPrivate"):
            continue
        if window.get("activeZenSpace"):
            data.setdefault("active", window["activeZenSpace"])
        for tab in window["tabs"]:
            if tab.get("zenIsEmpty") or tab.get("isPrivate"):
                continue
            key = tab.get("zenSyncId")
            if key not in by_id:
                data["tabs"].append(tab)
                if key:
                    by_id[key] = len(data["tabs"]) - 1
                continue
            index = by_id[key]
            if tab.get("lastAccessed", 0) >= data["tabs"][index].get("lastAccessed", 0):
                data["tabs"][index] = tab
        data["closed"].extend(window.get("_closedTabs", []))
    return data


def color(value):
    if isinstance(value, str) and value.startswith("light-dark("):
        value = value[11:].split(",", 1)[0]
    if isinstance(value, list) and len(value) >= 3:
        rgb = value[:3]
    elif isinstance(value, str) and value.startswith("color(srgb "):
        rgb = [float(c) * 255 for c in value[11:].rstrip(")").split()[:3]]
    elif isinstance(value, str) and re.fullmatch("#[0-9a-fA-F]{6}", value):
        return value
    else:
        return None
    return "#" + "".join(f"{max(0, min(255, round(x))):02x}" for x in rgb)


def theme_values(space):
    theme = space.get("theme") or {}
    colors = [color(stop.get("c")) for stop in theme.get("gradientColors", [])]
    colors = [v for v in colors if v][-3:] or ["#8685ff"]
    intensity = round(100 * theme.get("opacity", 0.65))
    noise = round(100 * theme.get("texture", 0.08))
    return (
        max(0, min(100, intensity)),
        max(0, min(100, noise)),
        json.dumps({"colors": colors, "positions": []}),
    )


def safe_title(value):
    text = (value or "")[:65535]
    if re.match("^(?:javascript|data|blob):", text, re.IGNORECASE):
        return ""
    if "://" in text and "@" in text and not address(text):
        return ""
    return text


def add_tabs(db, data, spaces, folders):
    now = int(time.time() * 1000)
    saved = 0
    skipped = 0
    archived = sorted(data["closed"], key=lambda item: item["closedAt"], reverse=True)
    active = [(t, 0) for t in data["tabs"]]
    closed = [(t["state"], t["closedAt"]) for t in archived[:500]]
    for pos, (t, when) in enumerate(active + closed, 1):
        if t.get("zenIsEmpty") or t.get("isPrivate"):
            continue
        entries = t.get("entries") or []
        initial = (t.get("_zenPinnedInitialState") or {}).get("entry", {})
        entry = (
            entries[min(len(entries) - 1, max(0, t.get("index", 1) - 1))] if entries else initial
        )
        url = address(entry.get("url"))
        if not url:
            skipped += 1
            continue
        space = spaces.get(t.get("zenWorkspace"), next(iter(spaces.values())))
        folder = folders.get((space, t.get("groupId")))
        section = "today"
        if not when and t.get("zenEssential"):
            section = "favorite"
        elif not when and t.get("pinned"):
            section = "pinned"
        title = safe_title(entry.get("title") or initial.get("title") or url)
        original = ""
        original_title = ""
        if section != "today":
            original = address(initial.get("url")) or url
            original_title = safe_title(initial.get("title") or title)
        visited = t.get("lastAccessed") or when or now
        db.execute(
            """INSERT INTO tabs(owner,id,position,space,folder,section,url,original,original_title,
                  title,name,custom_icon,visited,unread,split,vertical,weight,session_id,closed_id,closed,created)
                  VALUES('',?,?,?,?,?,?,?,?,?,'','',?,0,'',0,1,0,0,?,?)""",
            (
                str(uuid.uuid4()),
                pos * 1024,
                space,
                folder,
                section,
                url,
                original,
                original_title,
                title,
                visited,
                when,
                visited,
            ),
        )
        saved += 1
    if saved == 0 and len(active) > 2:
        raise ValueError("Zen tab format changed")
    return skipped


def workspace(target, profile):
    data = window_data(profile)
    spaces = {sp["uuid"]: str(uuid.uuid4()) for sp in data["spaces"]}
    if not spaces:
        raise ValueError("No Zen spaces found")
    folders = {
        (spaces[f["workspaceId"]], f["id"]): str(uuid.uuid4())
        for f in data.get("folders", [])
        if f.get("workspaceId") in spaces
    }
    with sqlite3.connect(target / WORKSPACE) as db:
        db.execute("PRAGMA foreign_keys=ON")
        version = db.execute("SELECT value FROM meta WHERE key='version'").fetchone()
        if (
            version != ("2",)
            or db.execute("SELECT count(*) FROM tabs").fetchone() != (0,)
            or db.execute("SELECT count(*) FROM spaces").fetchone() != (1,)
        ):
            raise ValueError("Expected a blank Afterglow workspace v2")
        db.execute("DELETE FROM spaces")
        for index, sp in enumerate(data["spaces"], 1):
            db.execute(
                """INSERT INTO spaces(owner,id,position,last,name,icon,appearance,intensity,noise,texture,stops)
                        VALUES('',?,?,NULL,?,'','auto',?,?,0,?)""",
                (
                    spaces[sp["uuid"]],
                    index * 1024,
                    sp.get("name") or f"Space {index}",
                    *theme_values(sp),
                ),
            )
        current = spaces.get(data.get("active"), next(iter(spaces.values())))
        db.execute("UPDATE windows SET current=?,revision=revision+1 WHERE id=''", (current,))
        for index, f in enumerate(data.get("folders", []), 1):
            space = spaces.get(f.get("workspaceId"))
            if not space:
                continue
            parent = folders.get((space, f.get("parentId")))
            db.execute(
                """INSERT INTO folders(owner,id,position,space,parent,name,icon,expanded)
                        VALUES('',?,?,?,?,?,'',?)""",
                (
                    folders[(space, f["id"])],
                    index * 1024,
                    space,
                    parent,
                    f["name"],
                    not f.get("collapsed"),
                ),
            )
        skipped = add_tabs(db, data, spaces, folders)
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("Invalid workspace links")
        counts = dict(
            db.execute(
                "SELECT CASE WHEN closed>0 THEN 'archived' ELSE section END,count(*) FROM tabs GROUP BY 1"
            )
        )
        return {
            "spaces": len(spaces),
            "folders": len(folders),
            **counts,
            "unsupported_tabs": skipped,
        }


def bookmarks(target, places):
    if (target / "Bookmarks").exists():
        raise ValueError("Expected a new bookmark store")
    rows = defaultdict(list)
    with read_db(places) as db:
        db.row_factory = sqlite3.Row
        for row in db.execute("""SELECT b.id,b.parent,b.dateAdded,b.lastModified,b.guid,b.type,
                coalesce(b.title,p.title,'') AS title,p.url FROM moz_bookmarks b
                LEFT JOIN moz_places p ON p.id=b.fk ORDER BY b.parent,b.position"""):
            rows[row["parent"]].append(row)
    now = str(time.time_ns() // 1000 + CHROMIUM_EPOCH)
    roots = {}
    for key, title, guid in ROOTS:
        roots[key] = {
            "type": "folder",
            "name": title,
            "guid": guid,
            "date_added": now,
            "date_modified": now,
            "children": [],
        }
    targets = {
        "toolbar_____": "bookmark_bar",
        "menu________": "other",
        "mobile______": "synced",
        "unfiled_____": "other",
    }
    counts = {"bookmarks": 0, "unsupported_bookmarks": 0}

    def append(parent, item):
        node = {
            "name": item["title"],
            "date_added": str((item["dateAdded"] or 0) + CHROMIUM_EPOCH),
            "guid": str(uuid.uuid4()),
        }
        if item["type"] == 1:
            link = address(item["url"])
            if not link:
                counts["unsupported_bookmarks"] += 1
                return
            node.update(type="url", url=link)
            counts["bookmarks"] += 1
        elif item["type"] == 2:
            node.update(
                type="folder",
                date_modified=str((item["lastModified"] or 0) + CHROMIUM_EPOCH),
                children=[],
            )
            for child in rows[item["id"]]:
                append(node, child)
        else:
            return
        parent["children"].append(node)

    for folder in rows[1]:
        if folder["guid"] in targets:
            for item in rows[folder["id"]]:
                append(roots[targets[folder["guid"]]], item)
    hashes = [hashlib.md5(usedforsecurity=False), hashlib.sha256()]
    index = 0

    def number(node):
        nonlocal index
        index += 1
        node["id"] = str(index)
        for h in hashes:
            h.update(node["id"].encode())
            h.update(node["name"].encode("utf-16-le"))
            h.update(node["type"].encode())
            h.update(node.get("url", "").encode())
        for child in node.get("children", []):
            number(child)

    for root in roots.values():
        number(root)
    save(
        target / "Bookmarks",
        {
            "version": 1,
            "roots": roots,
            "checksum": hashes[0].hexdigest(),
            "checksum_sha256": hashes[1].hexdigest(),
        },
    )
    return counts
