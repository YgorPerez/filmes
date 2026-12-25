import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  countPlatformCheck,
  countPlatformOpen,
  createHousehold,
  deleteHousehold,
  exportData,
  exportMyData,
  householdPlatformKey,
  movePlatformKey,
  nightlyBackup,
  playbackCredential,
  playbackHouseholds,
  playsThroughDebrid,
  platformKeyCredentials,
  platformKeys,
  removePlatformKey,
  orderHouseholdDebrid,
  setHouseholdDebrid,
  setHouseholdPlatformKey,
  setHouseholdPlayback,
  setPlatformKey,
  type RunOptions,
} from '../../src/index.ts'
import { asAdmin, signUp } from '../data/accounts.ts'
import { onSqlite, useFixture, type Fixture } from '../fixture.ts'

// Chaves do Finder (#3448, ADR 0020): an admin keeps one per debrid service
// and authorizes the Casas that may use them.

const ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }

const save = (
  f: Fixture,
  as: RunOptions,
  service: 'real-debrid' | 'torbox' | 'alldebrid',
  key = `fake-${service}-key`,
) => f.ok(setPlatformKey({ service, key }), ENV, as)

const services = async (f: Fixture, as: RunOptions) =>
  (await f.ok(platformKeys, ENV, as)).map((key) => key.service)

test('an admin keeps one Chave do Finder per service: a new one goes last, another of the same service takes its place', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  expect(await f.ok(platformKeys, ENV, as)).toEqual([])

  await save(f, as, 'real-debrid')
  await save(f, as, 'torbox')
  await save(f, as, 'real-debrid', 'fake-second-key')

  // The day and the service, never the key.
  expect(await f.ok(platformKeys, ENV, as)).toEqual([
    { service: 'real-debrid', configuredOn: '2026-11-20' },
    { service: 'torbox', configuredOn: '2026-11-20' },
  ])
  expect(await f.ok(platformKeyCredentials, ENV, as)).toEqual([
    { service: 'real-debrid', key: 'fake-second-key' },
    { service: 'torbox', key: 'fake-torbox-key' },
  ])
})

test('an admin orders the Chaves do Finder and removes one, keeping the others', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  for (const service of ['real-debrid', 'torbox', 'alldebrid'] as const)
    await save(f, as, service)

  await f.ok(movePlatformKey({ service: 'alldebrid', by: -1 }), ENV, as)
  expect(await services(f, as)).toEqual(['real-debrid', 'alldebrid', 'torbox'])
  await f.ok(movePlatformKey({ service: 'real-debrid', by: 1 }), ENV, as)
  expect(await services(f, as)).toEqual(['alldebrid', 'real-debrid', 'torbox'])
  // Already at the end, and one that is not there: nothing moves.
  await f.ok(movePlatformKey({ service: 'torbox', by: 1 }), ENV, as)
  await f.ok(movePlatformKey({ service: 'premiumize', by: -1 }), ENV, as)
  expect(await services(f, as)).toEqual(['alldebrid', 'real-debrid', 'torbox'])

  await f.ok(removePlatformKey({ service: 'real-debrid' }), ENV, as)
  expect(await services(f, as)).toEqual(['alldebrid', 'torbox'])
  await save(f, as, 'real-debrid')
  expect(await services(f, as)).toEqual(['alldebrid', 'torbox', 'real-debrid'])
})

test('a Chave do Finder is sealed: nothing is kept without the secret, and another secret does not open it', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const input = { service: 'torbox', key: 'fake-key' } as const
  expect(
    await f.run(setPlatformKey(input), { FILMES_DEBRID_CHAVE: undefined }, as),
  ).toMatchObject({ output: { error: { code: 'invalid_usage' } } })
  expect(await f.ok(platformKeys, ENV, as)).toEqual([])

  await f.ok(setPlatformKey(input), ENV, as)
  // Still listed, so the admin saves it again.
  expect(
    await f.ok(
      platformKeyCredentials,
      { FILMES_DEBRID_CHAVE: 'another-secret' },
      as,
    ),
  ).toEqual([{ service: 'torbox', key: null }])
})

test('an empty key, one too long or an unknown service is refused', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  for (const input of [
    { service: 'torbox', key: '' },
    { service: 'torbox', key: 'k'.repeat(8193) },
    { service: 'other', key: 'k' },
  ])
    expect(await f.run(setPlatformKey(input as never), ENV, as)).toMatchObject({
      output: { error: { code: 'invalid_usage' } },
    })
  expect(await f.ok(platformKeys, ENV, as)).toEqual([])
})

