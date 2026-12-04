"""Small local web server for testing Terjiman Web (python tools/serve_web.py [port]; the default port is 8766).

Serves the web/ folder at http://localhost:8766/ (add ?demo=1 for canned answers without internet).
Python's own server can send JavaScript with the wrong type on Windows, which stops the page's modules from
loading, so the types are set here. Nothing is cached, so every reload shows your edits; on localhost the page
also leaves out its offline copy unless the address has ?sw=1.
"""
import functools
import http.server
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")

TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".ttf": "font/ttf",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".txt": "text/plain; charset=utf-8",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **TYPES}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    print(f"Terjiman Web test server: http://localhost:{PORT}/  (folder: {ROOT})", flush=True)
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), functools.partial(Handler, directory=ROOT)).serve_forever()
