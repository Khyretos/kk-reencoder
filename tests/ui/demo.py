"""The page with made-up data, for screenshots and UI checks: python3 tests/ui/demo.py [port].

The real server and database code run on a temporary database; only the worker is a stand-in that moves
its progress along. No media, ffmpeg or GPU needed.
"""

import os
import random
import sys
import tempfile
import threading
import time
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "app"))

import rx_app  # noqa: E402
import rx_config  # noqa: E402
import rx_db  # noqa: E402
import server  # noqa: E402

GB = 1024 ** 3
# library, title, files, GB per file, codec, height, state
SERIES = [
    ("Series", "Harbour Lights", 24, 2.6, "h264", 1080, "ready"),
    ("Series", "The Glass Orchard", 36, 3.1, "h264", 1080, "running"),
    ("Series", "North of Nowhere", 18, 2.2, "h264", 1080, "done"),
    ("Series", "Paper Kingdoms", 40, 1.9, "h264", 1080, "partial"),
    ("Series", "Slow Trains", 12, 4.4, "hevc", 2160, "pending"),
    ("Series", "Second Tide", 30, 2.4, "h264", 1080, "finalize"),
    ("Series", "Copper Valley", 52, 1.4, "h264", 720, "done"),
    ("Series", "The Long Weekend", 8, 2.9, "h264", 1080, "failed"),
    ("Anime", "Lantern Street", 26, 1.3, "h264", 1080, "running"),
    ("Anime", "Cloud Atelier", 12, 1.4, "h264", 1080, "ready"),
    ("Anime", "Tin Moon", 64, 0.6, "h264", 720, "partial"),
    ("Anime", "Seven Rivers", 24, 1.1, "hevc", 1080, "done"),
    ("Anime", "Fox and Thunder", 50, 0.9, "h264", 1080, "pending"),
    ("Anime", "Kite Season", 13, 0.4, "av1", 1080, "skipped"),
    ("Movies", "Quiet Machines (2019)", 1, 14.2, "h264", 1080, "done"),
    ("Movies", "Blue Hour (2021)", 1, 22.8, "hevc", 2160, "skipped"),
    ("Movies", "The Last Ferry (2016)", 1, 11.6, "h264", 1080, "ready"),
    ("Movies", "Animated/Pebble (2020)", 1, 9.4, "h264", 1080, "done"),
    ("Movies", "Salt Road (2023)", 1, 17.5, "h264", 2160, "pending"),
    ("Movies", "Night Bakery (2018)", 1, 8.8, "vc1", 1080, "finalize"),
    ("Movies", "Paper Boats (2014)", 1, 7.9, "h264", 1080, "pending"),
    ("Cartoons", "Biscuit Patrol", 48, 0.5, "h264", 1080, "partial"),
    ("Cartoons", "Otter Post", 30, 0.7, "mpeg4", 720, "pending"),
    ("Cartoons", "Moss and Pip", 20, 0.6, "h264", 1080, "done"),
]


