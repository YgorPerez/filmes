// Served only by the local experiment. Never accept a URL from a caller.
importScripts('/ffmpeg-core.js')

self.onmessage = async ({ data: start }) => {
  const before = performance.now()
  const core = await self.createFFmpegCore()
  const loadMs = performance.now() - before
  const response = await fetch('/fixture', {
    headers: { Range: 'bytes=0-2097151' },
  })
  if (response.status !== 206) throw new Error('range unavailable')
  core.FS.writeFile('in.mkv', new Uint8Array(await response.arrayBuffer()))
  self.postMessage({ converting: true })
  core.setTimeout(15000)
  const status = core.exec(
    '-ss',
    String(start),
    '-i',
    'in.mkv',
    '-map',
    '0:v:0',
    '-map',
    '0:a:0',
    '-t',
    '1',
    '-c:v',
    'libvpx',
    '-deadline',
    'realtime',
    '-cpu-used',
    '8',
    '-c:a',
    'libopus',
    'out.webm',
  )
  const bytes = status === 0 ? core.FS.readFile('out.webm') : new Uint8Array()
  self.postMessage({ bytes, status, loadMs, heap: core.HEAPU8.byteLength }, [
    bytes.buffer,
  ])
}
