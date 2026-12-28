"""Run with python3 -B tests/desk.py after fetching the workspace dependencies."""

from contextlib import closing
from http.client import HTTPConnection
import unittest

from cli import ApplicationTest
from server import HOST, running


class DeskServerTest(ApplicationTest):
    entry = "desk.local.main"

    def check_mounts(self, active, old):
        with running([self.binary], self.root) as (port, _):
            with closing(HTTPConnection(HOST, port, timeout=5)) as client:
                for path, status, text in [
                    (f"/api/{active}/7", 200, b"issue-7"),
                    (f"/api/{old}/7", 404, None),
                    ("/api/projects/7", 200, b"project-7"),
                    ("/api/projects/not-a-number", 404, None),
                ]:
                    client.request("GET", path)
                    response = client.getresponse()
                    body = response.read()
                    self.assertEqual(response.status, status, path)
                    self.assertEqual(response.getheader("Cache-Control"), "no-store")
                    if text is not None:
                        self.assertEqual(body, text, path)

    def test_moved_mount_over_http(self):
        self.check_mounts("issues", "tickets")
        source = self.root / "examples/desk/src/main.blood"
        declaration = '@http.mount(path: "/issues")'
        original = source.read_text()
        self.assertEqual(original.count(declaration), 1)
        self.addCleanup(source.write_text, original)
        source.write_text(original.replace(declaration, '@http.mount(path: "/tickets")'))
        self.binary = self.root / "moved"
        self.blood("build", self.entry, "--dev", "-o", str(self.binary))
        self.check_mounts("tickets", "issues")


if __name__ == "__main__":
    unittest.main()
