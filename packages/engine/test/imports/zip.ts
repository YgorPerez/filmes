// A ZIP writer for the import tests, as Python's `zipfile` writes one:
// stored or deflated members, a non-ASCII name flagged as UTF-8.
import { crc32, deflateRawSync } from 'node:zlib'

export interface Member {
  readonly name: string
  readonly content: string | Uint8Array
  readonly deflate?: boolean
  /** Sets the "encrypted" flag (the content stays plain). */
  readonly encrypted?: boolean
}

export const zipOf = (
  members: readonly (Member | readonly [string, string | Uint8Array])[],
): Buffer => {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of members) {
    const member: Member = Array.isArray(entry)
      ? { name: entry[0] as string, content: entry[1] as string | Uint8Array }
      : (entry as Member)
    const content = Buffer.from(member.content)
    const data = member.deflate ? deflateRawSync(content) : content
    const name = Buffer.from(member.name, 'utf8')
    const flags =
      (/^\p{ASCII}*$/u.test(member.name) ? 0 : 0x800) |
      (member.encrypted ? 1 : 0)
    const method = member.deflate ? 8 : 0
    const crc = crc32(content)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(0x21, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(content.length, 22)
    local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt16LE(0x21, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(content.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, name, data)
    centrals.push(central, name)
    offset += local.length + name.length + data.length
  }
  const directory = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(members.length, 8)
  end.writeUInt16LE(members.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

/** The members of a ZIP of stored (uncompressed) members, by name, read
 * from the central directory. */
export const unzipStored = (zip: Uint8Array): Map<string, Buffer> => {
  const data = Buffer.from(zip)
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const count = data.readUInt16LE(end + 10)
  let at = data.readUInt32LE(end + 16)
  const members = new Map<string, Buffer>()
  for (let i = 0; i < count; i++) {
    const size = data.readUInt32LE(at + 20)
    const nameLength = data.readUInt16LE(at + 28)
    const extra = data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
    const local = data.readUInt32LE(at + 42)
    const name = data.toString('utf8', at + 46, at + 46 + nameLength)
    const start =
      local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28)
    members.set(name, data.subarray(start, start + size))
    at += 46 + nameLength + extra
  }
  return members
}