test('nobody but an admin reads or changes the Chaves do Finder', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  await save(f, as, 'torbox')
  const other = await signUp(f, 'other-sub', 'Outra Pessoa')
  // A Conta that is no admin, and a Dono with no Conta behind the call.
  for (const who of [other.as, { owner: 'bruno' }])
    for (const refused of [
      f.run(platformKeys, ENV, who),
      f.run(platformKeyCredentials, ENV, who),
      f.run(setPlatformKey({ service: 'torbox', key: 'theirs' }), ENV, who),
      f.run(movePlatformKey({ service: 'torbox', by: -1 }), ENV, who),
      f.run(removePlatformKey({ service: 'torbox' }), ENV, who),
    ])
      expect(await refused).toMatchObject({
        output: { error: { reason: 'not_admin' } },
      })
  expect(await f.ok(platformKeyCredentials, ENV, as)).toEqual([
    { service: 'torbox', key: 'fake-torbox-key' },
  ])
})

const CASA = 'casa-do-bruno'
const authorize = (household: string, enabled = true) =>
  setHouseholdPlatformKey({ household, enabled })

/** The day each Casa was authorized, by its slug. */
const authorized = async (f: Fixture, as: RunOptions) =>
  Object.fromEntries(
    (await f.ok(playbackHouseholds, {}, as)).map((casa) => [
      casa.household,
      casa.platformKeyOn,
    ]),
  )

test('a Casa starts without the Chave do Finder; an admin authorizes it and takes it back', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  expect(await authorized(f, as)).toEqual({ [CASA]: null })
  expect(await f.ok(authorize(CASA), {}, as)).toEqual({
    household: CASA,
    platformKey: true,
  })
  await f.ok(authorize(CASA), {}, as)
  expect(await authorized(f, as)).toEqual({ [CASA]: '2026-11-20' })
  await f.ok(authorize(CASA, false), {}, as)
  expect(await authorized(f, as)).toEqual({ [CASA]: null })
})

test('only a Casa with Reprodução liberada is authorized, and it loses that with the playback', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const playback = (enabled: boolean) =>
    f.ok(setHouseholdPlayback({ household: CASA, enabled }), {}, as)
  await f.ok(authorize(CASA), {}, as)

  await playback(false)
  expect(await authorized(f, as)).toEqual({ [CASA]: null })
  expect(await f.run(authorize(CASA), {}, as)).toMatchObject({
    output: { error: { code: 'invalid_usage', reason: 'playback_off' } },
  })
  // Letting it play again does not lend it the keys again.
  await playback(true)
  expect(await authorized(f, as)).toEqual({ [CASA]: null })
})

test('a deleted Casa takes its authorization with it', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const bruno = { owner: 'bruno' }
  const { household } = await f.ok(createHousehold({ name: 'Nova' }), {}, bruno)
  const play = setHouseholdPlayback({ household, enabled: true })
  await f.ok(play, {}, as)
  await f.ok(authorize(household), {}, as)

  await f.ok(deleteHousehold({ household }), {}, bruno)
  await f.ok(createHousehold({ name: 'Nova' }), {}, bruno)
  await f.ok(play, {}, as)
  expect(await authorized(f, as)).toEqual({ [CASA]: null, [household]: null })
})

test('nobody but an admin authorizes a Casa, and an unknown one is refused', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const other = await signUp(f, 'other-sub', 'Outra Pessoa')
  for (const who of [other.as, { owner: 'bruno' }])
    expect(await f.run(authorize(CASA), {}, who)).toMatchObject({
      output: { error: { reason: 'not_admin' } },
    })
  expect(await f.run(authorize('nenhuma'), {}, as)).toMatchObject({
    output: { error: { code: 'unknown_household' } },
  })
  expect(await authorized(f, as)).toEqual({ [CASA]: null })
})

test.skipIf(!onSqlite)(
  'neither the keys, the authorizations nor the counts go in the export or in "Baixar meus dados"',
  async () => {
    const f = useFixture()
    const as = await asAdmin(f)
    const exported = async (name: string) => {
      const out = join(f.root, name)
      await f.ok(exportData(out))
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .sort()
      expect(files.length).toBeGreaterThan(0)
      const mine = await f.ok(exportMyData({ account: as.account! }), {}, as)
      return {
        files: files.map((file) => [
          file.slice(out.length),
          readFileSync(file, 'utf8'),
        ]),
        mine: Buffer.from(mine.content).toString('base64'),
      }
    }
    const before = await exported('before')
    await save(f, as, 'torbox')
    await f.ok(authorize(CASA), {}, as)
    await opened(f, '2026-11-20')
    expect(await exported('after')).toEqual(before)
  },
)

const AS_BRUNO = { owner: 'bruno' }
const plays = (f: Fixture, env: Record<string, string> = ENV) =>
  f.ok(playbackCredential(CASA, ['bruno'], null), env, AS_BRUNO)

