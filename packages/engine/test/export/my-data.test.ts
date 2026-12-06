// "Baixar meus dados" (#605, map #459, LGPD art. 18): a ZIP of everything a
// Conta can call hers, from the registry of path prefixes per kind. Never
// another Conta's documents, never a token or the Google `sub`.

import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  exportMyData,
  personCreate,
  recommendSession,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { unzipStored } from '../imports/zip.ts'

const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

/** A new Conta, her own Pessoa, one Pessoa she keeps and their Session. */
const signUpWith = async (
  fixture: Fixture,
  sub: string,
  name: string,
  kept: string,
) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${name.toLowerCase()}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const person = result.login.person
  const as: RunOptions = { account: result.account, owner: person }
  await fixture.ok(personCreate({ name: kept, author: AUTHOR }), {}, as)
  const opened = await fixture.ok(
    recommendSession({ attendees: [person, kept.toLowerCase()], count: 3 }),
    {},
    as,
  )
  return { account: result.account, person, session: opened.session.id }
}

const zipOf = async (fixture: Fixture, account: string) => {
  const result = await fixture.ok(exportMyData({ account }))
  return { result, members: unzipStored(result.content) }
}

describe('exportMyData', () => {
  test('her ZIP has her Pessoas, Session and diary, nothing of another Conta and no token', async () => {
    const fixture = useFixture()
    const ana = await signUpWith(fixture, 'google-sub-ana-7f3c', 'Ana', 'Caio')
    const beto = await signUpWith(
      fixture,
      'google-sub-beto-91aa',
      'Beto',
      'Duda',
    )
    fixture.docs.write('diary/ana/2026-11-20-tt0000001.md', 'entrada da Ana\n')
    fixture.docs.write('diary/beto/2026-11-20-tt0000001.md', 'do Beto\n')
    fixture.docs.write('imports/ana/letterboxd-x.zip', 'zip da Ana')
    fixture.docs.write('imports/beto/letterboxd-y.zip', 'zip do Beto')

    const { result, members } = await zipOf(fixture, ana.account)

    expect(result.fileName).toBe('filmes-meus-dados-2026-11-20.zip')
    expect([...members.keys()].sort()).toEqual([
      'LEIAME.txt',
      'account.json',
      'diary/ana/2026-11-20-tt0000001.md',
      'imports/ana/letterboxd-x.zip',
      'manifest.json',
      'people/ana.md',
      'people/caio.md',
      `sessions/${ana.session}.md`,
    ])
    expect(members.get('diary/ana/2026-11-20-tt0000001.md')?.toString()).toBe(
      'entrada da Ana\n',
    )
    const everything = [...members.values()].map(String).join('\n')
    for (const absent of [
      'google-sub-ana-7f3c',
      'google-sub-beto-91aa',
      'beto@example.org',
      beto.session,
      'do Beto',
    ])
      expect(everything).not.toContain(absent)

    const account = JSON.parse(String(members.get('account.json')))
    expect(account).toEqual({
      id: ana.account,
      email: 'ana@example.org',
      createdOn: '2026-11-20',
      access: [
        { person: 'ana', role: 'self' },
        { person: 'caio', role: 'keeper' },
      ],
    })
    const manifest = JSON.parse(String(members.get('manifest.json'))) as {
      version: number
      files: unknown[]
    }
    expect(manifest.version).toBe(1)
    expect(manifest.files).toContainEqual({
      path: 'people/caio.md',
      kind: 'people',
    })
    expect(String(members.get('LEIAME.txt'))).toContain('account.json')
  })

  test('a Pessoa another Conta also keeps stays out', async () => {
    const fixture = useFixture()
    const ana = await signUpWith(fixture, 'sub-ana', 'Ana', 'Caio')
    const beto = await signUpWith(fixture, 'sub-beto', 'Beto', 'Duda')
    // users.sqlite as the engine names it on either store.
    const db = new DatabaseSync(
      fixture.vars.FILMES_USERS_DB ?? join(fixture.root, 'filmes-users.sqlite'),
    )
    db.prepare("INSERT INTO person_access VALUES ('caio', ?, 'keeper')").run(
      beto.account,
    )
    db.close()

    const { members } = await zipOf(fixture, ana.account)

    expect(members.has('people/ana.md')).toBe(true)
    expect(members.has('people/caio.md')).toBe(false)
  })

  test('her Comentários públicos go by author, wherever they are filed', async () => {
    const fixture = useFixture()
    const ana = await signUpWith(fixture, 'sub-ana', 'Ana', 'Caio')
    await signUpWith(fixture, 'sub-beto', 'Beto', 'Duda')
    const comment = (author: string) =>
      `---\nauthor: ${author}\nwritten: 2026-11-20\n---\ntexto de ${author}\n`
    fixture.docs.write(
      'comments/diary/2026-11-19-1/2026-11-20-1.md',
      comment('ana'),
    )
    fixture.docs.write(
      'comments/diary/2026-11-19-2/2026-11-20-2.md',
      comment('beto'),
    )

    const { members } = await zipOf(fixture, ana.account)

    expect(members.has('comments/diary/2026-11-19-1/2026-11-20-1.md')).toBe(
      true,
    )
    expect(members.has('comments/diary/2026-11-19-2/2026-11-20-2.md')).toBe(
      false,
    )
    expect(String(members.get('LEIAME.txt'))).toContain('Comentários públicos')
  })

  test('a Conta users.sqlite lacks is refused', async () => {
    const fixture = useFixture()
    await signUpWith(fixture, 'sub-ana', 'Ana', 'Caio')

    const outcome = await fixture.run(exportMyData({ account: 'nenhuma' }))

    expect(outcome.exitCode).toBe(2)
  })
})
