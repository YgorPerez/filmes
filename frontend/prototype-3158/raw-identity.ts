// PROTOTYPE (#3158). Question 3, a way round: the decoder is told the picture
// is RGB (identity matrix), so the browser's own conversion leaves Y, Cb and
// Cr alone and WebGL reads them from a float texture. Compared with FFmpeg.
import { chrome, serve } from './chrome.ts'
const site = await serve()
const browser = await chrome([])
try {
  const page = await browser.open(site.url, { hide: false })
  console.log(await page.run('lab.renderer()'))
  for (const [name, w, h] of [['p5', 640, 360], ['bare1080', 1920, 1080]] as const)
    for (const space of [{ matrix: 'rgb', fullRange: true, primaries: 'bt709', transfer: 'iec61966-2-1' }, { matrix: 'rgb', fullRange: true, primaries: 'bt709', transfer: 'bt709' }, { matrix: 'bt709', fullRange: true, primaries: 'bt709', transfer: 'bt709' }])
      console.log(name, JSON.stringify(space), JSON.stringify(await page.run(`(async () => {
        const w = ${w}, h = ${h}
        const data = new Uint8Array(await (await fetch('/clips/dovi/${name}.hevc')).arrayBuffer())
        const cuts = []
        for (let i = 0; i + 4 < data.length; i++) if (!data[i] && !data[i+1] && data[i+2] === 1 && (data[i+3] >> 1) === 35) cuts.push(data[i-1] === 0 ? i - 1 : i)
        const frames = []; let failed
        const decoder = new VideoDecoder({ output: (f) => frames.push(f), error: (e) => (failed = String(e)) })
        decoder.configure({ codec: 'hev1.2.4.L120.B0', codedWidth: w, codedHeight: h, hardwareAcceleration: 'prefer-hardware', colorSpace: ${JSON.stringify(space)} })
        for (let i = 0; i < 12; i++) decoder.decode(new EncodedVideoChunk({ type: i ? 'delta' : 'key', timestamp: i * 41667, data: data.subarray(cuts[i], cuts[i + 1]) }))
        await Promise.race([decoder.flush().catch((e) => (failed ??= String(e))), new Promise((r) => setTimeout(r, 5000))])
        const f = frames[5]; if (!f) return { failed }
        const truth = new Uint16Array(await (await fetch('/clips/dovi/${name}.yuv')).arrayBuffer())
        const size = w * h, base = Math.round(f.timestamp / 41667) * size * 1.5
        const gl = new OffscreenCanvas(w, h).getContext('webgl2'); gl.getExtension('EXT_color_buffer_float')
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, f)
        gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer()); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
        const px = new Float32Array(size * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, px)
        const err = { y: [], cb: [], cr: [] }; const levels = new Set()
        for (let y = 8; y < h - 8; y += 3) for (let x = 8; x < w - 8; x += 3) {
          const i = (y * w + x) * 4, c = (y >> 1) * (w / 2) + (x >> 1)
          levels.add(px[i + 1])
          err.y.push(Math.abs(px[i + 1] * 1023 - truth[base + y * w + x]))
          err.cb.push(Math.abs(px[i + 2] * 1023 - truth[base + size + c])); err.cr.push(Math.abs(px[i] * 1023 - truth[base + size * 1.25 + c])) }
        const sum = (l) => { l.sort((a, b) => a - b); return [0.5, 0.95, 1].map((q) => +l[Math.min(l.length - 1, Math.floor(q * l.length))].toFixed(1)) }
        const out = { failed, said: f.colorSpace.toJSON(), glError: gl.getError(), offOf1023_median_p95_max: { y: sum(err.y), cb: sum(err.cb), cr: sum(err.cr) }, distinctLuma: levels.size }
        frames.forEach((x) => x.close()); decoder.close(); return out
      })()`)))
} finally { await browser.close(); site.close() }