test('an authorized Casa without a key that plays gets the Chave do Finder, and its own as soon as it has one', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  await save(f, as, 'alldebrid')
  await save(f, as, 'real-debrid')
  // Not authorized: as before there was one.
  expect(await plays(f)).toBeNull()
  expect(await f.ok(playsThroughDebrid(CASA), ENV, AS_BRUNO)).toBe(false)

  await f.ok(authorize(CASA), {}, as)
  // AllDebrid does not play yet, wherever it is in the order.
  const lent = await plays(f)
  expect(lent).toMatchObject({
    service: 'real-debrid',
    key: 'fake-real-debrid-key',
    plays: true,
    platform: true,
  })
  expect(await f.ok(playsThroughDebrid(CASA), ENV, AS_BRUNO)).toBe(true)

  const own = (service: 'alldebrid' | 'real-debrid') =>
    f.ok(
      setHouseholdDebrid({ household: CASA, service, key: `own-${service}` }),
      ENV,
      AS_BRUNO,
    )
  await own('alldebrid')
  expect(await plays(f)).toEqual(lent)
  await own('real-debrid')
  const mine = await plays(f)
  expect(mine).toMatchObject({ key: 'own-real-debrid', plays: true })
  expect(mine).not.toHaveProperty('platform')

  // For when its own fails (#3451), only while it is authorized.
  expect(mine!.fallback).toEqual(lent)
  await f.ok(authorize(CASA, false), {}, as)
  expect(await plays(f)).not.toHaveProperty('fallback')

  // Each key has a reference of its own, which says nothing of it.
  expect(mine!.reference).toMatch(/^[\w-]{43}$/)
  expect(lent!.reference).toMatch(/^[\w-]{43}$/)
  expect(mine!.reference).not.toBe(lent!.reference)
})

test('a Casa plays with every key of a service that plays, in its order, and the Chave do Finder after them', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  await save(f, as, 'real-debrid')
  await f.ok(authorize(CASA), {}, as)
  for (const service of ['alldebrid', 'torbox', 'real-debrid'] as const)
    await f.ok(
      setHouseholdDebrid({ household: CASA, service, key: `own-${service}` }),
      ENV,
      AS_BRUNO,
    )
  const mine = await plays(f)
  expect(mine).toMatchObject({
    key: 'own-torbox',
    others: [{ service: 'real-debrid', key: 'own-real-debrid', plays: true }],
    fallback: { platform: true },
  })
  // Each one is named on its own.
  const names = [mine, ...mine!.others!, mine!.fallback].map(
    (k) => k!.reference,
  )
  expect(new Set(names).size).toBe(3)

  const services = ['real-debrid', 'alldebrid', 'torbox'] as const
  await f.ok(orderHouseholdDebrid({ household: CASA, services }), ENV, AS_BRUNO)
  expect(await plays(f)).toMatchObject({
    key: 'own-real-debrid',
    others: [{ key: 'own-torbox' }],
  })
})

test('without the authorization, Reprodução liberada or the secret, no Casa plays through the Chave do Finder', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  await save(f, as, 'real-debrid')
  await f.ok(authorize(CASA), {}, as)
  expect(await plays(f)).toMatchObject({ platform: true })
  // Sealed with another secret: the Casa plays as one that has none.
  expect(await plays(f, { FILMES_DEBRID_CHAVE: 'another-secret' })).toBeNull()

  await f.ok(authorize(CASA, false), {}, as)
  expect(await plays(f)).toBeNull()
  await f.ok(authorize(CASA), {}, as)
  await f.ok(setHouseholdPlayback({ household: CASA, enabled: false }), {}, as)
  expect(
    await f.run(playbackCredential(CASA, ['bruno'], null), ENV, AS_BRUNO),
  ).toMatchObject({ output: { error: { reason: 'playback_off' } } })
})

const opened = (f: Fixture, day: string, household = CASA) =>
  f.ok(countPlatformOpen(household), { FILMES_HOJE: day })

/** What the admins read of each Casa's opens on `day`, by its slug. */
const opens = async (f: Fixture, as: RunOptions, day = '2026-11-20') =>
  Object.fromEntries(
    (await f.ok(playbackHouseholds, { FILMES_HOJE: day }, as)).map((casa) => [
      casa.household,
      casa.platformOpens,
    ]),
  )

