import { describe, expect, test } from 'vite-plus/test'
import {
  createHousehold,
  deleteHousehold,
  householdDebridCredential,
  readHouseholdDebrid,
  removeHouseholdDebrid,
  setHouseholdDebrid,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

const CASA = 'casa-do-bruno'
const AS_BRUNO = { owner: 'bruno' }
const KEY = 'fake-debrid-key-for-tests'
const ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }

describe('Casa debrid credentials', () => {
  test('stores an encrypted write-only key and returns only its service and date', async () => {
    const fixture = useFixture()

    const saved = await fixture.ok(
      setHouseholdDebrid({ household: CASA, service: 'torbox', key: KEY }),
      ENV,
      AS_BRUNO,
    )
    expect(saved).toEqual({ service: 'torbox', configuredOn: '2026-11-20' })
    expect(JSON.stringify(saved)).not.toContain(KEY)
    expect(
      await fixture.ok(readHouseholdDebrid({ household: CASA }), ENV, AS_BRUNO),
    ).toEqual(saved)
    expect(
      await fixture.ok(
        householdDebridCredential({ household: CASA }),
        ENV,
        AS_BRUNO,
      ),
    ).toEqual({ service: 'torbox', key: KEY })
  })

  test('replaces the credential, removes it, and refuses to return the key without the encryption key', async () => {
    const fixture = useFixture()
    await fixture.ok(
      setHouseholdDebrid({ household: CASA, service: 'torbox', key: KEY }),
      ENV,
      AS_BRUNO,
    )
    const replacement = await fixture.ok(
      setHouseholdDebrid({
        household: CASA,
        service: 'real-debrid',
        key: 'another-fake-key',
      }),
      ENV,
      AS_BRUNO,
    )
    expect(replacement.service).toBe('real-debrid')
    expect(
      await fixture.run(
        householdDebridCredential({ household: CASA }),
        { FILMES_DEBRID_CHAVE: undefined },
        AS_BRUNO,
      ),
    ).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage' } },
    })
    await fixture.ok(removeHouseholdDebrid({ household: CASA }), ENV, AS_BRUNO)
    expect(
      await fixture.ok(readHouseholdDebrid({ household: CASA }), ENV, AS_BRUNO),
    ).toBeNull()
  })

  test('only a Dono member can manage a credential', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(
      setHouseholdDebrid({ household: CASA, service: 'premiumize', key: KEY }),
      ENV,
      { owner: 'vera' },
    )
    expect(outcome).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'unknown_household' } },
    })
  })

  test('never puts the key in an error, and goes with the Casa when it is deleted', async () => {
    const fixture = useFixture()
    const refused = await fixture.run(
      setHouseholdDebrid({
        household: CASA,
        service: 'not-a-service' as 'torbox',
        key: KEY,
      }),
      ENV,
      AS_BRUNO,
    )
    expect(refused.exitCode).toBe(2)
    expect(JSON.stringify(refused.output)).not.toContain(KEY)

    await fixture.ok(
      setHouseholdDebrid({ household: CASA, service: 'alldebrid', key: KEY }),
      ENV,
      AS_BRUNO,
    )
    await fixture.ok(deleteHousehold({ household: CASA }), ENV, AS_BRUNO)
    const again = await fixture.ok(
      createHousehold({ name: 'Casa do Bruno' }),
      ENV,
      AS_BRUNO,
    )
    expect(again.household).toBe(CASA)
    expect(
      await fixture.ok(readHouseholdDebrid({ household: CASA }), ENV, AS_BRUNO),
    ).toBeNull()
  })
})
