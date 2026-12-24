// The clip of Dolby Vision profile 7 (#3160), as a disc copy has it: the
// first seconds of hdr-tracks.mkv, whose packets also carry an enhancement
// layer and the metadata of the frame. The layer here is the picture of
// hevc-tracks.mkv, so a player that decodes it shows another film.
//
//   node e2e/dolby-clip.ts <out.mkv> <rpu.bin> [seconds]
//
// `dv7-tracks.mkv` is 6 s of it with assets/tests/fel_rpu.bin of dovi_tool
// (MIT), the metadata of one frame of a real profile 7 film. The e2e only
// reads the result.

import { readFileSync, writeFileSync } from 'node:fs'
import {
  BufferSource,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  MATROSKA,
  MkvOutputFormat,
  Output,
} from 'mediabunny'

const open = (name: string) =>
  new Input({
    source: new BufferSource(readFileSync(new URL(name, import.meta.url))),
    formats: [MATROSKA],
  })

/** The NAL units of a packet, each after its length in 4 bytes. */
function units(data: Uint8Array) {
  const found: Uint8Array[] = []
  const lengths = new DataView(data.buffer, data.byteOffset, data.length)
  for (let at = 0; at < data.length;) {
    const size = lengths.getUint32(at)
    found.push(data.subarray(at + 4, at + 4 + size))
    at += 4 + size
  }
  return found
}

function joined(parts: Uint8Array[]) {
  return Buffer.concat(
    parts.flatMap((unit) => {
      const length = Buffer.alloc(4)
      length.writeUInt32BE(unit.length)
      return [length, unit]
    }),
  )
}

/** A unit of the enhancement layer inside one of the film's (type 63). */
const wrapped = (unit: Uint8Array) => Buffer.from([0x7e, 0x01, ...unit])

async function make(out: string, rpu: Uint8Array, seconds: number) {
  const film = open('hdr-tracks.mkv')
  const layer = open('hevc-tracks.mkv')
  const video = (await film.getPrimaryVideoTrack())!
  const extra = new EncodedPacketSink((await layer.getPrimaryVideoTrack())!)
  const target = new BufferTarget()
  const output = new Output({ format: new MkvOutputFormat(), target })
  const picture = new EncodedVideoPacketSource('hevc')
  output.addVideoTrack(picture)
  const sounds = (await film.getAudioTracks()).map((track) => {
    const source = new EncodedAudioPacketSource('aac')
    output.addAudioTrack(source, { languageCode: track.languageCode })
    return { track, source }
  })
  await output.start()
  const decoderConfig = (await video.getDecoderConfig())!
  let more = await extra.getFirstPacket()
  for await (const packet of new EncodedPacketSink(video).packets()) {
    if (packet.timestamp >= seconds) continue
    const data = joined([
      ...units(packet.data),
      ...units(more!.data).map(wrapped),
      rpu,
    ])
    await picture.add(packet.clone({ data }), { decoderConfig })
    more = await extra.getNextPacket(more!)
  }
  for (const { track, source } of sounds) {
    const config = (await track.getDecoderConfig())!
    for await (const packet of new EncodedPacketSink(track).packets())
      if (packet.timestamp < seconds)
        await source.add(packet, { decoderConfig: config })
  }
  await output.finalize()
  writeFileSync(out, Buffer.from(target.buffer!))
}

const [out, rpu, seconds = '6'] = process.argv.slice(2)
if (!out || !rpu)
  throw new Error('usage: dolby-clip.ts <out.mkv> <rpu.bin> [seconds]')
// After the file's start code goes the header of a unit of type 62.
const metadata = readFileSync(rpu)
const unit = [0x7c, 0x01, ...metadata.subarray(metadata.indexOf(1) + 1)]
await make(out, Buffer.from(unit), Number(seconds))