test('the opens of a Casa through the Chave do Finder count by day, the latest first, and only an admin reads them', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  // Not authorized, or no Casa at all: nothing to count.
  await opened(f, '2026-11-18')
  await opened(f, '2026-11-18', 'nenhuma')
  expect(await opens(f, as)).toEqual({ [CASA]: [] })

  await f.ok(authorize(CASA), {}, as)
  for (const day of ['2026-11-19', '2026-11-20', '2026-11-20'])
    await opened(f, day)
  const counted = [
    { day: '2026-11-20', opens: 2, checks: 0 },
    { day: '2026-11-19', opens: 1, checks: 0 },
  ]
  expect(await opens(f, as)).toEqual({ [CASA]: counted })

  // The admin who takes the key back, or stops the Casa, still sees why.
  await f.ok(authorize(CASA, false), {}, as)
  await f.ok(setHouseholdPlayback({ household: CASA, enabled: false }), {}, as)
  expect(await opens(f, as)).toEqual({ [CASA]: counted })

  const other = await signUp(f, 'other-sub', 'Outra Pessoa')
  for (const who of [other.as, { owner: 'bruno' }])
    expect(await f.run(playbackHouseholds, {}, who)).toMatchObject({
      output: { error: { reason: 'not_admin' } },
    })
})

test('the checks of a Casa count apart from its opens, for as long and only while it may use the key (#3456)', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const checked = (day: string) =>
    f.ok(countPlatformCheck(CASA), { FILMES_HOJE: day })
  await checked('2026-11-19')
  expect(await opens(f, as)).toEqual({ [CASA]: [] })

  await f.ok(authorize(CASA), {}, as)
  await checked('2026-08-21')
  await checked('2026-11-19')
  await checked('2026-11-20')
  await checked('2026-11-20')
  await opened(f, '2026-11-20')
  // Read as of August: the first one is gone, not only left out.
  expect(await opens(f, as, '2026-08-21')).toEqual({
    [CASA]: [
      { day: '2026-11-20', opens: 1, checks: 2 },
      { day: '2026-11-19', opens: 0, checks: 1 },
    ],
  })
})

test('the opens of more than 90 days ago are gone with the next one', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  await f.ok(authorize(CASA), {}, as)
  await opened(f, '2026-08-21')
  await opened(f, '2026-08-22')
  const kept = { day: '2026-08-22', opens: 1, checks: 0 }
  expect(await opens(f, as)).toEqual({ [CASA]: [kept] })

  await opened(f, '2026-11-20')
  // Read as of August: what is still kept, not what the page leaves out.
  expect(await opens(f, as, '2026-08-22')).toEqual({
    [CASA]: [{ day: '2026-11-20', opens: 1, checks: 0 }, kept],
  })
})

test.skipIf(!onSqlite)(
  'the opens of more than 90 days ago are gone after the night, even when nobody plays',
  async () => {
    const f = useFixture()
    const as = await asAdmin(f)
    await f.ok(authorize(CASA), {}, as)
    await opened(f, '2026-08-21')
    await opened(f, '2026-08-22')
    // With no clone to export to, the night goes no further than the copy.
    await f.run(nightlyBackup, { FILMES_BACKUPS: join(f.root, 'backups') })
    expect(await opens(f, as, '2026-08-22')).toEqual({
      [CASA]: [{ day: '2026-08-22', opens: 1, checks: 0 }],
    })
  },
)

test('a deleted Casa takes its opens with it', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const bruno = { owner: 'bruno' }
  const { household } = await f.ok(createHousehold({ name: 'Nova' }), {}, bruno)
  await f.ok(setHouseholdPlayback({ household, enabled: true }), {}, as)
  await f.ok(authorize(household), {}, as)
  await opened(f, '2026-11-20', household)
  expect(await opens(f, as)).toMatchObject({ [household]: [{ opens: 1 }] })

  await f.ok(deleteHousehold({ household }), {}, bruno)
  // A play that was opening its file meanwhile leaves nothing behind.
  await opened(f, '2026-11-20', household)
  await f.ok(createHousehold({ name: 'Nova' }), {}, bruno)
  expect(await opens(f, as)).toEqual({ [CASA]: [], [household]: [] })
})

test('a Dono of the Casa reads whether it may use a Chave do Finder that plays (#3451)', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const may = () =>
    f.ok(householdPlatformKey({ household: CASA }), ENV, AS_BRUNO)
  await save(f, as, 'alldebrid')
  await f.ok(authorize(CASA), {}, as)
  // AllDebrid does not play yet.
  expect(await may()).toBe(false)
  await save(f, as, 'real-debrid')
  expect(await may()).toBe(true)
  expect(
    await f.run(householdPlatformKey({ household: CASA }), ENV, {
      owner: 'vera',
    }),
  ).toMatchObject({ output: { error: { code: 'unknown_household' } } })
  await f.ok(authorize(CASA, false), {}, as)
  expect(await may()).toBe(false)
})
