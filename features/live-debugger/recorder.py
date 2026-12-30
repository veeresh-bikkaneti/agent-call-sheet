#!/usr/bin/env python3
"""Shared half of the hook recorders: clean text, append to the private run file.

A recorder for one assistant supplies only a pure mapping
(hook payload, timestamp) -> run line or None, and calls run(mapping).
Python standard library only.
"""

import contextlib
import json
import os
import stat
import sys
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

if os.name == "nt":
    import msvcrt
else:
    import fcntl

MAX_INPUT = 16 * 1024 * 1024
LOG_CAP = 1024 * 1024
LOCK_SECONDS = 2
LOCK_OFFSET = 1 << 30  # Windows byte locks block readers, so lock far past the data
TRUNCATED = " [truncated]"
BIDI = "\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069"


def run_dir():
    return Path.home() / ".agent-call-sheet"


def clean(value, limit):
    """value as display text: no control or bidi characters, at most limit chars."""
    if not isinstance(value, str):
        return ""
    head = value[:limit * 4]  # bounds the work on huge input
    text = "".join(
        c for c in head.replace("\r\n", "\n")
        if c in "\n\t" or (unicodedata.category(c) not in ("Cc", "Cs") and c not in BIDI)
    ).strip()
    if len(text) > limit or len(head) < len(value):
        text = text[:limit - len(TRUNCATED)] + TRUNCATED
    return text


@contextlib.contextmanager
def file_lock(fd):
    """Exclusive lock between writers of one run file; TimeoutError if it stays busy."""
    deadline = time.monotonic() + LOCK_SECONDS
    while True:
        try:
            if os.name == "nt":
                os.lseek(fd, LOCK_OFFSET, os.SEEK_SET)
                msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
            else:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            break
        except OSError:
            if time.monotonic() > deadline:
                raise TimeoutError("run file is locked") from None
            time.sleep(0.01)
    try:
        yield
    finally:
        if os.name == "nt":
            os.lseek(fd, LOCK_OFFSET, os.SEEK_SET)
            msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
        else:
            fcntl.flock(fd, fcntl.LOCK_UN)


def _is_link(info):
    # 0x400: Windows reparse point (symlink or junction)
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & 0x400)


def _open_private(name):
    """fd for appending to run_dir()/name (dir 0700, file 0600); links are refused."""
    folder = run_dir()
    with contextlib.suppress(FileExistsError):
        os.mkdir(folder, 0o700)
    info = os.lstat(folder)
    if _is_link(info) or not stat.S_ISDIR(info.st_mode):
        raise OSError(f"refusing {folder}: not a real directory")
    os.chmod(folder, 0o700)
    path = folder / name
    with contextlib.suppress(FileNotFoundError):
        info = os.lstat(path)
        if _is_link(info) or not stat.S_ISREG(info.st_mode):
            raise OSError(f"refusing {path}: not a regular file")
    flags = os.O_RDWR | os.O_APPEND | os.O_CREAT
    flags |= getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0)
    fd = os.open(path, flags, 0o600)
    if hasattr(os, "fchmod"):
        os.fchmod(fd, 0o600)
    return fd


def write_line(fd, text):
    """Locked append of one line to an fd opened O_RDWR | O_APPEND."""
    data = (text + "\n").encode("utf-8")
    with file_lock(fd):
        size = os.fstat(fd).st_size
        if size:
            os.lseek(fd, size - 1, os.SEEK_SET)
            if os.read(fd, 1) != b"\n":  # an unfinished line must not swallow this one
                data = b"\n" + data
        while data:
            data = data[os.write(fd, data):]


def append(line, name="run.jsonl"):
    """Append one JSON line to the private run file."""
    fd = _open_private(name)
    try:
        write_line(fd, json.dumps(line, ensure_ascii=False))
    finally:
        os.close(fd)


def mark(name):
    """Leave a private one-time marker for a later hook call."""
    os.close(_open_private(name))


def claim(name):
    """Take a marker. True for exactly one caller, even when calls race."""
    try:
        os.unlink(run_dir() / name)
    except FileNotFoundError:
        return False
    return True


def _log(error):
    """Private failure log. Holds the error only, never the payload."""
    with contextlib.suppress(Exception):
        fd = _open_private("recorder.log")
        try:
            if os.fstat(fd).st_size < LOG_CAP:
                stamp = datetime.now(timezone.utc).isoformat()
                os.write(fd, f"{stamp} {type(error).__name__}: {error}\n".encode("utf-8", "replace"))
        finally:
            os.close(fd)


def run(mapping):
    """One hook call: stdin payload -> mapping -> run file. Always 0, never prints."""
    try:
        raw = sys.stdin.buffer.read(MAX_INPUT + 1)
        if len(raw) > MAX_INPUT:
            raise ValueError("payload too large")
        stamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        line = mapping(json.loads(raw), stamp)
        if line:
            append(line)
    except BaseException as error:  # a hook must never block the assistant
        _log(error)
    return 0
