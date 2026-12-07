// Mudar nome (#926): the name a Pessoa goes by changes, her slug stays,
// and her imports' Fonte follows the new name.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  importTrakt,
  personRename,
  personView,
  signIn,
  Sqlite,
} from '../../src/index.ts'
import { zipOf } from '../imports/zip.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const sources = (fixture: Fixture) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) =>
        db.all("SELECT DISTINCT fonte FROM notas WHERE pessoa = 'teo'"),
      )
      return rows.map((row) => row.fonte)
    }),
  )

const traktZip = () =>
  zipOf(
    ['ratings-movies.json', 'watched-history-1.json'].map(
      (name) =>
        [
          `trakt-export/${name}`,
          readFileSync(join(ROOT, 'tests/fixture/trakt', name)),
        ] as const,
    ),
  )

describe('personRename', () => {
  test('changes her name, keeps her slug, and her imports say it', async () => {
    const fixture = useFixture()
    await fixture.ok(
      importTrakt({
        person: 'teo',
        original: 'trakt.zip',
        content: traktZip(),
        author: AUTHOR,
      }),
    )
    expect(await sources(fixture)).toEqual(['Trakt de Teo'])

    const renamed = await fixture.ok(
      personRename({ person: 'teo', name: '  Teodoro   Lima ' }),
    )

    expect(renamed).toEqual({ person: 'teo', name: 'Teodoro Lima', new: true })
    expect((await fixture.ok(personView('teo'))).name).toBe('Teodoro Lima')
    expect(fixture.docs.read('people/teo.md')).toContain('name: Teodoro Lima')
    expect(await sources(fixture)).toEqual(['Trakt de Teodoro Lima'])
  })

  test('the same name changes nothing', async () => {
    const fixture = useFixture()

    const same = await fixture.ok(personRename({ person: 'teo', name: 'Teo' }))

    expect(same).toEqual({ person: 'teo', name: 'Teo', new: false })
  })

  test('refuses an empty name, a long one, "dono" and another Pessoa’s', async () => {
    const fixture = useFixture()
    const reason = async (name: string) => {
      const outcome = await fixture.run(personRename({ person: 'teo', name }))
      return outcome.exitCode === 0 ? null : outcome.output.error.reason
    }

    expect(await reason('   ')).toBe('name_required')
    expect(await reason('x'.repeat(41))).toBe('name_too_long')
    expect(await reason('Dono')).toBe('reserved_name')
    expect(await reason('iara')).toBe('name_taken')
    expect((await fixture.ok(personView('teo'))).name).toBe('Teo')
  })

  test('only her own Conta renames her', async () => {
    const fixture = useFixture()
    const signed = await fixture.ok(
      signIn({ sub: 'sub-ana', email: 'ana@example.org', name: 'Ana' }),
    )
    if (signed.kind !== 'account') throw new Error('no account')
    const as = { account: signed.account, owner: signed.login.person }

    const other = await fixture.run(
      personRename({ person: 'teo', name: 'Teodoro' }),
      {},
      as,
    )
    const own = await fixture.ok(
      personRename({ person: signed.login.person, name: 'Ana Souza' }),
      {},
      as,
    )

    expect(other.exitCode).not.toBe(0)
    expect(own).toMatchObject({ name: 'Ana Souza', new: true })
  })
})
