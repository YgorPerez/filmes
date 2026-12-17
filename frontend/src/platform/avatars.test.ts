import { expect, test } from 'vite-plus/test'
import { AVATARS, AVATAR_GROUPS } from '@filmes/finder/avatars'
import { AVATAR_FILES, serveAvatar } from './avatars'

test('every Avatar of the registry has its file, every file its line, and the portraits are the anime folder (#1951)', () => {
  expect([...AVATAR_FILES.keys()].toSorted()).toEqual(
    AVATARS.map((a) => a.id).toSorted(),
  )
  for (const { id, group } of AVATARS)
    expect(group).toBe(id.startsWith('anime/') ? 'retratos' : 'bichos')
  expect(AVATAR_GROUPS.map(([group]) => group)).toEqual(['bichos', 'retratos'])
  expect(new Set(AVATARS.map((a) => a.id)).size).toBe(AVATARS.length)
})

test('the app serves an Avatar as the SVG and as a 512px PNG, and nothing else by name (#1951)', async () => {
  const svg = await serveAvatar('anime/amber.svg')
  expect(svg.headers.get('Content-Type')).toBe('image/svg+xml')
  expect(await svg.text()).toContain('<svg')
  const png = await serveAvatar('fox.png')
  expect(png.headers.get('Content-Type')).toBe('image/png')
  const bytes = new Uint8Array(await png.arrayBuffer())
  // The PNG's IHDR: width and height at bytes 16 and 20.
  const view = new DataView(bytes.buffer)
  expect([view.getUint32(16), view.getUint32(20)]).toEqual([512, 512])
  for (const path of ['segredo.svg', 'fox.gif', '../avatars.ts', 'fox'])
    expect((await serveAvatar(path)).status).toBe(404)
})
