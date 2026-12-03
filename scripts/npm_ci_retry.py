#!/usr/bin/env python3
"""Install the frozen dependency tree; retry only explicitly transient npm errors."""
from collections import deque
import re
import subprocess
import sys
import time

TRANSIENT = frozenset({"EIDLETIMEOUT", "ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN", "ENOTFOUND", "ENETUNREACH", "EHOSTUNREACH", "E502", "E503", "E504"})
COMMAND = ["npm", "ci", "--fetch-retries=2", "--fetch-retry-mintimeout=10000", "--fetch-retry-maxtimeout=30000", "--fetch-timeout=120000"]


def retryable(output):
    plain = re.sub(r"\x1b\[[0-9;]*m", "", output)
    codes = re.findall(r"npm (?:error|ERR!) code ([A-Z][A-Z0-9_]*)\b", plain)
    return bool(codes) and all(code in TRANSIENT for code in codes)


def run_npm():
    # Stream normal npm output while retaining only a bounded tail for classification.
    tail = deque(maxlen=200)
    try:
        process = subprocess.Popen(COMMAND, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    except OSError:
        print("npm could not be started; dependency installation failed.", file=sys.stderr)
        return 127, ""
    with process:
        for line in process.stdout:
            print(line, end="", flush=True)
            tail.append(line[-4096:])
        code = process.wait()
    return (code if code >= 0 else 128 - code), "".join(tail)


def install(run=run_npm, sleep=time.sleep, report=print):
    for attempt in range(1, 4):
        code, output = run()
        if code == 0:
            return 0
        if attempt == 3 or not retryable(output):
            return code
        delay = (5, 15)[attempt - 1]
        report(f"Transient npm registry failure on attempt {attempt}/3; retrying in {delay}s.")
        sleep(delay)
    raise AssertionError("Unreachable retry state")


if __name__ == "__main__":
    raise SystemExit(install())
