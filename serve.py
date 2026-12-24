import datetime
import http.server
import io
import os
import re
import signal
import subprocess
import sys
import time

FILMS = []
SITE = {"moved": False}
PROBE = """<script>
addEventListener("load", () => setTimeout(() => {
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;visibility:hidden;top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom)";
  document.body.append(box);
  const { top, bottom } = box.getBoundingClientRect();
  fetch("/log", { method: "POST", body: `page NAME standalone=${navigator.standalone} mode=${matchMedia("(display-mode: standalone)").matches} size=${innerWidth}x${innerHeight} screen=${screen.width}x${screen.height} top=${top} bottom=${innerHeight - bottom} sheet=${!!document.querySelector(".home-screen")} at=${location.href} saved=${localStorage.length} agent=${navigator.userAgent}` });
}, 1500));
</script>
</head>"""


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        text = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode("utf-8", "replace")
        with open("/tmp/shots/web.log", "a", encoding="utf-8") as out:
            out.write(f"{datetime.datetime.now():%H:%M:%S} {text}\n")
        self.send_response(204)
        self.end_headers()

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
        if self.path == "/order":
            try:
                text = open("/tmp/order.txt", "rb").read()
            except FileNotFoundError:
                text = b""
            self.send_response(200)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(text)))
            self.end_headers()
            self.wfile.write(text)
            return
        if self.path.startswith("/slow?ms="):
            time.sleep(int(self.path[9:]) / 1000)
            self.send_response(204)
            self.end_headers()
            return
        if self.path.startswith("/film?"):
            name = self.path[6:]
            if name == "stop":
                for film in FILMS:
                    film.send_signal(signal.SIGINT)
                    film.wait(20)
                FILMS.clear()
            else:
                FILMS.append(subprocess.Popen(["xcrun", "simctl", "io", os.environ["ID"], "recordVideo", "--codec", "h264", "--force", f"/tmp/shots/{name}.mov"], stderr=open("/tmp/shots/film.txt", "a")))
                time.sleep(2)
            self.send_response(204)
            self.end_headers()
            return
        if self.path == "/moved":
            SITE["moved"] = True
            self.send_response(204)
            self.end_headers()
            return
        copy = re.match(r"/(old|new)/([^?]*)", self.path)
        if copy and copy[1] == "old" and SITE["moved"]:
            self.send_response(301)
            self.send_header("Location", f"http://127.0.0.1:8099/new/{copy[2]}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if copy and copy[2] in ("", "index.html", "manifest.webmanifest"):
            file = copy[2] or "index.html"
            name = copy[1].title()
            text = open(os.path.join(self.directory, "app", file), encoding="utf-8").read()
            text = text.replace('app-title" content="Crystalfy"', f'app-title" content="{name}"').replace('name": "Crystalfy"', f'name": "{name}"')
            text = text.replace("</head>", PROBE.replace("NAME", name), 1)
            data = text.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8" if file.endswith("html") else "application/manifest+json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if copy:
            self.path = f"/app/{copy[2]}"
        if self.path.startswith("/start/") and re.search(r"\.(css|js)(\?|$)", self.path):
            time.sleep(1.2 if ".css" in self.path else .1)
        if self.path == "/spot":
            found = re.findall(r" spot (\d+ \d+)", open("/tmp/shots/web.log", encoding="utf-8").read())
            self.send_response(200 if found else 404)
            self.end_headers()
            self.wfile.write((found or [""])[-1].encode())
            return
        if self.path == "/state":
            found = re.findall(r'"time":([\d.]+).*?"paused":(true|false).*?"n":(-?\d+)', open("/tmp/shots/web.log", encoding="utf-8").read())
            self.send_response(200 if found else 404)
            self.end_headers()
            at, paused, n = (found or [("0", "true", "-1")])[-1]
            self.wfile.write(f"{'paused' if paused == 'true' else 'plays'} {n} {at}".encode())
            return
        if not self.path.startswith("/ready?"):
            return super().do_GET()
        try:
            seen = open("/tmp/shots/web.log", encoding="utf-8").read()
        except FileNotFoundError:
            seen = ""
        self.send_response(200 if f" {self.path[7:]} ready\n" in seen else 404)
        self.end_headers()

    def log_message(self, *args):
        pass


Handler.extensions_map.update({".webmanifest": "application/manifest+json", ".m3u8": "application/vnd.apple.mpegurl", ".m4s": "video/iso.segment"})
http.server.ThreadingHTTPServer(("127.0.0.1", 8099), lambda *a: Handler(*a, directory=sys.argv[1])).serve_forever()
