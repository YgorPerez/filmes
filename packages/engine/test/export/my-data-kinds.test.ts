// "Baixar meus dados" takes every kind of document the DataStore keeps of
// her (#928): her episode history, Favoritos, push subscriptions, Stremio
// add-on and the Casas she is a member of, besides the kinds of #605. The
// audit reads the engine's source for every folder a codec writes under,
// so a new per-Pessoa folder without an export kind fails here.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  addToCollection,
  createHousehold,
  exportMyData,
  favoritesSet,
  markEpisodes,
  signIn,
  stremioConnect,
  subscribePush,
  type RunOptions,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { unzipStored } from '../imports/zip.ts'

const VILA = 'tt9050701'

const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${name.toLowerCase()}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const person = result.login.person
  const as: RunOptions = { account: result.account, owner: person }
  return { account: result.account, person, as }
}

const exported = async (fixture: Fixture, account: string) => {
  const members = unzipStored(
    (await fixture.ok(exportMyData({ account }))).content,
  )
  const manifest = JSON.parse(String(members.get('manifest.json'))) as {
    files: Array<{ path: string; kind: string }>
  }
  return { members, manifest }
}

test('her episodes, Favoritos, devices and Casas are in her ZIP, not another Conta’s', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'sub-ana', 'Ana')
  const beto = await signUp(fixture, 'sub-beto', 'Beto')
  for (const conta of [ana, beto]) {
    const { person, as } = conta
    await fixture.ok(
      markEpisodes({ person, show: VILA, upTo: 'tt9050712' }),
      {},
      as,
    )
    await fixture.ok(favoritesSet({ person, films: ['tt9000101'] }), {}, as)
    await fixture.ok(
      subscribePush(person, {
        endpoint: `https://push.example/${person}`,
        keys: { p256dh: `B${person}Key`, auth: `${person}Auth` },
        device: 'Chrome no Android',
      }),
      {},
      as,
    )
    await fixture.ok(stremioConnect({ person }), {}, as)
    const { household: slug } = await fixture.ok(
      createHousehold({ name: `Casa de ${person}` }),
      {},
      as,
    )
    await fixture.ok(
      addToCollection({ household: slug, film: 'tt9000101', format: 'disc' }),
      {},
      as,
    )
  }
  fixture.docs.write('household-offers/casa-de-ana.json', '{}\n')

  const { members, manifest } = await exported(fixture, ana.account)

  const kinds = new Map(manifest.files.map((f) => [f.path, f.kind]))
  expect(Object.fromEntries(kinds)).toMatchObject({
    'episodes/ana.md': 'episodes',
    'favorites/ana.json': 'favorites',
    'push/ana.json': 'push',
    'stremio/ana.json': 'stremio',
    'households/casa-de-ana.md': 'households',
    'household-collections/casa-de-ana.json': 'household-collections',
  })
  for (const path of kinds.keys()) expect(members.has(path)).toBe(true)
  expect(
    [...kinds.keys()].filter((path) => /beto|household-offers/.test(path)),
  ).toEqual([])
  expect(String(members.get('episodes/ana.md'))).toContain('tt9050712')
  const readme = String(members.get('LEIAME.txt'))
  for (const folder of ['episodes/', 'favorites/', 'push/', 'households/'])
    expect(readme).toContain(folder)
})

/** The first folder of every path the engine's source writes under: a
 * `*FOLDER` constant, or a path literal (`'push/${slug}...'`,
 * `'notifications/last-run.json'`). */
const sourceFolders = (): Set<string> => {
  const src = join(ROOT, 'packages/engine/src')
  const folders = new Set<string>()
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts')) continue
    for (const line of readFileSync(join(src, file), 'utf8').split('\n')) {
      const code = line.trim()
      if (/^(\/\/|\*|\/\*)/.test(code)) continue
      for (const m of code.matchAll(/FOLDER\s*=\s*['`]([a-z][a-z-]*)/g))
        folders.add(m[1]!)
      for (const m of code.matchAll(
        /['`]([a-z][a-z-]*)\/(?:\$\{|[a-z0-9-]+\.(?:md|json)['`])/g,
      ))
        folders.add(m[1]!)
    }
  }
  return folders
}

/** Folders whose documents are hers by a rule other than her slug in the
 * path, each with its own test: the Sessions she sees, the Comentários she
 * wrote (#601), the Casas she is in and the Denúncias she made. */
const BY_OTHER_RULE = new Set([
  'sessions',
  'comments',
  'households',
  'household-collections',
  'moderation',
])

/** Folders that are no Pessoa's: the daily Avisos run (`notifications/`)
 * and the TMDB offers a Casa last saw, a cache (`household-offers/`). */
const NO_ONES = new Set(['notifications', 'household-offers'])

/** Folders the engine only reads, to move them elsewhere: the Diário's
 * entries, which the start-up reload makes watches of her file (#1744). */
const MIGRATED = new Set(['diary'])

test('every folder the engine writes is in the export, or said here why not', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'sub-ana', 'Ana')
  const folders = sourceFolders()
  // The scan still sees the folders this test knows.
  for (const known of ['people', 'episodes', 'push', ...NO_ONES])
    expect(folders).toContain(known)
  const byPerson = [...folders].filter(
    (f) => !BY_OTHER_RULE.has(f) && !NO_ONES.has(f) && !MIGRATED.has(f),
  )
  for (const folder of byPerson)
    fixture.docs.write(`${folder}/ana/audit-928.json`, '{}\n')

  const { members } = await exported(fixture, ana.account)

  const missing = byPerson.filter(
    (folder) => !members.has(`${folder}/ana/audit-928.json`),
  )
  expect(missing).toEqual([])
})
