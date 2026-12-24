"""Import local URL visits, completed downloads and cached icons into a blank profile."""

import json
import sqlite3
import uuid
from collections import defaultdict
from urllib.parse import unquote, urlsplit

from profiles import read_db

CHROMIUM_EPOCH = 11644473600 * 1_000_000
FIREFOX_IMPORTED, OS_MIGRATION_IMPORTED = 3, 7
INTERNAL = {
    "settings",
    "downloads",
    "bookmarks",
    "extensions",
    "history",
    "password-manager",
    "flags",
    "version",
}


def address(raw):
    if not raw or len(raw) > 2_000_000 or "\x00" in raw:
        return ""
    try:
        u = urlsplit(raw)
        if u.username or u.password:
            return ""
        if (u.scheme in ("http", "https") and u.hostname) or (u.scheme == "file" and u.path):
            return raw
        if u.scheme in ("arc", "chrome") and u.hostname in INTERNAL:
            return "chrome://" + u.hostname + (u.path or "/")
        if (
            u.scheme == "view-source"
            and raw.startswith(("view-source:http://", "view-source:https://"))
            and address(raw[12:])
        ):
            return raw
    except ValueError:
        return ""
    return ""


class History:
    def __init__(self, db):
        self.db = db
        self.urls = {}
        self.visits = []
        self.sources = []
        self.stats = defaultdict(int)
        if (
            db.execute("SELECT count(*) FROM urls").fetchone()[0]
            or db.execute("SELECT count(*) FROM downloads").fetchone()[0]
        ):
            raise ValueError("History import requires an empty target")
        version = db.execute("SELECT value FROM meta WHERE key='version'").fetchone()[0]
        if int(version) != 70:
            raise ValueError("Review the target history schema for this version")

    def import_visits(self, path, firefox, include_downloads=False):
        if firefox:
            query = """SELECT v.id,p.url,p.title,v.visit_date,v.from_visit,v.visit_type,
                      p.hidden,0,0,NULL FROM moz_historyvisits v
                      JOIN moz_places p ON p.id=v.place_id"""
            if not include_downloads:
                query += " WHERE v.visit_type != 7"
            query += " ORDER BY v.id"
        else:
            query = """SELECT v.id,u.url,u.title,v.visit_time,v.from_visit,v.transition,
                      u.hidden,v.opener_visit,v.visit_duration,v.external_referrer_url
                      FROM visits v JOIN urls u ON u.id=v.url ORDER BY v.id"""
        index = {}
        rows = []
        source = FIREFOX_IMPORTED if firefox else OS_MIGRATION_IMPORTED
        with read_db(path) as origin:
            for (
                old_id,
                url,
                title,
                stamp,
                ref,
                transition,
                hidden,
                opener,
                duration,
                external,
            ) in origin.execute(query):
                url = address(url)
                if not url or not stamp or stamp < 0:
                    self.stats["unsupported_visits"] += 1
                    continue
                if firefox:
                    stamp += CHROMIUM_EPOCH
                    # Firefox visit_type values map to Chromium page transitions with chain boundaries.
                    transition = {2: 1, 3: 2, 4: 3, 5: -1073741824, 6: -2147483648, 8: 4, 9: 8}.get(
                        transition, 0
                    ) | 0x30000000
                typed = int((transition & 255) == 1)
                if url not in self.urls:
                    self.urls[url] = [len(self.urls) + 1, url, title or "", 0, 0, 0, hidden or 0]
                info = self.urls[url]
                info[3] += 1
                info[4] += typed
                info[6] = min(info[6], hidden or 0)
                if stamp >= info[5]:
                    info[5] = stamp
                    if title:
                        info[2] = title
                new_id = len(self.visits) + len(rows) + 1
                index[old_id] = new_id
                rows.append(
                    [
                        new_id,
                        info[0],
                        stamp,
                        ref,
                        transition,
                        opener,
                        duration or 0,
                        typed,
                        address(external),
                    ]
                )
        for row in rows:
            row[3] = index.get(row[3], 0)
            row[5] = index.get(row[5], 0)
            self.visits.append(row)
            self.sources.append((row[0], source))
        self.stats["firefox_visits" if firefox else "chromium_visits"] += len(rows)

    def write(self):
        self.db.executemany(
            "INSERT INTO urls(id,url,title,visit_count,typed_count,last_visit_time,hidden) VALUES(?,?,?,?,?,?,?)",
            self.urls.values(),
        )
        self.db.executemany(
            """INSERT INTO visits(id,url,visit_time,from_visit,transition,opener_visit,
            visit_duration,incremented_omnibox_typed_score,external_referrer_url,segment_id,visited_link_id)
            VALUES(?,?,?,?,?,?,?,?,?,0,0)""",
            self.visits,
        )
        self.db.executemany("INSERT INTO visit_source(id,source) VALUES(?,?)", self.sources)
        self.stats["urls"] = len(self.urls)
        if self.db.execute("SELECT count(*) FROM visits").fetchone()[0] != len(self.visits):
            raise ValueError("Visit count mismatch")

    def downloads(self, places):
        if places:
            with read_db(places) as db:
                annotations = db.execute("""SELECT p.url, d.content,m.content,max(v.visit_date)
                    FROM moz_places p JOIN moz_historyvisits v ON v.place_id=p.id AND v.visit_type=7
                    JOIN moz_annos d ON d.place_id=p.id JOIN moz_annos m ON m.place_id=p.id
                    JOIN moz_anno_attributes a ON a.id=d.anno_attribute_id AND a.name='downloads/destinationFileURI'
                    JOIN moz_anno_attributes b ON b.id=m.anno_attribute_id AND b.name='downloads/metaData'
                    GROUP BY p.id""")
                for url, uri, meta, stamp in annotations:
                    data = json.loads(meta)
                    if data["state"] != 1 or not uri.startswith("file:///") or not address(url):
                        continue
                    dest = unquote(urlsplit(uri).path)
                    end = int(data["endTime"]) * 1000 + CHROMIUM_EPOCH
                    size = int(data.get("fileSize", 0))
                    cursor = self.db.execute(
                        """INSERT INTO downloads(guid,current_path,target_path,start_time,
                        received_bytes,total_bytes,state,danger_type,interrupt_reason,hash,end_time,opened,
                        last_access_time,transient,referrer,site_url,embedder_download_data,tab_url,tab_referrer_url,
                        http_method,by_ext_id,by_ext_name,by_web_app_id,etag,last_modified,mime_type,original_mime_type)
                        VALUES(?,?,?,?,?,?,1,0,0,x'',?,0,0,0,'','','','','','GET','','','','','','','')""",
                        (str(uuid.uuid4()), dest, dest, stamp + CHROMIUM_EPOCH, size, size, end),
                    )
                    self.db.execute(
                        "INSERT INTO downloads_url_chains(id,chain_index,url) VALUES(?,0,?)",
                        (cursor.lastrowid, url),
                    )


