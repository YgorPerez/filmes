// Who may log in (#464): the app asks the engine which Pessoa has an
// e-mail, and whether she is Dono, instead of reading filmes-dados itself.
// The fixture has two Donos (Bruno, Vera) and Iara, with an e-mail and no
// access.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  grantAccess,
  ownerByEmail,
  personByEmail,
  personByLoginSlug,
  personCreate,
  revokeAccess,
} from '../../src/index.ts'
import { onSqlite, useFixture, type Fixture } from '../fixture.ts'

const AS_BRUNO = { owner: 'bruno' }

const writePeople = (fixture: Fixture, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(fixture.data, 'people', name), text)
}

describe('the login directory', () => {
  test('finds a Dono by her e-mail, in any case and with spaces', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(ownerByEmail(' Vera@Example.ORG '))).toEqual({
      person: 'vera',
      name: 'Vera',
      email: 'vera@example.org',
      admin: false,
    })
  })

  test('finds a Pessoa who is not Dono, but never as Dono', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(personByEmail('iara@example.org'))).toEqual({
      person: 'iara',
      name: 'Iara',
      email: 'iara@example.org',
      admin: false,
    })
    expect(await fixture.ok(ownerByEmail('iara@example.org'))).toBeNull()
    expect(await fixture.ok(personByEmail('ninguem@example.org'))).toBeNull()
  })

  test('lets a Pessoa created through the app log in at once', async () => {
    const fixture = useFixture()

    await fixture.ok(
      personCreate({
        name: 'Zeca',
        owner: true,
        email: 'Zeca@Example.org',
      }),
      {},
      AS_BRUNO,
    )

    expect(await fixture.ok(ownerByEmail('zeca@example.org'))).toMatchObject({
      person: 'zeca',
      name: 'Zeca',
    })
  })

  test('follows access given and taken away', async () => {
    const fixture = useFixture()

    await fixture.ok(
      grantAccess({ person: 'iara', email: 'iara@example.org' }),
      {},
      AS_BRUNO,
    )
    expect((await fixture.ok(ownerByEmail('iara@example.org')))?.person).toBe(
      'iara',
    )
    await fixture.ok(revokeAccess({ person: 'vera' }), {}, AS_BRUNO)
    expect(await fixture.ok(ownerByEmail('vera@example.org'))).toBeNull()
  })

  test('lets no one in by an e-mail two Pessoas share', async () => {
    const fixture = useFixture()
    writePeople(fixture, {
      'a.md': '---\nname: A\nemail: same@example.org\n---\n',
      'b.md': '---\nname: B\nemail: same@example.org\n---\n',
    })

    expect(await fixture.ok(personByEmail('same@example.org'))).toBeNull()
    expect(await fixture.ok(personByLoginSlug('a'))).toBeNull()
  })

  test('skips the files the engine refuses, and lets the others in', async () => {
    const fixture = useFixture()
    writePeople(fixture, {
      // No name: the engine refuses the file, so no one gets in by it.
      'ana.md': '---\nowner: true\nemail: ana@example.org\n---\n',
      // A frontmatter that never closes.
      'tito.md': '---\nname: Tito\nowner: true\nemail: tito@example.org\n',
      'notes.txt':
        '---\nname: Notes\nowner: true\nemail: notes@example.org\n---\n',
      'bia.md': '---\nname: Bia\nowner: true\nemail: bia\n---\n',
    })

    expect(await fixture.ok(ownerByEmail('ana@example.org'))).toBeNull()
    expect(await fixture.ok(ownerByEmail('tito@example.org'))).toBeNull()
    expect(await fixture.ok(ownerByEmail('notes@example.org'))).toBeNull()
    expect(await fixture.ok(ownerByEmail('bia'))).toBeNull()
    expect((await fixture.ok(ownerByEmail('bruno@example.org')))?.person).toBe(
      'bruno',
    )
  })

  test('finds a Pessoa by her slug only while her e-mail is hers alone', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(personByLoginSlug('iara'))).toMatchObject({
      person: 'iara',
      email: 'iara@example.org',
    })
    expect(await fixture.ok(personByLoginSlug('lopo'))).toBeNull()
    expect(await fixture.ok(personByLoginSlug('ninguem'))).toBeNull()
    expect(await fixture.ok(personByLoginSlug('../people/iara'))).toBeNull()
    expect(await fixture.ok(personByLoginSlug(''))).toBeNull()
  })

  test.skipIf(onSqlite)('finds no one without filmes-dados', async () => {
    const fixture = useFixture()

    expect(
      await fixture.ok(ownerByEmail('bruno@example.org'), {
        FILMES_DADOS: join(fixture.root, 'nowhere'),
      }),
    ).toBeNull()
  })
})
