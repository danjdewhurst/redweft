"""Start a local example in a temporary project and check its process contract."""

from contextlib import contextmanager
import os
import re
import select
import signal
import subprocess
import time

HOST = "127.0.0.1"


def bound_port(stdout):
    # An incomplete URL must never block the test on readline().
    deadline = time.monotonic() + 10
    line = b""
    while b"\n" not in line:
        ready, _, _ = select.select([stdout], [], [], max(0, deadline - time.monotonic()))
        if not ready:
            raise AssertionError(f"startup timed out: {line!r}")
        chunk = os.read(stdout.fileno(), 128)
        if not chunk or len(line) + len(chunk) > 128:
            raise AssertionError(line + chunk)
        line += chunk
    match = re.fullmatch(rb"http://127\.0\.0\.1:([1-9][0-9]{0,4})/\n", line)
    if not match or int(match[1]) > 65535:
        raise AssertionError(line)
    return int(match[1])


@contextmanager
def running(args, cwd, *, stop=signal.SIGTERM):
    """Set stop=None when a test sends its own signal during a request."""
    with subprocess.Popen(args, cwd=cwd, env={"HOME": str(cwd)}, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE) as proc:
        try:
            yield bound_port(proc.stdout), proc
            if stop is not None:
                if proc.poll() is not None:
                    raise AssertionError("server exited before shutdown")
                proc.send_signal(stop)
            stdout, stderr = proc.communicate(timeout=8)
            expected = -signal.SIGKILL if stop == signal.SIGKILL else 0
            if proc.returncode != expected or stdout or stderr:
                raise AssertionError((proc.returncode, stdout, stderr))
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.communicate(timeout=5)
