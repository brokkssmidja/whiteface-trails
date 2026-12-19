#!/usr/bin/env python3
"""Write simple PNG icons for the Whiteface Trails PWA."""

from __future__ import annotations

import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, size: int) -> None:
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            nx = (x + 0.5) / size
            ny = (y + 0.5) / size
            # Ice background with a simple mountain chevron.
            r, g, b = 11, 61, 92
            peak = abs(nx - 0.50) * 1.55 + 0.22
            ridge = abs(nx - 0.34) * 1.8 + 0.40
            if ny > peak and ny < 0.86:
                r, g, b = 232, 241, 247
            if ny > ridge and ny < 0.86 and nx < 0.52:
                r, g, b = 196, 214, 226
            if 0.78 < ny < 0.86:
                r, g, b = 22, 163, 74
            row.extend((r, g, b, 255))
        rows.append(bytes(row))
    raw = b"".join(rows)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def main() -> None:
    write_png(ROOT / "icon-192.png", 192)
    write_png(ROOT / "icon-512.png", 512)


if __name__ == "__main__":
    main()
