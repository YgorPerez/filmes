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


def configuration(port, upstream):
    # Keep the deployed maps, zones and HTTPS locations. Replace host paths
    # and the blue/green include so all traffic stays on loopback.
    source = Path(__file__).with_name("filmes.conf").read_text()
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
    def setUp(self):
        self.arrivals = Queue()
        self.release = Event()
        self.addresses = count(2)

        class Origin(BaseHTTPRequestHandler):
            def do_GET(handler):
                if handler.path.endswith("/hold"):
                    self.arrivals.put(handler.path)
                    self.release.wait(10)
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
            self.port = sock.getsockname()[1]
            Path(folder.name, "test.conf").write_text(configuration(self.port, origin.server_port))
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

    def read(self, path, headers=None):
        address = f"127.0.0.{next(self.addresses)}"
        client = HTTPConnection("127.0.0.1", self.port, timeout=6, source_address=(address, 0))
        try:
            client.request("GET", path, headers=headers or {})
            response = client.getresponse()
            response.read()
            return response.status, response.getheader("Retry-After")
        finally:
            client.close()

    def hold(self, path, headers=None):
        request = self.pool.submit(self.read, path, headers)
        self.assertEqual(self.arrivals.get(timeout=4), path)
        return request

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
