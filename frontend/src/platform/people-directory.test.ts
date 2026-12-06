import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeEngine, type Engine } from '@filmes/engine'
import { afterAll, describe, expect, it } from 'vite-plus/test'
import { peopleDirectory } from './people-directory'

const engines: Engine[] = []
afterAll(() => Promise.all(engines.map((engine) => engine.dispose())))

describe('any Pessoa in filmes-dados, for Trakt (#295)', () => {
  const people = () => {
    const root = mkdtempSync(join(tmpdir(), 'data-'))
    mkdirSync(join(root, 'people'))
    for (const [slug, text] of Object.entries({
      ana: '---\nname: Ana\nowner: true\nemail: ana@example.org\n---\n',
      caio: '---\nname: Caio\nemail: Caio@example.org\n---\n',
      a: '---\nname: A\nemail: same@example.org\n---\n',
      b: '---\nname: B\nemail: same@example.org\n---\n',
      dora: '---\nname: Dora\n---\n',
    }))
      writeFileSync(join(root, 'people', `${slug}.md`), text)
    writeFileSync(
      join(root, 'segredo.md'),
      '---\nname: X\nemail: x@example.org\n---\n',
    )
    const engine = makeEngine({
      FILMES_CONFIG: join(import.meta.dirname, '../../../config'),
      FILMES_DADOS: root,
      FILMES_LOCAL: join(tmpdir(), 'filmes-no-local.toml'),
    })
    engines.push(engine)
    return peopleDirectory(engine)
  }

  it('finds a Pessoa who is not Dono by her email, but never makes her Dono', async () => {
    expect(await people().byEmail('caio@example.org')).toEqual({
      person: 'caio',
      name: 'Caio',
      email: 'caio@example.org',
      admin: false,
    })
    expect(await people().byEmail('caio@example.org', true)).toBeNull()
  })

  it('finds a Pessoa by her slug only when her email is hers alone', async () => {
    expect(await people().bySlug('caio')).toMatchObject({
      person: 'caio',
      email: 'caio@example.org',
    })
    expect(await people().bySlug('a')).toBeNull()
    expect(await people().bySlug('dora')).toBeNull()
    expect(await people().bySlug('ninguem')).toBeNull()
  })

  it('reads no file outside people/', async () => {
    expect(await people().bySlug('../segredo')).toBeNull()
    expect(await people().bySlug('')).toBeNull()
  })
})
