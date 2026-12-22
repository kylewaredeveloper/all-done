"""Generate the All Done! PWA icons with no third-party dependencies."""

from pathlib import Path
import struct
import zlib

INDIGO = (79, 70, 229)
WHITE = (255, 255, 255)
SS = 4  # supersampling factor


def dist_to_segment(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    length2 = vx * vx + vy * vy
    if length2 == 0:
        return ((px - ax) ** 2 + (py - ay) ** 2) ** 0.5
    t = max(0.0, min(1.0, (wx * vx + wy * vy) / length2))
    cx, cy = ax + t * vx, ay + t * vy
    return ((px - cx) ** 2 + (py - cy) ** 2) ** 0.5


def inside_rounded_rect(x, y, size, radius):
    if x < 0 or y < 0 or x > size or y > size:
        return False
    cx = min(max(x, radius), size - radius)
    cy = min(max(y, radius), size - radius)
    return (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius


def pixel(x, y, size, maskable):
    scale = size / 512
    if maskable:
        inside = 0 <= x <= size and 0 <= y <= size
    else:
        inside = inside_rounded_rect(x, y, size, 112 * scale)
    if not inside:
        return (0, 0, 0, 0)

    # Checkmark, inset a little further for maskable icons.
    shrink = 0.86 if maskable else 1.0
    cx, cy = size / 2, size / 2

    def pt(px, py):
        return (cx + (px - 256) * scale * shrink, cy + (py - 256) * scale * shrink)

    a = pt(150, 264)
    b = pt(220, 334)
    c = pt(370, 174)
    stroke = 46 * scale * shrink / 2

    if (
        dist_to_segment(x, y, *a, *b) <= stroke
        or dist_to_segment(x, y, *b, *c) <= stroke
    ):
        return (*WHITE, 255)
    return (*INDIGO, 255)


def render(size, maskable=False):
    rows = []
    for py in range(size):
        row = bytearray()
        for px in range(size):
            r = g = b = a = 0
            for sy in range(SS):
                for sx in range(SS):
                    x = px + (sx + 0.5) / SS
                    y = py + (sy + 0.5) / SS
                    pr, pg, pb, pa = pixel(x, y, size, maskable)
                    r += pr * pa
                    g += pg * pa
                    b += pb * pa
                    a += pa
            if a == 0:
                row.extend((0, 0, 0, 0))
            else:
                count = SS * SS
                row.extend((
                    round(r / a),
                    round(g / a),
                    round(b / a),
                    round(a / count),
                ))
        rows.append(bytes(row))
    return rows


def write_png(path, size, maskable=False):
    rows = render(size, maskable)
    raw = b"".join(b"\x00" + row for row in rows)

    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    Path(path).write_bytes(png)
    print(f"wrote {path} ({size}x{size}, {len(png)} bytes)")


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    write_png(root / "icon-192.png", 192)
    write_png(root / "icon-512.png", 512)
    write_png(root / "icon-512-maskable.png", 512, maskable=True)
