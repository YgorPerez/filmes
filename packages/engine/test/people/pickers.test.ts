// Every Pessoa picker of the app offers only the Pessoas the Conta has
// Acesso to (#920, map #919; the rule of #516): the Casa's "Pôr na Casa",
// the Presentes of a new Session and of Editar Presentes, and the /pessoas
// list read `readVisiblePeople`; Comparar picks from the Compatibilidade;
// Avaliar, the imports of another Pessoa and the Stremio add-on name her by
// slug, which `resolvePerson` refuses for another Conta's Pessoa.

import { describe, expect, test } from 'vite-plus/test'
import {
  addHouseholdMember,
  compareStats,
  createHousehold,
  personCompatibility,
  personCreate,
  personImports,
  ratingProgress,
  readVisiblePeople,
  stremioConnect,
  type RunOptions,
} from '../../src/index.ts'
import { AUTHOR, signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'

/** Ana's Conta with a Pessoa she keeps (Caio), and Beto's Conta. */
const twoAccounts = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(personCreate({ name: 'Caio', author: AUTHOR }), {}, ana.as)
  const beto = await signUp(fixture, 'beto', 'Beto')
  return { ana, beto }
}

const slugs = (people: readonly { slug: string }[]) => people.map((p) => p.slug)

/** `ok`, or the error's code. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

describe('Pessoa pickers', () => {
  test('the list a picker reads has none of another Conta', async () => {
    const fixture = useFixture()
    const { beto } = await twoAccounts(fixture)

    expect(slugs(await fixture.ok(readVisiblePeople, {}, beto.as))).toEqual([
      'beto',
    ])
  })

  test('a Dono of before sign-up with no Conta sees no Pessoa of a sign-up Conta', async () => {
    const fixture = useFixture()
    await twoAccounts(fixture)
    const vera: RunOptions = { owner: 'vera' }

    const seen = slugs(await fixture.ok(readVisiblePeople, {}, vera))

    expect(seen).toContain('vera')
    expect(seen).toContain('bruno')
    for (const other of ['ana', 'caio', 'beto'])
      expect(seen).not.toContain(other)
    // Without a login (a script), it is everyone, as before.
    expect(slugs(await fixture.ok(readVisiblePeople))).toContain('ana')
  })

  test('Pôr na Casa takes no Pessoa of another Conta', async () => {
    const fixture = useFixture()
    const { beto } = await twoAccounts(fixture)
    const made = await fixture.ok(
      createHousehold({ name: 'Casa do Beto' }),
      {},
      beto.as,
    )

    for (const person of ['ana', 'caio'])
      expect(
        await codeOf(
          fixture.run(
            addHouseholdMember({ household: made.household, person }),
            {},
            beto.as,
          ),
        ),
      ).toBe('unknown_person')
  })

  test('Comparar offers only Pessoas the Conta sees', async () => {
    const fixture = useFixture()
    // Bruno shares 2 films with Iara and 4 with Quim (LEIAME.md).
    const weights = weightsWith(
      fixture,
      'min_shared = 10\nfilms = 3',
      'min_shared = 2\nfilms = 3',
    )
    // Iara claims her Pessoa by her e-mail: another Conta's own (#518).
    await signUp(fixture, 'iara', 'Iara')
    const others = async (as: RunOptions) =>
      (
        await fixture.ok(personCompatibility({ person: 'bruno' }), weights, as)
      ).others.map((o) => o.person)

    expect(await others({})).toEqual(['iara', 'quim'])
    // Bruno, a Dono of before sign-up, with no Conta yet and with one.
    expect(await others({ owner: 'bruno' })).toEqual(['quim'])
    const bruno = await signUp(fixture, 'bruno', 'Bruno')
    expect(await others(bruno.as)).toEqual(['quim'])
    expect(
      await codeOf(
        fixture.run(compareStats({ a: 'bruno', b: 'iara' }), {}, bruno.as),
      ),
    ).toBe('unknown_person')
  })

  test('Avaliar, the imports and the Stremio add-on refuse another Conta’s Pessoa', async () => {
    const fixture = useFixture()
    const { beto } = await twoAccounts(fixture)
    const run: Fixture['run'] = (effect) => fixture.run(effect, {}, beto.as)

    for (const person of ['ana', 'caio']) {
      expect(await codeOf(run(ratingProgress({ person })))).toBe(
        'unknown_person',
      )
      expect(await codeOf(run(personImports(person)))).toBe('unknown_person')
      expect(
        await codeOf(run(stremioConnect({ person, author: AUTHOR }))),
      ).toBe('unknown_person')
    }
  })
})
