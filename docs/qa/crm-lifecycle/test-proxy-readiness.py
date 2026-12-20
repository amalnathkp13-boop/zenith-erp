"""Loopback-only tests for the disposable nginx startup gate; no ERP or database."""

import importlib.util
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import socket
import threading
import time
import unittest


spec = importlib.util.spec_from_file_location("webform_check", Path(__file__).with_name("check-webforms.py"))
webforms = importlib.util.module_from_spec(spec)
spec.loader.exec_module(webforms)


@contextmanager
def proxy(status=404, delay=0, disconnects=0):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.server.hits += 1
            if self.server.hits <= disconnects:
                self.connection.shutdown(socket.SHUT_RDWR)
                self.connection.close()
                return
            self.send_response(status)
            self.end_headers()

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler, bind_and_activate=False)
    server.server_bind()
    server.hits = 0

    def run():
        time.sleep(delay)
        server.server_activate()
        server.serve_forever(poll_interval=0.01)

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}", server
    finally:
        server.shutdown()
        thread.join(timeout=2)
        server.server_close()
        assert not thread.is_alive(), "Disposable proxy test thread did not stop"


class ProxyReadinessTests(unittest.TestCase):
    def test_delayed_listener(self):
        with proxy(delay=0.2) as (base, server):
            webforms.wait_for_public_proxy(base, timeout=2)
            self.assertEqual(server.hits, 1)

    def test_early_disconnections(self):
        with proxy(disconnects=2) as (base, server):
            webforms.wait_for_public_proxy(base, timeout=2)
            self.assertEqual(server.hits, 3)

    def test_wrong_http_status_fails_without_retry(self):
        with proxy(status=500) as (base, server):
            with self.assertRaisesRegex(AssertionError, "returned 500; expected 404"):
                webforms.wait_for_public_proxy(base, timeout=2)
            self.assertEqual(server.hits, 1)

    def test_unavailable_listener_has_a_deadline(self):
        with socket.socket() as reserved:
            reserved.bind(("127.0.0.1", 0))
            base = f"http://127.0.0.1:{reserved.getsockname()[1]}"
            started = time.monotonic()
            with self.assertRaisesRegex(TimeoutError, "did not become ready"):
                webforms.wait_for_public_proxy(base, timeout=0.2)
            self.assertLess(time.monotonic() - started, 2)


if __name__ == "__main__":
    unittest.main()
