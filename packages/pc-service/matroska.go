package main

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"math/bits"
)

// Only a bounded prefix is inspected. Unknown sizes, a second SeekHead,
// a Segment CRC or any layout we cannot account for keep the original.
const matroskaPrefix = 16 << 10
const attachmentID = 0x1941a469

type ebmlElement struct{ id, start, body, end int }

func vint(b []byte, at, limit int, id bool) (int, int, bool) {
	if at >= len(b) {
		return 0, 0, false
	}
	width := bits.LeadingZeros8(b[at]) + 1
	if width > limit || at+width > len(b) {
		return 0, 0, false
	}
	value := int(b[at])
	if !id {
		value &= 0xff >> width
	}
	for _, c := range b[at+1 : at+width] {
		value = value<<8 | int(c)
	}
	return value, at + width, id || value != (1<<(7*width))-1
}

func element(b []byte, at, limit int) (ebmlElement, bool) {
	id, next, ok := vint(b, at, 4, true)
	if !ok {
		return ebmlElement{}, false
	}
	size, body, ok := vint(b, next, 8, false)
	return ebmlElement{id, at, body, body + size}, ok && size <= limit-body
}

// Void occupies exactly the old element, including its header. The relay
// synthesizes the rest of the padding without requesting the attachment.
func voidElement(b []byte, e ebmlElement) bool {
	n := e.body - e.start - 1
	if n > 8 || e.end-e.body >= (1<<(7*n))-1 {
		return false
	}
	b[e.start] = 0xec
	value := e.end - e.body | (1 << (7 * n))
	for i := e.body - 1; i > e.start; i-- {
		b[i] = byte(value)
		value >>= 8
	}
	clear(b[e.body:min(e.end, len(b))])
	return true
}

func hideAttachmentSeek(b []byte, head ebmlElement, relative int) bool {
	start := head.body
	var checksum []byte
	found := false
	for at := start; at < head.end; {
		entry, ok := element(b, at, head.end)
		if !ok {
			return false
		}
		at = entry.end
		switch entry.id {
		case 0xbf:
			if entry.start != head.body || entry.end-entry.body != 4 {
				return false
			}
			checksum = b[entry.body:entry.end]
			start = entry.end
			if binary.LittleEndian.Uint32(checksum) != crc32.ChecksumIEEE(b[start:head.end]) {
				return false
			}
		case 0xec:
		case 0x4dbb:
			id, ok := element(b, entry.body, entry.end)
			if !ok || id.id != 0x53ab || id.end-id.body != 4 {
				return false
			}
			target := binary.BigEndian.Uint32(b[id.body:id.end])
			if target == 0x114d9b74 {
				return false
			}
			pos, ok := element(b, id.end, entry.end)
			if !ok || pos.id != 0x53ac || pos.end != entry.end || pos.end-pos.body > 8 || pos.end == pos.body {
				return false
			}
			var offset uint64
			for _, v := range b[pos.body:pos.end] {
				offset = offset<<8 | uint64(v)
			}
			if target == attachmentID {
				if found || offset != uint64(relative) || !voidElement(b, entry) {
					return false
				}
				found = true
			} else if offset == uint64(relative) {
				return false
			}
		default:
			return false
		}
	}
	if checksum != nil {
		binary.LittleEndian.PutUint32(checksum, crc32.ChecksumIEEE(b[start:head.end]))
	}
	return found
}

// playbackHeader returns the modified prefix and the absolute offset where
// unchanged bytes resume. Tracks, Tags, Cues and cluster offsets stay intact.
func playbackHeader(b []byte, size int) ([]byte, int) {
	header, ok := element(b, 0, len(b))
	if !ok || header.id != 0x1a45dfa3 {
		return nil, 0
	}
	mkv := false
	for at := header.body; at < header.end; {
		field, ok := element(b, at, header.end)
		if !ok {
			return nil, 0
		}
		if field.id == 0x4282 {
			mkv = bytes.Equal(b[field.body:field.end], []byte("matroska"))
		}
		at = field.end
	}
	segment, ok := element(b, header.end, size)
	if !mkv || !ok || segment.id != 0x18538067 || segment.end != size {
		return nil, 0
	}
	var seek ebmlElement
	var info, tracks bool
	for at := segment.body; at < len(b); {
		e, ok := element(b, at, size)
		if !ok || (e.end > len(b) && e.id != attachmentID) {
			return nil, 0
		}
		switch e.id {
		case 0xec, 0x1254c367:
		case 0x1549a966:
			info = true
		case 0x1654ae6b:
			tracks = true
		case 0x114d9b74:
			if seek.id != 0 {
				return nil, 0
			}
			seek = e
		case attachmentID:
			if !info || !tracks || seek.id == 0 || e.end-e.body < 2<<20 || e.end-e.body > 64<<20 || e.end >= size {
				return nil, 0
			}
			if !hideAttachmentSeek(b, seek, e.start-segment.body) || !voidElement(b, e) {
				return nil, 0
			}
			return b[:e.body], e.end
		default:
			return nil, 0
		}
		at = e.end
	}
	return nil, 0
}
