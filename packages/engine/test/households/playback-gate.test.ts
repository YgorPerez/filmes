import { DatabaseSync } from 'node:sqlite'
import type { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  type EngineServices,
  type Run,
  createHousehold,
  deleteHousehold,
  pairTv,
  playbackCredential,
  playbackGate,
  playbackHouseholds,
  setHouseholdDebrid,
  setHouseholdPlayback,
  tvPosition,
  tvProfiles,
} from '../../src/index.ts'
import { asAdmin, signUp } from '../data/accounts.ts'
import {
  engineUsersDb,
  onSqlite,
  useFixture,
  type Fixture,
} from '../fixture.ts'

// Reprodução liberada (#2610): only a Casa an admin let play gets sources.

const CASA = 'casa-do-bruno'
const AS_BRUNO = { owner: 'bruno' }
const asBruno = <A, E>(
  f: Fixture,
  action: Effect.Effect<A, E, EngineServices | Run>,
) => f.ok(action, undefined, AS_BRUNO)
const errorOf = async (outcome: ReturnType<Fixture['run']>) => {
  const result = await outcome
  return result.exitCode === 0 ? null : result.output.error
}

const ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }

const newCasa = async (f: Fixture, name: string) =>
  (await asBruno(f, createHousehold({ name }))).household

test('a new Casa does not play until an admin lets it, and plays no more once she stops it', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const slug = await newCasa(f, 'Casa Nova')
  const { deviceToken } = await asBruno(f, pairTv(slug))

  expect(
    await errorOf(
      f.run(playbackCredential(slug, ['bruno'], null), ENV, AS_BRUNO),
    ),
  ).toMatchObject({
    code: 'invalid_usage',
    reason: 'playback_off',
  })
  expect((await f.ok(tvProfiles(deviceToken))).playback).toBe(false)

  expect(
    await f.ok(
      setHouseholdPlayback({ household: slug, enabled: true }),
      {},
      as,
    ),
  ).toEqual({
    household: slug,
    playback: true,
  })
  expect(
    await f.ok(playbackCredential(slug, ['bruno'], null), ENV, AS_BRUNO),
  ).toBeNull()
  expect((await f.ok(tvProfiles(deviceToken))).playback).toBe(true)

  await f.ok(setHouseholdPlayback({ household: slug, enabled: false }), {}, as)
  expect(await f.ok(playbackGate(slug))).toBe('off')
})

test('the admins list every Casa with the day it was let play; nobody else lists or changes it', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const slug = await newCasa(f, 'Abrigo')
  await f.ok(setHouseholdPlayback({ household: slug, enabled: true }), {}, as)

  expect(await f.ok(playbackHouseholds, {}, as)).toEqual([
    {
      household: slug,
      name: 'Abrigo',
      members: 1,
      enabledOn: '2026-11-20',
      platformKeyOn: null,
      keyRequestedOn: null,
      platformOpens: [],
    },
    {
      household: CASA,
      name: 'Casa do Bruno',
      members: 3,
      enabledOn: '2026-11-20',
      platformKeyOn: null,
      keyRequestedOn: null,
      platformOpens: [],
    },
  ])
  const other = await signUp(f, 'other-sub', 'Outra Pessoa')
  for (const refused of [
    f.run(playbackHouseholds, {}, other.as),
    f.run(
      setHouseholdPlayback({ household: CASA, enabled: false }),
      {},
      other.as,
    ),
    f.run(
      setHouseholdPlayback({ household: CASA, enabled: false }),
      {},
      AS_BRUNO,
    ),
  ])
    expect(await errorOf(refused)).toMatchObject({ reason: 'not_admin' })
  expect(
    await errorOf(
      f.run(
        setHouseholdPlayback({ household: 'nenhuma', enabled: true }),
        {},
        as,
      ),
    ),
  ).toMatchObject({
    code: 'unknown_household',
  })
})

test('a deleted Casa takes its mark with it', async () => {
  const f = useFixture()
  const as = await asAdmin(f)
  const slug = await newCasa(f, 'Passageira')
  await f.ok(setHouseholdPlayback({ household: slug, enabled: true }), {}, as)
  await asBruno(f, deleteHousehold({ household: slug }))
  await asBruno(f, createHousehold({ name: 'Passageira' }))
  expect(await f.ok(playbackGate(slug))).toBe('off')
})

test('the migration lets play the Casas that played before it: a debrid key or a recorded position', async () => {
  const f = useFixture()
  const withKey = await newCasa(f, 'Com Chave')
  const withPosition = await newCasa(f, 'Com Posição')
  const neither = await newCasa(f, 'Sem Nada')
  await f.ok(
    setHouseholdDebrid({ household: withKey, service: 'torbox', key: 'k' }),
    ENV,
    AS_BRUNO,
  )
  // The position as the player writes it, through a paired TV.
  const { deviceToken } = await asBruno(f, pairTv(withPosition))
  await f.ok(tvPosition(deviceToken, ['bruno'], 'tt9000301', 1000, [0]))

  unmigrate(engineUsersDb(f))

  expect(await f.ok(playbackGate(withKey))).toBe('open')
  // On the git store the positions are not in the users.sqlite it reads.
  expect(await f.ok(playbackGate(withPosition))).toBe(onSqlite ? 'open' : 'off')
  expect(await f.ok(playbackGate(neither))).toBe('off')
  // Bruno's position is in the new Casa, so the fixture's Casa, which the
  // fixture alone let play, has neither.
  expect(await f.ok(playbackGate(CASA))).toBe('off')
})

/** users.sqlite as it was before #2610: no `household_playback`, its
 * migration and the ones after it, the Termos de reprodução's (#2611), the
 * Relatórios de falha's (#2925), the Casa's password and link (#3205), the
 * Chaves do Finder (#3448), the several debrid keys (#3447) and the opens
 * through the Chaves do Finder (#3452) with the checks (#3456), the wrong
 * PINs (#3675), the extras of the Títulos acrescentados (#3808), the Pedidos da
 * Chave do Finder (#4022), the proven kinds of TV (#4028), and the kind
 * (#4082) and the Episódios (#4083) of the Títulos acrescentados, not applied.
 * The next engine applies them again. */
function unmigrate(path: string) {
  const db = new DatabaseSync(path)
  try {
    const version = Number(
      db.prepare('PRAGMA user_version').get()?.['user_version'],
    )
    db.exec('DROP TABLE platform_keys; DROP TABLE household_platform_key')
    db.exec('DROP TABLE platform_key_opens; DROP TABLE profile_pin_attempts')
    db.exec('DROP TABLE platform_key_requests; DROP TABLE household_playback')
    db.exec('DROP TABLE proven_tv_kinds')
    db.exec('ALTER TABLE catalog_additions DROP COLUMN extras')
    db.exec('ALTER TABLE catalog_additions DROP COLUMN kind')
    db.exec('ALTER TABLE catalog_additions DROP COLUMN episodes')
    db.exec('DROP TABLE household_passwords; DROP TABLE household_links')
    db.exec('ALTER TABLE accounts DROP COLUMN playback_terms_version')
    db.exec('ALTER TABLE accounts DROP COLUMN playback_terms_on')
    db.exec('ALTER TABLE accounts DROP COLUMN failure_notice_shown_on')
    db.exec('ALTER TABLE accounts DROP COLUMN failure_notice_closed_on')
    db.exec('ALTER TABLE accounts DROP COLUMN failure_reports_off_on')
    db.prepare('DELETE FROM schema_migrations WHERE version >= ?').run(
      version - 13,
    )
    db.exec(`PRAGMA user_version = ${version - 14}`)
  } finally {
    db.close()
  }
}
