"""Launch the opt-in Space prototype in two disposable local profiles."""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import tempfile
from threading import Thread


ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "chromium/src/out/Local/Afterglow.app"


class Note(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/":
            self.send_error(404)
            return
        body = Path(__file__).with_suffix(".html").read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


def launch(notes=False):
    if not APP.is_dir():
        raise SystemExit("Run 'just build' first.")
    data = Path(tempfile.mkdtemp(prefix="Afterglow-Prototype-"))
    print(f"Test data in {data}", flush=True)
    profiles = {}
    for folder, name in (("Default", "Work"), ("Profile 1", "Personal")):
        profiles[folder] = {
            "name": name,
            "avatar_icon": "chrome://theme/IDR_PROFILE_AVATAR_26",
            "is_using_default_name": False,
            "is_using_default_avatar": True,
        }
        (data / folder).mkdir()
        prefs = {"profile": {"name": name, "exit_type": "Normal"}}
        (data / folder / "Preferences").write_text(json.dumps(prefs))
    # Chromium uses profiles_created as the next directory number. Profile 1
    # is already occupied by Personal, even before that Space has a tab.
    state = {"profile": {"info_cache": profiles, "profiles_created": 2, "last_used": "Default",
                         "last_active_profiles": ["Default"]}}
    (data / "Local State").write_text(json.dumps(state))

    command = [
        "open", "-n", "-W", APP, "--args",
        f"--user-data-dir={data}",
        f"--breakpad-dump-location={data / 'Crashpad'}",
        "--profile-directory=Default",
        "--afterglow-space-prototype=Profile 1",
        "--no-first-run", "--no-default-browser-check", "--use-mock-keychain",
        "--disable-notifications", "--disable-component-update",
        "--disable-background-networking", "--disable-sync",
    ]
    if not notes:
        subprocess.run(command, check=True)
        return

    # Only the optional storage test needs a loopback origin.
    with ThreadingHTTPServer(("127.0.0.1", 0), Note) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            command.append(f"--afterglow-space-start-url=http://127.0.0.1:{server.server_port}/")
            subprocess.run(command, check=True)
        finally:
            server.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--notes", action="store_true", help="Open local storage test pages")
    launch(parser.parse_args().notes)
