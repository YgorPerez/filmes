import { expect, test } from 'vite-plus/test'
import {
  createHousehold,
  deleteHousehold,
  openSubtitlesLoginOf,
  readHouseholdOpenSubtitles,
  removeHouseholdOpenSubtitles,
  setHouseholdOpenSubtitles,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// The Casa's OpenSubtitles.com login (#1956): encrypted like the debrid key,
// the password never read back, gone with the Casa.

const AS_BRUNO = { owner: 'bruno' }
const AS_VERA = { owner: 'vera' }
const ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
const casa = { household: 'casa-do-bruno' }
const PASSWORD = 'fake-opensubtitles-password'
const link = (username = 'bruno-os') =>
  setHouseholdOpenSubtitles({ ...casa, username, password: PASSWORD })
const read = (f: Fixture) =>
  f.ok(readHouseholdOpenSubtitles(casa), ENV, AS_BRUNO)

test('a Dono links the account: only the user name and date come back, and the server reads the clear login', async () => {
  const f = useFixture()
  const saved = await f.ok(link(' bruno-os '), ENV, AS_BRUNO)
  expect(saved).toEqual({ username: 'bruno-os', configuredOn: '2026-11-20' })
  expect(await read(f)).toEqual(saved)
  expect(JSON.stringify(await read(f))).not.toContain(PASSWORD)
  expect(await f.ok(openSubtitlesLoginOf(casa.household), ENV)).toEqual({
    username: 'bruno-os',
    password: PASSWORD,
  })
  expect(
    await f.ok(openSubtitlesLoginOf(casa.household), {
      FILMES_DEBRID_CHAVE: 'another-key',
    }),
  ).toBeNull()
})

test('unlinking goes back to the anonymous quota, and the login goes with the Casa', async () => {
  const f = useFixture()
  await f.ok(link(), ENV, AS_BRUNO)
  await f.ok(removeHouseholdOpenSubtitles(casa), ENV, AS_BRUNO)
  expect(await read(f)).toBeNull()
  expect(await f.ok(openSubtitlesLoginOf(casa.household), ENV)).toBeNull()

  await f.ok(link(), ENV, AS_BRUNO)
  await f.ok(deleteHousehold(casa), ENV, AS_BRUNO)
  await f.ok(createHousehold({ name: 'Casa do Bruno' }), ENV, AS_BRUNO)
  expect(await read(f)).toBeNull()
})

test('only a Dono of the Casa links, and an empty login is refused without the password in the error', async () => {
  const f = useFixture()
  expect(await f.run(link(), ENV, AS_VERA)).toMatchObject({
    exitCode: 1,
    output: { error: { code: 'unknown_household' } },
  })
  const empty = await f.run(link('  '), ENV, AS_BRUNO)
  expect(empty).toMatchObject({
    exitCode: 2,
    output: { error: { reason: 'opensubtitles_login' } },
  })
  expect(JSON.stringify(empty.output)).not.toContain(PASSWORD)
})
