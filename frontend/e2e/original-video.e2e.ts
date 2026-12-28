import { readFileSync } from 'node:fs'
import { BufferSource, EncodedPacketSink, Input, MATROSKA } from 'mediabunny'
import {
  expectMoving,
  expectTone,
  GERMAN,
  listen,
  playFile,
  position,
} from './embedded-audio-support'
import { expect, loginAsBruno, test } from './support'

/** Compare the original encoded keyframe with what reaches MSE, before decode. */
async function keyframe(file: string, at: number) {
  const input = new Input({
    source: new BufferSource(readFileSync(new URL(file, import.meta.url))),
    formats: [MATROSKA],
  })
  try {
    const video = await input.getPrimaryVideoTrack()
    const packet = await new EncodedPacketSink(video!).getKeyPacket(at)
    return Array.from(packet!.data)
  } finally {
    input.dispose()
  }
}

for (const file of ['audio-tracks.mkv', 'dolby-tracks.mkv'])
  test(`a readable ${file} keeps the picture and plays German through a seek before any converted piece`, async ({
    page,
  }) => {
    await loginAsBruno(page)
    let pieces = 0
    page.on('request', (request) => {
      if (/\/converted\/|\/api\/video\//.test(request.url())) pieces++
    })
    await page.addInitScript(
      (packet) => {
        AudioEncoder.prototype.encode = new Proxy(
          Reflect.get(AudioEncoder.prototype, 'encode'),
          {
            apply(target, receiver, args) {
              document.documentElement.dataset.encodedAudio = 'yes'
              return Reflect.apply(target, receiver, args)
            },
          },
        )
        SourceBuffer.prototype.appendBuffer = new Proxy(
          Reflect.get(SourceBuffer.prototype, 'appendBuffer'),
          {
            apply(
              target,
              receiver,
              args: Parameters<SourceBuffer['appendBuffer']>,
            ) {
              const [data] = args
              const bytes = ArrayBuffer.isView(data)
                ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
                : new Uint8Array(data)
              if (
                bytes.some(
                  (byte, offset) =>
                    byte === packet[0] &&
                    packet.every((value, i) => value === bytes[offset + i]),
                )
              )
                document.documentElement.dataset.originalFrame = 'yes'
              return Reflect.apply(target, receiver, args)
            },
          },
        )
      },
      await keyframe(file, 12),
    )
    const video = await playFile(page, file, {
      language: 'de',
      position: 12_000,
      remux: true,
      converted: ['en', 'de'],
      proxied: true,
    })
    await expect(video).toHaveAttribute('src', /^blob:/)
    await expect(page.locator('html')).toHaveAttribute(
      'data-original-frame',
      'yes',
    )
    expect((await position(video)).time).toBeGreaterThanOrEqual(12)
    await listen(video)
    await expectTone(page, GERMAN)
    await expectMoving(video)
    await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 2))
    await expectTone(page, GERMAN)
    await expectMoving(video)
    expect((await position(video)).time).toBeLessThan(12)
    expect(await page.locator('html').getAttribute('data-encoded-audio')).toBe(
      file === 'dolby-tracks.mkv' ? 'yes' : null,
    )
    expect(pieces).toBe(0)
  })
