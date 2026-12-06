import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeEngine, type Engine } from '@filmes/engine'
import { afterAll, describe, expect, it, vi } from 'vite-plus/test'
import { accountsFromEngine } from './owners'
import { peopleDirectory } from './people-directory'

const engines: Engine[] = []
afterAll(() => Promise.all(engines.map((engine) => engine.dispose())))

/** The Donos the engine finds with `root` as filmes-dados. */
function ownersOver(root: string) {
  const engine = makeEngine({
    FILMES_CONFIG: join(import.meta.dirname, '../../../config'),
    FILMES_DADOS: root,
    FILMES_LOCAL: join(tmpdir(), 'filmes-no-local.toml'),
  })
  engines.push(engine)
  const people = peopleDirectory(engine)
  return { ownerByEmail: (email: string) => people.byEmail(email, true) }
}

function repo(folder: string, people: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'data-'))
  mkdirSync(join(root, folder))
  for (const [slug, text] of Object.entries(people))
    writeFileSync(
      join(root, folder, slug.includes('.') ? slug : `${slug}.md`),
      text,
    )
  return ownersOver(root)
}

describe('the Donos in filmes-dados', () => {
  it('reads the Pessoa files of people/', async () => {
    const owners = repo('people', {
      ygor: '---\nname: Ygor\nowner: true\nemail: Ygor@Example.org\nadmin: true\n---\nbody\n',
      ana: '---\nname: Ana\nowner: true\nemail: ana@example.org\n---\n',
    })
    expect(await owners.ownerByEmail(' ygor@example.ORG ')).toEqual({
      person: 'ygor',
      name: 'Ygor',
      email: 'ygor@example.org',
      admin: true,
    })
    expect(await owners.ownerByEmail('ana@example.org')).toMatchObject({
      person: 'ana',
      name: 'Ana',
      admin: false,
    })
  })

  it('reads no Portuguese folder: filmes-dados is English since the cutover', async () => {
    const owners = repo('pessoas', {
      ygor: '---\nnome: Ygor\ndono: true\nemail: ygor@example.org\n---\n',
    })
    expect(await owners.ownerByEmail('ygor@example.org')).toBeNull()
  })

  it('lets two Donos in, each with her own email', async () => {
    const owners = repo('people', {
      ygor: '---\nname: Ygor\nowner: true\nemail: ygor@example.org\n---\n',
      ana: '---\nname: Ana\nowner: true\nemail: ana@example.org\n---\n',
    })
    expect((await owners.ownerByEmail('ana@example.org'))?.person).toBe('ana')
    expect((await owners.ownerByEmail('ygor@example.org'))?.person).toBe('ygor')
  })
})

describe('the Donos in filmes-dados that do not count', () => {
  it('finds no one for an email two Donos share', async () => {
    const owners = repo('people', {
      a: '---\nname: A\nowner: true\nemail: same@example.org\n---\n',
      b: '---\nname: B\nowner: true\nemail: same@example.org\n---\n',
    })
    expect(await owners.ownerByEmail('same@example.org')).toBeNull()
  })

  it('skips files the engine refuses, and files not Markdown', async () => {
    const owners = repo('people', {
      plain: 'no frontmatter',
      open: '---\nname: Open\n',
      list: '---\n- a\n---\n',
      // No name: the engine refuses the file, so no one gets in by it.
      ana: '---\nowner: true\nemail: ana@example.org\n---\n',
      // An unknown key: the engine's Pessoa reader refuses it.
      teo: '---\nname: Teo\nowner: true\nemail: teo@example.org\nidade: 9\n---\n',
      rosa: '---\nname: Rosa\nowner: true\nemail: rosa@example.org\n---\n',
      'notes.txt':
        '---\nname: Notes\nowner: true\nemail: notes@example.org\n---\n',
    })
    expect(await owners.ownerByEmail('ana@example.org')).toBeNull()
    expect(await owners.ownerByEmail('notes@example.org')).toBeNull()
    expect((await owners.ownerByEmail('rosa@example.org'))?.name).toBe('Rosa')
  })

  it('needs an email with an @, and owner: true as YAML 1.1 reads it', async () => {
    const owners = repo('people', {
      ana: '---\nname: Ana\nowner: yes\nemail: ana@example.org\n---\n',
      bia: '---\nname: Bia\nowner: true\nemail: bia\n---\n',
      caio: '---\nname: Caio\nemail: caio@example.org\n---\n',
    })
    expect((await owners.ownerByEmail('ana@example.org'))?.person).toBe('ana')
    expect(await owners.ownerByEmail('bia')).toBeNull()
    expect(await owners.ownerByEmail('caio@example.org')).toBeNull()
  })

  it('finds no one when the data repo has no Pessoas folder', async () => {
    const root = mkdtempSync(join(tmpdir(), 'data-'))
    expect(await ownersOver(root).ownerByEmail('a@example.org')).toBeNull()
  })
})

describe('the accounts, when the engine cannot answer', () => {
  it('lets no one in and keeps no account (#497)', async () => {
    // users.sqlite cannot be opened, so every account question fails.
    const engine = makeEngine({
      FILMES_CONFIG: join(import.meta.dirname, '../../../config'),
      FILMES_DADOS: mkdtempSync(join(tmpdir(), 'data-')),
      FILMES_USERS_DB: join(tmpdir(), 'no-such-folder-497', 'users.sqlite'),
      FILMES_LOCAL: join(tmpdir(), 'filmes-no-local.toml'),
    })
    engines.push(engine)
    const accounts = accountsFromEngine(engine)
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(
        await accounts.signIn({ sub: 's', email: 'a@example.org', name: 'A' }),
      ).toBeNull()
      expect(await accounts.login('any')).toBeNull()
      expect(await accounts.idByEmail('a@example.org')).toBeNull()
      expect(error).toHaveBeenCalledWith(
        expect.stringMatching(/^engine: account: /),
      )
    } finally {
      error.mockRestore()
    }
  })
})
