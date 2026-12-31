import { createServer } from 'node:http'
import { describe, expect, it } from 'vite-plus/test'
import { createHttpMediaProbe, parseCliArgs } from './run.ts'

describe('device-suite CLI parser and HTTP clip link-speed probe', () => {
  it('parses CLI flags for a full suite run and rejects invalid flows or missing args', () => {
    const parsed = parseCliArgs([
      '--device',
      'firestick2',
      '--request-id',
      '42',
      '--base-apk',
      'base.apk',
      '--candidate-apk',
      'cand.apk',
      '--base-id',
      'finder-1.4.0',
      '--candidate-id',
      'finder-1.4.1',
      '--base-commit',
      '62f1cd6fe7072475bebcc2a48eb5ebea27947f18',
      '--candidate-commit',
      '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b',
      '--clip-url',
      'http://127.0.0.1:5181/clip.mp4',
      '--min-link-mbps',
      '8',
      '--flows',
      'app_start,play_to_picture',
      '--controls',
      '--manage-session',
      '--relay',
      '5182:5182,5181:5181',
      '--out',
      'result.json',
    ])

    expect(parsed.device).toBe('firestick2')
    expect(parsed.requestId).toBe(42)
    expect(parsed.flows).toEqual(['app_start', 'play_to_picture'])
    expect(parsed.includeControls).toBe(true)
    expect(parsed.manageSession).toBe(true)
    expect(parsed.minLinkMBps).toBe(8)
    expect(parsed.relayPorts).toEqual([
      { devicePort: 5182, hostPort: 5182 },
      { devicePort: 5181, hostPort: 5181 },
    ])
    expect(parsed.outPath).toBe('result.json')

    expect(() =>
      parseCliArgs(['--device', 'firestick2', '--flows', 'bogus_flow']),
    ).toThrow(/unknown flow/i)
  })

  it('measures local HTTP clip link speed cleanly and reports unreachable hosts', async () => {
    const payload = Buffer.alloc(256 * 1024, 0x41)
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-length': String(payload.length) })
      res.end(payload)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      const probe = createHttpMediaProbe({ maxProbeBytes: 256 * 1024 })
      const ok = await probe(`http://127.0.0.1:${port}/clip.mp4`)
      expect(ok.reachable).toBe(true)
      expect(ok.bytesRead).toBe(payload.length)
      expect(ok.speedMBps).toBeGreaterThan(0)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }

    const probe = createHttpMediaProbe({ timeoutMs: 500 })
    const failed = await probe('http://127.0.0.1:1/clip.mp4')
    expect(failed.reachable).toBe(false)
    expect(failed.speedMBps).toBeNull()
  })
})
