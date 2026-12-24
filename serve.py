import http.server
import sys

LOG = "/tmp/web.log"


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        text = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode("utf-8", "replace")
        with open(LOG, "a", encoding="utf-8") as out:
            out.write(text + "\n")
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if not self.path.startswith("/ready?"):
            return super().do_GET()
        seen = open(LOG, encoding="utf-8").read()
        self.send_response(200 if f"page {self.path[7:].replace('+', ' ')}" in seen else 404)
        self.end_headers()

    def log_message(self, *args):
        pass


Handler.extensions_map[".webmanifest"] = "application/manifest+json"
open(LOG, "a").close()
http.server.ThreadingHTTPServer(("127.0.0.1", 8099), lambda *a: Handler(*a, directory=sys.argv[1])).serve_forever()
