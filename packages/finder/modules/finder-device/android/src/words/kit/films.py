"""Makes a long film out of a 48 s one: python films.py <in.mkv> <out.mkv> <times>.

Repeats the Matroska clusters with their times moved on. The pictures and sounds go in as they are, so nothing is
encoded and the player sees one film without joins."""
import sys

LOOP_MS = 48000


def number(data, at, marker):
    first = data[at]
    length = 1
    while length <= 8 and not first & (0x80 >> (length - 1)):
        length += 1
    value = first if marker else first & ((0x80 >> (length - 1)) - 1)
    for i in range(1, length):
        value = value << 8 | data[at + i]
    unknown = not marker and value == (1 << 7 * length) - 1
    return (None if unknown else value), at + length


def elements(data, at, end):
    while at < end:
        ident, body = number(data, at, True)
        size, body = number(data, body, False)
        assert size is not None, "an element of unknown size"
        yield ident, at, body, body + size
        at = body + size


def element(ident, body):
    return ident + (len(body) | 1 << 56).to_bytes(8, "big") + body


def main(source, out, times):
    data = open(source, "rb").read()
    top = list(elements(data, 0, len(data)))
    ebml, segment = top[0], top[1]
    assert ebml[0] == 0x1A45DFA3 and segment[0] == 0x18538067
    parts = list(elements(data, segment[2], segment[3]))
    info = next(p for p in parts if p[0] == 0x1549A966)
    tracks = next(p for p in parts if p[0] == 0x1654AE6B)
    clusters = []
    for part in parts:
        if part[0] != 0x1F43B675:
            continue
        inside = list(elements(data, part[2], part[3]))
        time = next(p for p in inside if p[0] == 0xE7)
        # Neither the checksum nor the places in the old file, which would be wrong in the new one.
        blocks = b"".join(data[p[1]:p[3]] for p in inside if p[0] not in (0xE7, 0xBF, 0xAB, 0xA7))
        clusters.append((int.from_bytes(data[time[2]:time[3]], "big"), blocks))
    # The duration is said anew; the rest of Info stays.
    import struct
    said = b"".join(data[p[1]:p[3]] for p in elements(data, info[2], info[3]) if p[0] not in (0x4489, 0xBF))
    said += element(b"\x44\x89", struct.pack(">d", float(LOOP_MS * times)))
    with open(out, "wb") as film:
        film.write(data[:ebml[3]])
        film.write(b"\x18\x53\x80\x67" + b"\x01" + b"\xff" * 7)
        film.write(element(b"\x15\x49\xa9\x66", said))
        film.write(data[tracks[1]:tracks[3]])
        for turn in range(times):
            for at, blocks in clusters:
                time = b"\xe7\x88" + (at + turn * LOOP_MS).to_bytes(8, "big")
                film.write(element(b"\x1f\x43\xb6\x75", time + blocks))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]))
