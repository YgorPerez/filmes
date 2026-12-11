// `pnpm tag-labels` over a tiny database: `list` gives the genome tags and
// TMDB keywords the file lacks, `merge` adds what the subagents wrote,
// `check` passes once every tag has an entry.
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it } from 'vite-plus/test'
import { ROOT } from '../../packages/engine/test/fixture.ts'
import { runTagLabels } from './tag-labels.ts'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true })
})

function setUp(keywords = false) {
  const root = mkdtempSync(join(tmpdir(), 'filmes-tag-labels-test-'))
  folders.push(root)
  const config = join(root, 'config')
  cpSync(join(ROOT, 'config'), config, {
    recursive: true,
    filter: (path) => !path.endsWith('local.toml'),
  })
  writeFileSync(
    join(config, 'tag_labels.toml'),
    '["dark comedy"]\nlabel = "humor negro"\n',
  )
  const database = join(root, 'filmes.sqlite')
  const db = new DatabaseSync(database)
  db.exec(`
    CREATE TABLE genoma (filme_id TEXT, tag TEXT, relevancia REAL);
    INSERT INTO genoma VALUES
      ('tt1', 'dark comedy', 0.9), ('tt1', 'time travel', 0.8),
      ('tt2', 'time travel', 0.7), ('tt2', 'good', 0.95);
  `)
  if (keywords)
    db.exec(`
      CREATE TABLE palavras_chave_tmdb (filme_id TEXT, palavra_id INTEGER, palavra TEXT);
      INSERT INTO palavras_chave_tmdb VALUES
        ('tt3', 1, 'dark-comedy'), ('tt3', 2, 'heist'), ('tt4', 2, 'heist');
    `)
  db.close()
  const printed: string[] = []
  const run = (argv: string[]) =>
    runTagLabels({
      argv: [...argv, '--config', config],
      env: { FILMES_BANCO: database },
      print: (text) => printed.push(text),
    })
  return { root, config, run, printed }
}

it('lists the tags to label, merges the labels and then checks clean', async () => {
  const { root, config, run, printed } = setUp()

  expect(await run(['list'])).toBe(0)
  expect(JSON.parse(printed.at(-1)!)).toEqual(['good', 'time travel'])

  expect(await run(['check'])).toBe(1)
  expect(JSON.parse(printed.at(-1)!)).toEqual({
    tags: 3,
    missing: ['good', 'time travel'],
  })

  const batch = join(root, 'chunk001.jsonl')
  writeFileSync(
    batch,
    '{"tag": "time travel", "label": "viagem no tempo"}\n{"tag": "good", "hidden": true}\n',
  )
  expect(await run(['merge', batch])).toBe(0)
  expect(JSON.parse(printed.at(-1)!)).toEqual({ added: 2, invalid: [] })
  expect(readFileSync(join(config, 'tag_labels.toml'), 'utf8')).toMatch(
    /^# Rótulos em português[^[]*\n\n\["dark comedy"\]/,
  )
  expect(readFileSync(join(config, 'tag_labels.toml'), 'utf8')).toContain(
    [
      '["dark comedy"]',
      'label = "humor negro"',
      '',
      '[good]',
      'hidden = true',
      '',
      '["time travel"]',
      'label = "viagem no tempo"',
      '',
    ].join('\n'),
  )

  expect(await run(['check'])).toBe(0)
  expect(JSON.parse(printed.at(-1)!)).toEqual({ tags: 3, missing: [] })
})

it('covers the TMDB keywords, a keyword with the name of a labelled tag needing nothing', async () => {
  const { root, run, printed } = setUp(true)

  expect(await run(['list'])).toBe(0)
  expect(JSON.parse(printed.at(-1)!)).toEqual(['good', 'heist', 'time travel'])

  expect(await run(['check'])).toBe(1)
  expect(JSON.parse(printed.at(-1)!)).toEqual({
    tags: 4,
    missing: ['good', 'heist', 'time travel'],
  })

  const batch = join(root, 'chunk001.jsonl')
  writeFileSync(
    batch,
    [
      '{"tag": "time travel", "label": "viagem no tempo"}',
      '{"tag": "good", "hidden": true}',
      '{"tag": "heist", "label": "assalto"}',
    ].join('\n'),
  )
  expect(await run(['merge', batch])).toBe(0)
  expect(await run(['check'])).toBe(0)
  expect(JSON.parse(printed.at(-1)!)).toEqual({ tags: 4, missing: [] })
})

it('needs the exact spelling of a genome tag, which the Ficha técnica reads, while a keyword is covered by its name', async () => {
  const { config, run, printed } = setUp(true)
  writeFileSync(
    join(config, 'tag_labels.toml'),
    '["dark-comedy"]\nlabel = "humor negro"\n',
  )

  expect(await run(['list'])).toBe(0)

  // The keyword "dark-comedy" has its entry; the genome's "dark comedy"
  // still needs one of its own.
  expect(JSON.parse(printed.at(-1)!)).toEqual([
    'dark comedy',
    'good',
    'heist',
    'time travel',
  ])
})

it('refuses a line the rubric does not allow, and keeps an existing label', async () => {
  const { root, config, run, printed } = setUp()
  const batch = join(root, 'chunk001.jsonl')
  writeFileSync(
    batch,
    [
      '{"tag": "dark comedy", "label": "comédia sombria"}',
      '{"tag": "time travel", "label": "uma viagem muito longa no tempo"}',
      '{"tag": "good", "label": "bom", "hidden": true}',
      '{"tag": "nowhere", "label": "lugar nenhum"}',
      'not json',
    ].join('\n'),
  )

  expect(await run(['merge', batch])).toBe(1)

  expect(JSON.parse(printed.at(-1)!)).toEqual({
    added: 0,
    invalid: [
      'time travel: label com mais de 5 palavras',
      'good: precisa de label ou de hidden = true, um só',
      'nowhere: não é tag do genoma nem palavra-chave do TMDB',
      'linha 5: não é JSON',
    ],
  })
  expect(readFileSync(join(config, 'tag_labels.toml'), 'utf8')).toBe(
    '["dark comedy"]\nlabel = "humor negro"\n',
  )
})

it('says how to use it', async () => {
  const { run, printed } = setUp()

  expect(await run(['other'])).toBe(2)
  expect(printed.at(-1)).toMatch(/^Usage: pnpm tag-labels/)
})
