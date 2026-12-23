// PROTOTYPE (#3158). Question 3: the raw samples of a frame out of the
// hardware HEVC decoder, compared with FFmpeg's of the same frame.
import { chrome, serve } from './chrome.ts'
const site = await serve()
const browser = await chrome([])
try {
  const page = await browser.open(site.url, { hide: false })
  console.log(await page.run('lab.renderer()'))
  const { gpu } = await browser.send('SystemInfo.getInfo')
  console.log('decode', gpu.featureStatus?.video_decode, JSON.stringify(gpu.videoDecoding?.filter((d: any) => /hevc/i.test(d.profile))))
  for (const [name, w, h] of [['p5', 640, 360], ['bare1080', 1920, 1080], ['hdr10', 640, 360]] as const)
    for (const [codec, how] of [['hev1.2.4.L120.B0', 'prefer-hardware'], ['dvh1.05.04', 'prefer-hardware'], ['hev1.2.4.L120.B0', 'prefer-software']])
      console.log(name, codec, how, JSON.stringify(await page.run(`(async () => {
        const config = { codec: '${codec}', codedWidth: ${w}, codedHeight: ${h}, hardwareAcceleration: '${how}' }
        const { supported } = await VideoDecoder.isConfigSupported(config).catch((e) => ({ supported: String(e) }))
        if (supported !== true) return { supported }
        const data = new Uint8Array(await (await fetch('/clips/dovi/${name}.hevc')).arrayBuffer())
        const cuts = []
        for (let i = 0; i + 4 < data.length; i++) if (!data[i] && !data[i+1] && data[i+2] === 1 && (data[i+3] >> 1) === 35) cuts.push(data[i-1] === 0 ? i - 1 : i)
        cuts.push(data.length)
        const frames = []; let failed
        const decoder = new VideoDecoder({ output: (f) => frames.push(f), error: (e) => (failed = String(e)) })
        decoder.configure(config)
        for (let i = 0; i < Math.min(12, cuts.length - 1); i++)
          decoder.decode(new EncodedVideoChunk({ type: i ? 'delta' : 'key', timestamp: i * 41667, data: data.subarray(cuts[i], cuts[i + 1]) }))
        await Promise.race([decoder.flush().catch((e) => (failed ??= String(e))), new Promise((r) => setTimeout(r, 5000))])
        const f = frames[5]
        if (!f) return { supported, failed, frames: frames.length }
        const out = { supported, failed, frames: frames.length, format: f.format, coded: [f.codedWidth, f.codedHeight], colour: f.colorSpace.toJSON() }
        const truth = new Uint16Array(await (await fetch('/clips/dovi/${name}.yuv')).arrayBuffer())
        const size = ${w} * ${h}, at = Math.round(f.timestamp / 41667) * size * 1.5
        for (const format of [undefined, 'I420P10', 'P010', 'NV12P10', 'RGBA', 'BGRA']) {
          const options = format && { format }
          try {
            const bytes = f.allocationSize(options)
            const got = new Uint8Array(bytes); const began = performance.now()
            const layout = await f.copyTo(got, options)
            const ms = +(performance.now() - began).toFixed(1)
            let same
            if (layout.length > 1 && (format ?? f.format ?? '').includes('10') || (!format && layout.length > 1)) {
              const wide = new Uint16Array(got.buffer)
              for (const shift of [0, 6]) { let off = 0
                for (let y = 0; y < ${h}; y++) for (let x = 0; x < ${w}; x++) off = Math.max(off, Math.abs((wide[layout[0].offset / 2 + y * layout[0].stride / 2 + x] >> shift) - truth[at + y * ${w} + x]))
                same = { ...same, ['lumaWorstOffShift' + shift]: off } }
              if (layout.length === 3) { let off = 0; const cw = ${w} / 2
                for (const p of [1, 2]) for (let y = 0; y < ${h} / 2; y++) for (let x = 0; x < cw; x++) off = Math.max(off, Math.abs(wide[layout[p].offset / 2 + y * layout[p].stride / 2 + x] - truth[at + size + (p - 1) * size / 4 + y * cw + x]))
                same.chromaWorstOff = off }
            }
            out[format ?? 'native'] = { bytes, planes: layout.length, ms, ...same }
          } catch (e) { out[format ?? 'native'] = String(e).slice(0, 140) }
        }
        frames.forEach((x) => x.close()); decoder.close()
        return out
      })()`)))
} finally { await browser.close(); site.close() }