def seed(conn):
    """Fill the database the way a scan and a few weeks of encoding would."""
    rnd = random.Random(7)
    today = datetime.now(timezone.utc)
    jobs = []
    for lib, title, n, gb, codec, height, state in SERIES:
        for i in range(n):
            leaf = title.split("/")[-1]
            name = f"{leaf}.mkv" if n == 1 else f"{leaf} - S{i // 13 + 1:02d}E{i % 13 + 1:02d}.mkv"
            path = f"/media/{lib}/{title}/{name}"
            size = int(gb * GB * rnd.uniform(0.85, 1.15))
            rx_db.upsert_file(conn, {"path": path, "library": lib, "folder": title, "size": size, "mtime": 1.0,
                                     "codec": codec, "height": height, "bitrate_kbps": 8000, "duration_s": 2700.0})
            status = {"ready": "staged" if i < max(1, n * 2 // 3) else "encoded", "done": "encoded",
                      "partial": "encoded" if i < n // 2 else "pending", "running": "encoded" if i < n // 3 else "pending",
                      "finalize": "confirmed", "failed": "failed" if i in (2, 5) else "encoded",
                      "skipped": "skipped", "pending": "pending"}[state]
            if state == "partial" and i == 3:
                status = "skipped"
            if state == "running" and i == n // 3:
                status = "running"
                jobs.append({"path": path, "library": lib, "folder": title})
            if status in ("encoded", "staged", "confirmed"):
                ratio = rnd.uniform(0.34, 0.62)
                when = today - timedelta(days=rnd.randint(1, 45) if status == "encoded" else 0, hours=rnd.randint(0, 8))
                rx_db.set_result(conn, path, status=status, new_bytes=int(size * ratio), vmaf=round(rnd.uniform(95, 96.8), 2),
                                 quality=rnd.randint(21, 29), codec_after="av1", encoded_at=when.strftime("%Y-%m-%dT%H:%M:%SZ"))
            elif status == "failed":
                rx_db.set_result(conn, path, status=status, error="ffmpeg exit code 1: the container ran out of memory")
            elif status == "skipped":
                reason = "already AV1" if codec == "av1" else "HDR" if codec == "hevc" else "encode not smaller"
                rx_db.set_result(conn, path, status=status, reason=reason)
            else:
                rx_db.set_result(conn, path, status=status)
    for lib, title, prio in (("Series", "Paper Kingdoms", 5), ("Anime", "Tin Moon", 4)):
        rx_db.set_folder(conn, lib, title, priority=prio)
    rx_db.set_folder(conn, "Cartoons", "Otter Post", paused=True)
    rx_db.set_state(conn, "last_scan", (today - timedelta(hours=3)).strftime("%Y-%m-%dT%H:%M:%SZ"))
    return jobs


class DemoWorker:
    """Two encodes that move along (and stand still while paused)."""

    blocked = None
    scanning = False

    def __init__(self, conn, jobs):
        self.conn = conn
        self.jobs = [dict(j, phase=p, percent=pc, fps=f, eta_s=e) for j, (p, pc, f, e) in
                     zip(jobs, (("encoding", 63.0, 212.0, 540), ("quality search", 28.0, 96.0, 1260)))]
        self.last = time.time()

    def jobs_list(self):
        now = time.time()
        if rx_db.get_state(self.conn, "paused", "0") != "1":
            for j in self.jobs:
                j["percent"] = (j["percent"] + (now - self.last) * 0.12) % 100
                j["eta_s"] = max(30, j["eta_s"] - (now - self.last))
        self.last = now
        return [dict(j) for j in self.jobs]

    def request_scan(self):
        self.scanning = True
        threading.Timer(4, lambda: setattr(self, "scanning", False)).start()

    def scan_folder(self, library, folder):
        self.request_scan()


class DemoSampler:
    def sample(self, keys):
        t = time.time()
        return {"cpu_pct": 180, "cpu_share": 46 + 12 * ((t / 7) % 1), "cpus": 4, "mem_bytes": int(1.4 * GB), "mem_limit": 3 * GB,
                "jobs": {k: {"cpu_pct": 88.0, "rss_bytes": int(0.6 * GB)} for k in keys if k.startswith("/")}}


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 18080
    tmp = tempfile.mkdtemp(prefix="rx-demo-")
    cfg = rx_config.config_from_env({"RX_MODE": "stage", "RX_DB": f"{tmp}/demo.db", "RX_FRAMES_DIR": f"{tmp}/frames",
                                     "RX_WORK_DIR": f"{tmp}/work", "RX_REPORT_DIR": f"{tmp}/reports", "RX_ENCODER": "svt",
                                     "RX_ROOTS": "/media/Anime,/media/Cartoons,/media/Movies,/media/Series"})
    cfg["hardware"] = {"name": "Intel Quick Sync", "device": "/dev/dri/renderD128",
                       "gpus": [{"vendor": "Intel", "node": "/dev/dri/renderD128"}]}
    conn = rx_db.connect(cfg["db"])
    app = rx_app.App(conn, cfg, DemoWorker(conn, seed(conn)), DemoSampler())
    # the demo files do not exist on disk: only the database changes
    app.heal = lambda row: row
    app.ACTIONS = {k: (needs, (lambda path: None) if step else None, after) for k, (needs, step, after) in app.ACTIONS.items()}
    server.make_server(app, "127.0.0.1", port).serve_forever()


if __name__ == "__main__":
    main()