def favicons(target, icon_path):
    with sqlite3.connect(target / "Favicons", uri=True) as db:
        if db.execute("SELECT count(*) FROM icon_mapping").fetchone()[0]:
            raise ValueError("Expected empty icon cache")
        if icon_path.is_file():
            with read_db(icon_path) as src:
                icons = {}
                for key, url, width, png in src.execute(
                    "SELECT id,icon_url,width,data FROM moz_icons WHERE width BETWEEN 1 AND 256"
                ):
                    if (
                        not address(url)
                        or not png
                        or not png.startswith(b"\x89PNG\r\n\x1a\n")
                        or len(png) < 24
                    ):
                        continue
                    icon = db.execute(
                        "SELECT id FROM favicons WHERE url=? AND icon_type=1", (url,)
                    ).fetchone()
                    icon_id = (
                        icon[0]
                        if icon
                        else db.execute(
                            "INSERT INTO favicons(url,icon_type) VALUES(?,1)", (url,)
                        ).lastrowid
                    )
                    icons[key] = icon_id
                    if not db.execute(
                        "SELECT 1 FROM favicon_bitmaps WHERE icon_id=? AND width=?",
                        (icon_id, width),
                    ).fetchone():
                        db.execute(
                            "INSERT INTO favicon_bitmaps(icon_id,last_updated,image_data,width,height,last_requested) VALUES(?,0,?,?,?,0)",
                            (icon_id, png, width, int.from_bytes(png[20:24], "big")),
                        )
                mapped = {r[0] for r in db.execute("SELECT page_url FROM icon_mapping")}
                for page, key in src.execute(
                    "SELECT p.page_url,i.icon_id FROM moz_pages_w_icons p JOIN moz_icons_to_pages i ON p.id=i.page_id"
                ):
                    if key in icons and page not in mapped and address(page):
                        db.execute(
                            "INSERT INTO icon_mapping(page_url,icon_id,page_url_type) VALUES(?,?,0)",
                            (page, icons[key]),
                        )
                        mapped.add(page)
        return db.execute("SELECT count(*) FROM icon_mapping").fetchone()[0]


def import_history(target, chromium_paths, firefox_paths, downloads=None, zen_history=None):
    with sqlite3.connect(target / "History") as db:
        history = History(db)
        for path in chromium_paths:
            history.import_visits(path, False)
        for path in firefox_paths:
            history.import_visits(
                path, True, include_downloads=path == zen_history and downloads is not None
            )
        history.write()
        history.downloads(downloads)
        history.stats["downloads"] = db.execute("SELECT count(*) FROM downloads").fetchone()[0]
    return dict(history.stats)
