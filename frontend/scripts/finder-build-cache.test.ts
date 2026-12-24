// When the cache of the APK's builds is emptied (#3429), over a real git and real folders. Who may write it is in
// `finder-release.test.ts`, with the release and the sandbox.

import { execFileSync } from 'node:child_process'
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { cacheFor, emptyCache } from './finder-build-cache.ts'

function pc() {
  const folder = tempFolder('releases')
  const cwd = tempFolder('repo')
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=a', '-c', 'user.email=a@b', ...args],
      {
        cwd,
        encoding: 'utf8',
      },
    ).trim()
  git('init', '-q')
  const commit = (message: string) => {
    git('commit', '--allow-empty', '-qm', message)
    return git('rev-parse', 'HEAD')
  }
  const clock = { now: '2026-11-20T12:00:00Z' }
  const place = {
    folder,
    workspace: { git: async (...args: string[]) => git(...args) },
    now: () => new Date(clock.now),
  }
  /** What a build finds; one that may write leaves its name there. */
  const build = async (name: string, at: string, writes = true) => {
    const cache = await cacheFor(place, at, writes)
    const found = readdirSync(cache.files).sort()
    if (writes) writeFileSync(join(cache.files, name), 'an output')
    return found
  }
  return { build, clock, commit, folder }
}

test('it is kept for a week from its beginning, however much it is used', async () => {
  const p = pc()
  const at = p.commit('A change')
  expect(await p.build('a', at)).toEqual([])
  p.clock.now = '2026-11-27T11:59:00Z'
  expect(await p.build('b', at)).toEqual(['a'])
  p.clock.now = '2026-11-27T12:00:00Z'
  expect(await p.build('c', at)).toEqual([])
  expect(await p.build('d', at)).toEqual(['c'])
  // Nor does a build that only reads get an old one.
  p.clock.now = '2026-12-04T12:00:00Z'
  expect(await p.build('e', at, false)).toEqual([])
  // A clock that went back says nothing of its age.
  await p.build('f', at)
  p.clock.now = '2026-11-20T12:00:00Z'
  expect(await p.build('g', at)).toEqual([])
})

test('it is emptied by a revert since the last build that could write', async () => {
  const p = pc()
  await p.build('a', p.commit('Ticket #9: A change'))
  expect(await p.build('b', p.commit('Another'))).toEqual(['a'])
  p.commit('Revert "Ticket #9: A change"')
  expect(await p.build('c', p.commit('A third'))).toEqual([])
  // One that only reads finds it empty too, and git's words are enough.
  const undone = p.commit('Take it back\n\nThis reverts commit abc.')
  expect(await p.build('d', undone, false)).toEqual([])
  expect(await p.build('e', undone)).toEqual([])
  expect(await p.build('f', undone)).toEqual(['e'])
})

test('it is not used for a commit that is not after the last one, nor when git does not know that one', async () => {
  const p = pc()
  const first = p.commit('A change')
  await p.build('a', p.commit('Another'))
  expect(await p.build('b', first)).toEqual([])
  writeFileSync(
    join(p.folder, 'build-cache/note.json'),
    JSON.stringify({ since: p.clock.now, commit: 'c'.repeat(40) }),
  )
  expect(await p.build('c', first)).toEqual([])
})

test('it can be emptied by hand', async () => {
  const p = pc()
  const at = p.commit('A change')
  await p.build('a', at)
  emptyCache(p.folder)
  expect(readdirSync(p.folder)).toEqual([])
  expect(await p.build('b', at)).toEqual([])
})
