import { expect, test } from 'vite-plus/test'
import {
  deleteHousehold,
  createHousehold,
  householdDeeplKey,
  readHouseholdDeepl,
  removeHouseholdDeepl,
  setHouseholdDeepl,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// The Casa's DeepL key (#1944): sealed, write-only to the Dono, gone with
// the Casa; only the server reads it back.

const AS_BRUNO = { owner: 'bruno' }
const AS_VERA = { owner: 'vera' }
const CASA = 'casa-do-bruno'
const casa = { household: CASA }
const KEY = 'fake-deepl-key-for-tests:fx'
const ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
const read = (f: Fixture) => f.ok(readHouseholdDeepl(casa), ENV, AS_BRUNO)

test('deepl: a Dono member sets the key, reads only its date, and the server reads it back', async () => {
  const f = useFixture()
  expect(await read(f)).toBeNull()
  expect(await f.ok(householdDeeplKey(CASA), ENV)).toBeNull()

  const saved = await f.ok(
    setHouseholdDeepl({ ...casa, key: ` ${KEY} ` }),
    ENV,
    AS_BRUNO,
  )
  expect(saved).toEqual({ configuredOn: '2026-11-20' })
  expect(await read(f)).toEqual(saved)
  expect(await f.ok(householdDeeplKey(CASA), ENV)).toBe(KEY)
  expect(
    await f.run(householdDeeplKey(CASA), { FILMES_DEBRID_CHAVE: undefined }),
  ).toMatchObject({ exitCode: 2 })

  await f.ok(removeHouseholdDeepl(casa), ENV, AS_BRUNO)
  expect(await read(f)).toBeNull()
  expect(await f.ok(householdDeeplKey(CASA), ENV)).toBeNull()
})

test('deepl: only a Dono member sets it, a bad key never comes back in the error, and it goes with the Casa', async () => {
  const f = useFixture()
  expect(
    await f.run(setHouseholdDeepl({ ...casa, key: KEY }), ENV, AS_VERA),
  ).toMatchObject({
    exitCode: 1,
    output: { error: { code: 'unknown_household' } },
  })
  const refused = await f.run(
    setHouseholdDeepl({ ...casa, key: 'has space ' + KEY }),
    ENV,
    AS_BRUNO,
  )
  expect(refused.exitCode).toBe(2)
  expect(JSON.stringify(refused.output)).not.toContain(KEY)

  await f.ok(setHouseholdDeepl({ ...casa, key: KEY }), ENV, AS_BRUNO)
  await f.ok(deleteHousehold(casa), ENV, AS_BRUNO)
  await f.ok(createHousehold({ name: 'Casa do Bruno' }), undefined, AS_BRUNO)
  expect(await f.ok(householdDeeplKey(CASA), ENV)).toBeNull()
})
