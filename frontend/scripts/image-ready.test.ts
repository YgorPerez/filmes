import { createHash } from 'node:crypto'
import { expect, it } from 'vite-plus/test'
import { imageReady } from './image-ready.ts'

const SHA = 'a'.repeat(40)
const RUN = '7'
const MANIFEST = JSON.stringify({ config: { digest: 'sha256:c0' } })
const DIGEST = `sha256:${createHash('sha256').update(MANIFEST).digest('hex')}`
const OURS = { 'org.opencontainers.image.revision': SHA, 'filmes.run': RUN }

type Moment = { image?: string; labels?: Record<string, string>; down?: true }

/** GitHub and its registry as they are at each turn; the last one stays. */
function publishing(...moments: Moment[]) {
  let turn = 0
  const say: string[] = []
  const answer = (url: string): Response => {
    const { image, labels, down } = moments[Math.min(turn, moments.length - 1)]!
    if (url.startsWith('https://api.github.com/'))
      return Response.json({
        jobs: [
          { name: 'build', conclusion: 'success' },
          { name: 'image', conclusion: image ?? null },
        ],
      })
    if (url.includes('/token?')) return Response.json({ token: 't' })
    if (down) return new Response('', { status: 500 })
    if (!labels) return new Response('{}', { status: 404 })
    if (url.endsWith(`/manifests/sha-${SHA}`)) return new Response(MANIFEST)
    return Response.json({ config: { Labels: labels } })
  }
  const ready = imageReady({
    sha: SHA,
    run: RUN,
    repository: 'o/r',
    fetch: async (url) => answer(url),
    say: (line) => say.push(line),
    wait: async () => void turn++,
    now: () => turn * 2_000,
  })
  return { ready, say, turns: () => turn }
}

it('waits for the image, and gives the digest of what it read', async () => {
  const { ready, turns } = publishing({}, {}, { labels: OURS })
  expect(await ready).toBe(DIGEST)
  expect(turns()).toBe(2)
})

it('takes neither the image of another commit nor of an earlier publication of this one', async () => {
  const other = { ...OURS, 'org.opencontainers.image.revision': 'b'.repeat(40) }
  const earlier = { ...OURS, 'filmes.run': '6' }
  const { ready, turns } = publishing(
    { labels: other },
    { labels: earlier },
    { labels: OURS },
  )
  expect(await ready).toBe(DIGEST)
  expect(turns()).toBe(2)
})

it('stops when the image job fails or is cancelled', async () => {
  for (const image of ['failure', 'cancelled'])
    await expect(publishing({ image, labels: OURS }).ready).rejects.toThrow(
      `The image job ended as ${image}`,
    )
})

it('stops when the image never comes', async () => {
  await expect(publishing({}).ready).rejects.toThrow('has no image')
  const pushed = publishing({ image: 'success' })
  await expect(pushed.ready).rejects.toThrow('has no image')
  expect(pushed.turns()).toBeLessThan(40)
})

it('asks again when the registry fails, and says why once', async () => {
  const { ready, say } = publishing(
    { down: true },
    { down: true },
    { labels: OURS },
  )
  expect(await ready).toBe(DIGEST)
  expect(say).toEqual(['ghcr.io answered 500; asking again.'])
})
