/** A small JPEG with where and with what it was made (EXIF), a comment and
 * something after its end; the parts that draw it are made up. */
export const jpeg = (
  fill = 'pixels',
  { width = 8, height = 8 }: { width?: number; height?: number } = {},
) => {
  const part = (marker: number, body: Buffer | string) => {
    const content = Buffer.from(body)
    const head = Buffer.alloc(4)
    head.writeUInt16BE(marker)
    head.writeUInt16BE(content.length + 2, 2)
    return Buffer.concat([head, content])
  }
  const frame = Buffer.from([8, 0, 0, 0, 0, 1, 1, 0x11, 0])
  frame.writeUInt16BE(height, 1)
  frame.writeUInt16BE(width, 3)
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    part(0xffe1, 'Exif GPS -23.55 -46.63'),
    part(0xffdb, 'table'),
    part(0xffc0, frame),
    part(0xfffe, 'comment by Lia'),
    part(0xffda, 'scan'),
    Buffer.from(fill),
    // A stuffed byte and a restart are still the picture.
    Buffer.from([0xff, 0, 0xff, 0xd0]),
    Buffer.from('end of the picture'),
    Buffer.from([0xff, 0xd9]),
    Buffer.from('PK a file after it'),
  ])
}
