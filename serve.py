import datetime
import http.server
import re
import sys
import time


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        text = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode("utf-8", "replace")
        with open("/tmp/shots/web.log", "a", encoding="utf-8") as out:
            out.write(f"{datetime.datetime.now():%H:%M:%S} {text}\n")
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/slow?ms="):
            time.sleep(int(self.path[9:]) / 1000)
            self.send_response(204)
            self.end_headers()
            return
        if self.path == "/spot":
            found = re.findall(r" spot (\d+ \d+)", open("/tmp/shots/web.log", encoding="utf-8").read())
            self.send_response(200 if found else 404)
            self.end_headers()
            self.wfile.write((found or [""])[-1].encode())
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
