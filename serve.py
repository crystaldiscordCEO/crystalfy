import http.server
import io
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

LOG = "/tmp/web.log"
ORDER = "/tmp/order.txt"
START = time.time()
SONG = os.environ.get("SONG", "list.m3u8")
REFUSED = {"1316258221"}
SLOW = {"102": 4}
plain = {"on": False}
OWNER = "11111111-1111-4111-8111-111111111111"
SHELF = [{"id": f"00000000-0000-4000-8000-00000000000{n}", "owner": OWNER, "kind": kind, "title": title, "artist": "luna", "art": False, "seconds": 14, "plays": 3} for n, kind, title in ((1, "mp3", "Own"), (2, "m4a", "Next"))]


def twins(words, most=5):
    with urllib.request.urlopen(f"https://api.deezer.com/search?limit={most}&q={urllib.parse.quote(words)}", timeout=8) as answer:
        found = json.load(answer).get("data", [])
    return [{"id": str(800000000 + x["id"] % 99999999), "title": x["title"], "user": {"username": x["artist"]["name"]}, "duration": x["duration"] * 1000, "playback_count": 5000000, "permalink_url": f"https://soundcloud.com/x/{x['id']}"} for x in found]


def write(text):
    with open(LOG, "a", encoding="utf-8") as out:
        out.write(f"{time.time() - START:6.1f} {text}\n")


def seen():
    return open(LOG, encoding="utf-8").read()


class Handler(http.server.SimpleHTTPRequestHandler):
    timeout = 20

    def answer(self, status, text, kind="application/json"):
        data = text.encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        text = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode("utf-8", "replace")
        if self.path == "/functions/v1/soundcloud":
            body = json.loads(text)
            play = body.get("play")
            write(f"server asked {text[:120]}")
            if play in REFUSED:
                return self.answer(429, json.dumps({"error": "busy", "wait": 1}))
            if play:
                time.sleep(SLOW.get(play, .5))
                return self.answer(200, json.dumps({"url": f"http://localhost:8099/song/{SONG}?song={play}"}))
            if "Tube" in body.get("q", ""):
                time.sleep(2.2)
                return self.answer(200, json.dumps({"next": None, "tracks": [{"id": "105", "title": "Tube", "user": {"username": "luna"}, "duration": 262000, "permalink_url": "https://soundcloud.com/luna/tube"}]}))
            if body.get("q") or body.get("like"):
                time.sleep(1)
                return self.answer(200, json.dumps({"next": None, "tracks": twins(body.get("q") or "Rihanna", 5 if body.get("q") else 25)}))
            return self.answer(400, json.dumps({"error": "question"}))
        if self.path.startswith("/rest/v1/rpc/"):
            return self.answer(200, json.dumps(SHELF if self.path.endswith("track_shelf") else None))
        if self.path == "/plain":
            plain["on"] = text == "1"
        elif self.path == "/order":
            open(ORDER, "w", encoding="utf-8").write(text)
        else:
            write(text)
        self.answer(200, "{}")

    def send_head(self):
        path = self.translate_path(self.path)
        span = re.match(r"bytes=(\d+)-(\d*)$", self.headers.get("Range", ""))
        if not span or not os.path.isfile(path):
            return super().send_head()
        size = os.path.getsize(path)
        begin = int(span[1])
        end = min(int(span[2] or size - 1), size - 1)
        with open(path, "rb") as source:
            source.seek(begin)
            part = source.read(end - begin + 1)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {begin}-{end}/{size}")
        self.send_header("Content-Length", str(len(part)))
        self.end_headers()
        return io.BytesIO(part)

    def do_GET(self):
        if self.path == "/seed.js":
            seed = open(os.path.join(sys.argv[1], "seed.js"), encoding="utf-8").read()
            return self.answer(200, f"window.PLAIN = {'true' if plain['on'] else 'false'};\n{seed}", "text/javascript")
        if self.path == "/order":
            return self.answer(200, open(ORDER, encoding="utf-8").read() if os.path.exists(ORDER) else "", "text/plain")
        if self.path == "/fresh":
            return self.answer(200 if re.search(r" page \w+ ready", seen().rsplit(" waiting\n", 1)[-1]) else 404, "{}")
        if self.path.startswith("/last?"):
            found = re.findall(rf" {re.escape(self.path[6:])} (.+)", seen())
            return self.answer(200 if found else 404, (found or [""])[-1], "text/plain")
        if self.path.startswith("/song/list.m3u8"):
            write(f"song asked {self.path}")
        if self.path.startswith(("/functions/", "/rest/", "/auth/")):
            return self.answer(404, "{}")
        return super().do_GET()

    def log_message(self, *args):
        pass


Handler.extensions_map.update({".webmanifest": "application/manifest+json", ".m3u8": "application/vnd.apple.mpegurl", ".ts": "video/mp2t", ".m4a": "audio/mp4", ".mp3": "audio/mpeg"})
open(LOG, "a").close()
http.server.ThreadingHTTPServer(("127.0.0.1", 8099), lambda *a: Handler(*a, directory=sys.argv[1])).serve_forever()
