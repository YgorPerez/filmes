import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  addHouseholdMember,
  type EngineServices,
  type Run,
  createHousehold,
  deleteHousehold,
  listHouseholds,
  readHousehold,
  recommendSession,
  removeHouseholdMember,
  renameHousehold,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const AS_BRUNO = { owner: 'bruno' }
const AS_VERA = { owner: 'vera' }

const CASA_DO_BRUNO = {
  household: 'casa-do-bruno',
  name: 'Casa do Bruno',
  members: ['bruno', 'iara', 'teo'],
  createdBy: 'bruno',
  createdOn: '2026-11-01',
  defaults: {},
  services: [],
}

async function errorOf(outcome: ReturnType<Fixture['run']>) {
  const result = await outcome
  expect(result.exitCode).not.toBe(0)
  return result.exitCode === 0 ? null : result.output.error
}

test('reads the fixture Casa to a Dono who is a member', async () => {
  const fixture = useFixture()
  expect(
    await fixture.ok(
      readHousehold({ household: 'casa-do-bruno' }),
      undefined,
      AS_BRUNO,
    ),
  ).toEqual(CASA_DO_BRUNO)
})

test('a Dono who is not a member neither sees nor edits the Casa', async () => {
  const fixture = useFixture()
  const asVera = <A, E>(effect: Effect.Effect<A, E, EngineServices | Run>) =>
    errorOf(fixture.run(effect, undefined, AS_VERA))
  const unknown = {
    code: 'unknown_household',
    message: "nenhuma Casa 'casa-do-bruno'",
  }
  expect(await asVera(readHousehold({ household: 'casa-do-bruno' }))).toEqual(
    unknown,
  )
  expect(
    await asVera(
      renameHousehold({ household: 'casa-do-bruno', name: 'Minha' }),
    ),
  ).toEqual(unknown)
  expect(
    await asVera(
      addHouseholdMember({ household: 'casa-do-bruno', person: 'vera' }),
    ),
  ).toEqual(unknown)
  expect(await asVera(deleteHousehold({ household: 'casa-do-bruno' }))).toEqual(
    unknown,
  )
  expect(await fixture.ok(listHouseholds({}), undefined, AS_VERA)).toEqual({
    households: [],
  })
  expect(
    (
      await fixture.ok(
        readHousehold({ household: 'casa-do-bruno' }),
        undefined,
        AS_BRUNO,
      )
    ).name,
  ).toBe('Casa do Bruno')
})

test('a Pessoa who is not a Dono manages no Casa', async () => {
  const fixture = useFixture()
  expect(
    await errorOf(
      fixture.run(createHousehold({ name: 'Da Iara' }), undefined, {
        owner: 'iara',
      }),
    ),
  ).toEqual({
    code: 'invalid_usage',
    message: 'só um Dono cuida de uma Casa',
    reason: 'not_owner',
  })
})

test("never gives a Casa the slug of the app's new-Casa page", async () => {
  const fixture = useFixture()
  const made = await fixture.ok(
    createHousehold({ name: 'Nova' }),
    undefined,
    AS_BRUNO,
  )
  expect(made.household).toBe('nova-2')
})

test('creates a Casa with its creator in it, renames it and deletes it, keeping its Sessions', async () => {
  const fixture = useFixture()
  const created = await fixture.ok(
    createHousehold({ name: '  Amigos do Vôlei ', members: ['Quim', 'eu'] }),
    undefined,
    AS_VERA,
  )
  expect(created).toEqual({
    household: 'amigos-do-volei',
    name: 'Amigos do Vôlei',
    members: ['vera', 'quim', 'bruno'],
    createdBy: 'vera',
    createdOn: '2026-11-20',
    defaults: {},
    services: [],
  })
  const file = join(fixture.data, 'households', 'amigos-do-volei.md')
  expect(readFileSync(file, 'utf8')).toBe(
    [
      '---',
      'name: Amigos do Vôlei',
      'members: [vera, quim, bruno]',
      'created_by: vera',
      'created_on: 2026-11-20',
      '---',
      '',
    ].join('\n'),
  )

  const again = await fixture.ok(
    createHousehold({ name: 'Amigos do vôlei' }),
    undefined,
    AS_BRUNO,
  )
  expect(again.household).toBe('amigos-do-volei-2')

  const renamed = await fixture.ok(
    renameHousehold({ household: 'amigos-do-volei', name: 'Vôlei de domingo' }),
    undefined,
    AS_BRUNO,
  )
  expect(renamed).toEqual({ ...created, name: 'Vôlei de domingo' })

  const { session } = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'quim'] }),
  )
  expect(
    await fixture.ok(
      deleteHousehold({ household: 'amigos-do-volei' }),
      undefined,
      AS_BRUNO,
    ),
  ).toEqual({ household: 'amigos-do-volei' })
  expect(existsSync(file)).toBe(false)
  expect(existsSync(join(fixture.data, 'sessions', `${session.id}.md`))).toBe(
    true,
  )
  expect(
    (
      await errorOf(
        fixture.run(
          readHousehold({ household: 'amigos-do-volei' }),
          undefined,
          AS_BRUNO,
        ),
      )
    )?.code,
  ).toBe('unknown_household')
})

