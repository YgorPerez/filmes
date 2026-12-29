"""Linux loopback regression. Run NGINX_BIN=/path/to/nginx python3 frontend/nginx/test_admission.py."""

import os
import signal
import socket
import subprocess
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import count
from pathlib import Path
from queue import Queue
from threading import Event, Thread

CLICK = {"Sec-Fetch-User": "?1", "Sec-Fetch-Mode": "navigate"}
OK = (200, None)
BUSY = (429, "5")


def configuration(port, upstream, source):
    # Keep the deployed maps, zones and HTTPS locations. Replace host paths
    # and the blue/green include so all traffic stays on loopback.
    policy = source[source.index("map $http_cookie") : source.index("server {")]
    start = source.index("  location / {", source.index("listen 443 ssl;"))
    locations = source[start : source.index("\n}", start)]
    locations = locations.replace(
        "include /etc/nginx/filmes/filmes-app.conf;",
        f"proxy_pass http://127.0.0.1:{upstream};",
    )
    return f"""
daemon off; worker_processes 2; pid nginx.pid; error_log stderr warn;
events {{ worker_connections 128; }}
http {{
    access_log off;
    client_body_temp_path body; proxy_temp_path proxy;
    fastcgi_temp_path fast; uwsgi_temp_path uw; scgi_temp_path sc;
    {policy.replace('/var/cache/nginx/filmes', 'cache')}
    server {{
        listen 127.0.0.1:{port};
        {locations.replace('/opt/filmes', 'public')}
    }}
}}
"""


class Admission(unittest.TestCase):
    source = Path(__file__).with_name("filmes.conf").read_text()

    def setUp(self):
        self.arrivals = Queue()
        self.release = Event()
        self.addresses = count(2)

        class Origin(BaseHTTPRequestHandler):
            def do_GET(handler):
                if handler.path.endswith("/hold"):
                    self.arrivals.put(handler.path)
                    self.release.wait(10)
                if handler.path.endswith("/limited"):
                    handler.send_response(429)
                    handler.send_header("Retry-After", "60")
                    handler.end_headers()
                    handler.wfile.write(b"Origin limit")
                    return
                handler.send_response(200)
                handler.end_headers()

            def log_message(handler, *args):
                pass

        origin = ThreadingHTTPServer(("127.0.0.1", 0), Origin)
        self.addCleanup(origin.server_close)
        Thread(target=origin.serve_forever, daemon=True).start()
        self.addCleanup(origin.shutdown)
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        # Pass an already listening socket as on Nginx's binary upgrade.
        # This avoids racing startup or another test binding the same port.
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            sock.listen()
            # As on a real upgrade, a worker losing the accept race must never block.
            sock.setblocking(False)
            self.port = sock.getsockname()[1]
            Path(folder.name, "test.conf").write_text(configuration(self.port, origin.server_port, self.source))
            nginx = subprocess.Popen(
                [os.getenv("NGINX_BIN", "nginx"), "-p", folder.name, "-c", "test.conf", "-e", "stderr"],
                env={**os.environ, "NGINX": f"{sock.fileno()};"},
                pass_fds=(sock.fileno(),),
            )
        self.addCleanup(nginx.wait, timeout=5)
        self.addCleanup(nginx.send_signal, signal.SIGQUIT)
        self.pool = ThreadPoolExecutor(12)
        self.addCleanup(self.pool.shutdown)
        self.addCleanup(self.release.set)

    def response(self, path, headers=None):
        address = f"127.0.0.{next(self.addresses)}"
        client = HTTPConnection("127.0.0.1", self.port, timeout=6, source_address=(address, 0))
        try:
            client.request("GET", path, headers=headers or {})
            response = client.getresponse()
            return response.status, response.headers, response.read().decode()
        finally:
            client.close()

    def read(self, path, headers=None):
        status, fields, _ = self.response(path, headers)
        return status, fields.get("Retry-After")

    def hold(self, path, headers=None):
        request = self.pool.submit(self.read, path, headers)
        self.assertEqual(self.arrivals.get(timeout=4), path)
        return request

    def test_manual_retry_only_for_proxy_rejections(self):
        self.hold("/nome/hold")
        status, fields, page = self.response("/filme/private-title?q=private-query")
        self.assertEqual((status, fields.get("Retry-After")), BUSY)
        self.assertEqual(fields.get_content_type(), "text/html")
        self.assertIn("5 segundos", page)
        self.assertIn('href="">Tentar novamente</a>', page)
        self.assertNotIn("private-", page)
        self.assertNotRegex(page.lower(), r"<script|refresh|src=|https?://")
        for path in ["/filme/limited", "/api/limited"]:
            status, fields, body = self.response(path, CLICK)
            self.assertEqual(status, 429)
            self.assertEqual(fields.get_all("Retry-After"), ["60"])
            self.assertEqual(body, "Origin limit")

    def test_third_visitor_opens_a_title(self):
        held = [self.hold("/nome/hold", CLICK), self.hold("/serie/hold", CLICK)]
        self.assertEqual(self.read("/filme/a", CLICK), OK)
        self.release.set()
        for request in held:
            self.assertEqual(request.result(), OK)

    def test_one_background_read_and_three_clicks_across_all_addresses(self):
        held = [self.hold("/nome/hold")]
        self.assertEqual(self.read("/pais/a", {"Sec-Fetch-User": "?1"}), BUSY)
        held.extend(self.hold("/filme/hold", CLICK) for _ in range(3))
        self.assertEqual(self.read("/serie/a", CLICK), BUSY)
        self.assertEqual(self.read("/nome/a", {"Cookie": "__Host-session=" + "a" * 43}), OK)
        for path in ["/api/a", "/api/video/a", "/assets/a", "/saude"]:
            self.assertEqual(self.read(path), OK)
        self.release.set()
        for request in held:
            self.assertEqual(request.result(), OK)
        self.assertEqual(self.read("/filme/b", CLICK), OK)

    def test_rapid_sequential_clicks_are_paced(self):
        start = time.monotonic()
        for _ in range(6):
            self.assertEqual(self.read("/filme/a", CLICK), OK)
        self.assertGreaterEqual(time.monotonic() - start, 1.95)

    def test_sustained_mixed_overload(self):
        # Fill both bursts sequentially so concurrency cannot mask the rate limit.
        start = time.monotonic()
        for _ in range(4):
            for headers in (CLICK, {}):
                self.assertEqual(self.read("/nome/a", headers), OK)
        accepted = 0
        for _ in range(3):
            requests = [
                self.pool.submit(self.read, "/serie/a", headers)
                for headers in (CLICK, {}) * 6
            ]
            results = [request.result() for request in requests]
            self.assertIn(BUSY, results)
            self.assertTrue(set(results) <= {OK, BUSY})
            accepted += results.count(OK)
            self.assertLessEqual(accepted, 2 * (time.monotonic() - start + 0.05))
        self.assertGreaterEqual(accepted, 6)


if __name__ == "__main__":
    unittest.main()
