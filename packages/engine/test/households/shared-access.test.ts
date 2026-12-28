import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  readHouseholdAccess,
  setHouseholdLogin,
  signInHousehold,
} from '../../src/index.ts'
import {
  engineUsersDb,
  onSqlite,
  useFixture,
  type Fixture,
} from '../fixture.ts'

// The Acesso compartilhado's status (#2135): a Dono member reads whether it
// is on, with the identifier saved sealed next to the hash; never the password.

const AS_BRUNO = { owner: 'bruno' }
const AS_VERA = { owner: 'vera' }
const CASA = 'casa-do-bruno'
const casa = { household: CASA }
const ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
const PASSWORD = 'uma senha comprida'
const read = (f: Fixture, vars = ENV) =>
  f.ok(readHouseholdAccess(casa), vars, AS_BRUNO)

test('shared access: none, then the identifier and its date, and sign-in still uses the hash', async () => {
  const f = useFixture()
  expect(await read(f)).toBeNull()

  await f.ok(setHouseholdLogin(CASA, ' Sala-Azul ', PASSWORD), ENV, AS_BRUNO)

  const status = await read(f)
  expect(status).toEqual({
    identifier: 'Sala-Azul',
    configuredOn: '2026-11-20',
    password: true,
  })
  expect(JSON.stringify(status)).not.toContain(PASSWORD)
  await f.ok(signInHousehold('sala-azul', PASSWORD))
})

test('shared access: a non-member is refused', async () => {
  const f = useFixture()
  await f.ok(setHouseholdLogin(CASA, 'sala-azul', PASSWORD), ENV, AS_BRUNO)
  expect(await f.run(readHouseholdAccess(casa), ENV, AS_VERA)).toMatchObject({
    exitCode: 1,
    output: { error: { code: 'unknown_household' } },
  })
})

test('shared access: without the sealing key it still saves, and reads as date only', async () => {
  const f = useFixture()
  const noKey = { FILMES_DEBRID_CHAVE: undefined }
  await f.ok(setHouseholdLogin(CASA, 'sala-azul', PASSWORD), noKey, AS_BRUNO)
  expect(await read(f, ENV)).toEqual({ configuredOn: '2026-11-20' })
  await f.ok(signInHousehold('sala-azul', PASSWORD))
})

test('shared access: a login saved before the migration reads as date only, from when it was set', async () => {
  const f = useFixture()
  await f.ok(setHouseholdLogin(CASA, 'sala-azul', PASSWORD), ENV, AS_BRUNO)
  const setAt = unmigrate(engineUsersDb(f))

  // The change that set it, and so its date, is in users.sqlite only there.
  expect(await read(f)).toEqual(onSqlite ? { configuredOn: setAt } : {})
  await f.ok(signInHousehold('sala-azul', PASSWORD))
})

/** users.sqlite as it was before the identifier was kept: the table, its
 * migration and the ones after it gone. Gives the date of the change that set the login. */
function unmigrate(path: string) {
  const db = new DatabaseSync(path)
  try {
    const version = Number(
      db.prepare('PRAGMA user_version').get()?.['user_version'],
    )
    // The migrations after it: edit_receipts, catalog_additions (#2459),
    // the minimal row of its films, the sign-up step (#2534) and its
    // Visibilidade (#2535), the Casas let play (#2610), the Termos de
    // reprodução (#2611), the Relatórios de falha (#2925), the Casa's
    // password and link (#3205), the Chaves do Finder (#3448), its
    // several debrid keys (#3447) and the opens through the Chaves do
    // Finder (#3452) with the checks (#3456), the wrong PINs (#3675), the
    // extras of the Títulos acrescentados (#3808), the Pedidos da Chave do
    // Finder (#4022), the proven kinds of TV (#4028), and the kind
    // (#4082) and the Episódios (#4083) of the Títulos acrescentados.
    db.exec(
      'ALTER TABLE accounts DROP COLUMN adult_on; ALTER TABLE accounts DROP COLUMN terms_version; ALTER TABLE accounts DROP COLUMN terms_on; ALTER TABLE accounts DROP COLUMN visibility_on; ALTER TABLE accounts DROP COLUMN playback_terms_version; ALTER TABLE accounts DROP COLUMN playback_terms_on; ALTER TABLE accounts DROP COLUMN failure_notice_shown_on; ALTER TABLE accounts DROP COLUMN failure_notice_closed_on; ALTER TABLE accounts DROP COLUMN failure_reports_off_on',
    )
    db.exec(
      'DROP TABLE proven_tv_kinds; DROP TABLE platform_key_requests; DROP TABLE profile_pin_attempts; DROP TABLE catalog_additions; DROP TABLE edit_receipts; DROP TABLE household_access; DROP TABLE platform_keys; DROP TABLE platform_key_opens; DROP TABLE household_platform_key; DROP TABLE household_playback; DROP TABLE household_passwords; DROP TABLE household_links',
    )
    db.prepare('DELETE FROM schema_migrations WHERE version >= ?').run(
      version - 19,
    )
    db.exec(`PRAGMA user_version = ${version - 20}`)
    const change = db
      .prepare(
        "SELECT at FROM changes WHERE message = 'casa set login casa-do-bruno' ORDER BY id DESC",
      )
      .get()
    return String(change?.['at']).slice(0, 10)
  } finally {
    db.close()
  }
}