test('refuses a Casa without a name or with one too long', async () => {
  const fixture = useFixture()
  const reason = async (name: string) =>
    (await errorOf(fixture.run(createHousehold({ name }), undefined, AS_BRUNO)))
      ?.reason
  expect(await reason('   ')).toBe('name_required')
  expect(await reason('x'.repeat(61))).toBe('name_too_long')
})

test('adds and removes members; the last Dono member cannot leave', async () => {
  const fixture = useFixture()
  const asBruno = (effect: ReturnType<typeof addHouseholdMember>) =>
    fixture.ok(effect, undefined, AS_BRUNO)

  const added = await asBruno(
    addHouseholdMember({ household: 'casa-do-bruno', person: 'Vera' }),
  )
  expect(added.members).toEqual(['bruno', 'iara', 'teo', 'vera'])
  expect(
    (
      await asBruno(
        addHouseholdMember({ household: 'casa-do-bruno', person: 'vera' }),
      )
    ).members,
  ).toEqual(['bruno', 'iara', 'teo', 'vera'])
  expect(
    (
      await errorOf(
        fixture.run(
          addHouseholdMember({ household: 'casa-do-bruno', person: 'ninguem' }),
          undefined,
          AS_BRUNO,
        ),
      )
    )?.code,
  ).toBe('unknown_person')

  // Vera is a member now: she manages it, and Bruno may leave.
  const left = await fixture.ok(
    removeHouseholdMember({ household: 'casa-do-bruno', person: 'bruno' }),
    undefined,
    AS_VERA,
  )
  expect(left.members).toEqual(['iara', 'teo', 'vera'])
  expect(
    (
      await errorOf(
        fixture.run(
          readHousehold({ household: 'casa-do-bruno' }),
          undefined,
          AS_BRUNO,
        ),
      )
    )?.code,
  ).toBe('unknown_household')

  expect(
    (
      await fixture.ok(
        removeHouseholdMember({ household: 'casa-do-bruno', person: 'teo' }),
        undefined,
        AS_VERA,
      )
    ).members,
  ).toEqual(['iara', 'vera'])
  expect(
    await errorOf(
      fixture.run(
        removeHouseholdMember({ household: 'casa-do-bruno', person: 'vera' }),
        undefined,
        AS_VERA,
      ),
    ),
  ).toEqual({
    code: 'invalid_usage',
    message: 'Vera é o último Dono de "Casa do Bruno": ponha outro Dono antes',
    reason: 'last_owner',
  })
  expect(
    (
      await errorOf(
        fixture.run(
          removeHouseholdMember({ household: 'casa-do-bruno', person: 'quim' }),
          undefined,
          AS_VERA,
        ),
      )
    )?.reason,
  ).toBe('not_member')
})

test('a Pessoa in two Casas lists both, as a member Dono sees them', async () => {
  const fixture = useFixture()
  await fixture.ok(
    createHousehold({ name: 'Cinema da Iara', members: ['iara'] }),
    undefined,
    AS_BRUNO,
  )
  await fixture.ok(
    createHousehold({ name: 'Só da Vera', members: ['iara'] }),
    undefined,
    AS_VERA,
  )
  const names = async (person: string | undefined, as: { owner: string }) =>
    (
      await fixture.ok(
        listHouseholds(person === undefined ? {} : { person }),
        undefined,
        as,
      )
    ).households.map((h) => h.name)

  expect(await names('iara', AS_BRUNO)).toEqual([
    'Casa do Bruno',
    'Cinema da Iara',
  ])
  expect(await names('iara', AS_VERA)).toEqual(['Só da Vera'])
  expect(await names(undefined, AS_BRUNO)).toEqual([
    'Casa do Bruno',
    'Cinema da Iara',
  ])
})

test('keeps the fields a later version wrote', async () => {
  const fixture = useFixture()
  const file = join(fixture.data, 'households', 'casa-do-bruno.md')
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      'created_on: 2026-11-01\n',
      'created_on: 2026-11-01\nlater_key:\n- 8\n',
    ),
  )
  await fixture.ok(
    renameHousehold({ household: 'casa-do-bruno', name: 'Lar' }),
    undefined,
    AS_BRUNO,
  )
  expect(readFileSync(file, 'utf8')).toContain(
    'created_on: 2026-11-01\nlater_key: [8]\n',
  )
})
