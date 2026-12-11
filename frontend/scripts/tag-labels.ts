// `pnpm tag-labels`: the pt-BR labels of `config/tag_labels.toml` (#560).
// No model runs here: Claude Code subagents write the labels with the
// rubric in `tag-labels-rubric.md`, as for the Tags do modelo (ADR 0009).
//
//   pnpm tag-labels list    the genome tags and TMDB keywords the file lacks (JSON)
//   pnpm tag-labels merge <chunk.jsonl>...   adds the subagents' lines
//   pnpm tag-labels check   exit 1 while a genome tag or a keyword has no entry
//
// The file covers every tag of the genome, not only the 5 own tags of the
// Candidatos a screen shows today, so a new dump or a longer list of own
// tags needs no new batch. It covers every TMDB keyword of a Candidato too
// (#1404, `palavras_chave_tmdb`): a database built without the dump of the
// TMDB extras has none, and the check passes over them. A genome tag needs
// an entry under its exact name, which the Ficha técnica reads; a keyword is
// covered by the search key of its name, as the tag vocabulary joins them:
// "feel good" needs nothing once "feel-good" has a label. Only tag names
// and labels go into git.

import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import {
  makeEngine,
  searchKey,
  tagLabelsPlan,
  type TagLabels,
} from '@filmes/engine'
import { REPO } from './db-build.ts'

const USAGE =
  'Usage: pnpm tag-labels list|check [--config <folder>]\n       pnpm tag-labels merge <chunk.jsonl>... [--config <folder>]'

/** Most words in a label (the rubric: 1 to 3, up to 5 for an award). */
const MAX_WORDS = 5

/** The comment at the top of the file, kept by every merge. */
const HEADER = `# Rótulos em português das tags do Tag Genome (#560): \`label\` é o que a tela
# mostra; \`hidden = true\`, a tag que nunca aparece. \`pnpm tag-labels\` lista
# o que falta e confere; a rubrica está em frontend/scripts/tag-labels-rubric.md.

`

type Entry = { readonly label: string } | { readonly hidden: true }

/** The names to label: every tag of the genome, and every TMDB keyword
 * whose name is no genome tag's, each keyword once by its search key, in
 * order. A database with no keyword table (built before #1403) has no
 * keywords. */
interface TagsToLabel {
  readonly genome: readonly string[]
  readonly keywords: readonly string[]
}

function tagsToLabel(database: string): TagsToLabel {
  const db = new DatabaseSync(database, { readOnly: true })
  try {
    const names = (sql: string) =>
      db
        .prepare(sql)
        .all()
        .map((row) => String(row['tag']))
    const genome = names('SELECT DISTINCT tag FROM genoma ORDER BY tag')
    const hasKeywords =
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE name = 'palavras_chave_tmdb'",
        )
        .get() !== undefined
    const keywords = hasKeywords
      ? names(
          'SELECT DISTINCT palavra AS tag FROM palavras_chave_tmdb ORDER BY palavra',
        )
      : []
    const seen = new Set(genome.map(searchKey))
    return {
      genome,
      keywords: keywords.filter((tag) => {
        const key = searchKey(tag)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      }),
    }
  } finally {
    db.close()
  }
}

function entries(labels: TagLabels): Map<string, Entry> {
  const all = new Map<string, Entry>()
  for (const [tag, label] of labels.labels) all.set(tag, { label })
  for (const tag of labels.hidden) all.set(tag, { hidden: true })
  return all
}

const key = (tag: string) =>
  /^[a-z0-9_-]+$/.test(tag) ? tag : JSON.stringify(tag)

/** The file, sorted by tag. */
function formatTagLabels(all: ReadonlyMap<string, Entry>): string {
  return (
    HEADER +
    [...all]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([tag, entry]) =>
        'label' in entry
          ? `[${key(tag)}]\nlabel = ${JSON.stringify(entry.label)}\n`
          : `[${key(tag)}]\nhidden = true\n`,
      )
      .join('\n')
  )
}

/** One subagent line as an entry, or why it is refused. */
function parseLine(
  line: string,
  number: number,
  tags: ReadonlySet<string>,
): { tag: string; entry: Entry } | string {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return `linha ${number}: não é JSON`
  }
  const { tag, label, hidden } = (value ?? {}) as Record<string, unknown>
  if (typeof tag !== 'string') return `linha ${number}: sem tag`
  if (!tags.has(tag))
    return `${tag}: não é tag do genoma nem palavra-chave do TMDB`
  const hasLabel = typeof label === 'string' && label.trim() !== ''
  if (
    hasLabel === (hidden === true) ||
    (hidden !== undefined && hidden !== true)
  )
    return `${tag}: precisa de label ou de hidden = true, um só`
  if (!hasLabel) return { tag, entry: { hidden: true } }
  const text = (label as string).trim()
  if (text.split(/\s+/).length > MAX_WORDS)
    return `${tag}: label com mais de ${MAX_WORDS} palavras`
  return { tag, entry: { label: text } }
}

/** Adds the chunks' lines the file lacks; any refused line adds nothing. */
function merge(
  files: readonly string[],
  file: string,
  all: Map<string, Entry>,
  tags: ReadonlySet<string>,
): { added: number; invalid: string[] } {
  const invalid: string[] = []
  const found: Array<{ tag: string; entry: Entry }> = []
  for (const chunk of files)
    readFileSync(chunk, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        if (line.trim() === '') return
        const parsed = parseLine(line, index + 1, tags)
        if (typeof parsed === 'string') invalid.push(parsed)
        else if (!all.has(parsed.tag)) found.push(parsed)
      })
  if (invalid.length > 0) return { added: 0, invalid }
  for (const { tag, entry } of found) all.set(tag, entry)
  writeFileSync(file, formatTagLabels(all))
  return { added: found.length, invalid }
}

/** `list`, `check` or `merge` over the genome's tags and the labels the
 * config has; returns the exit code. */
function runCommand(
  command: string | undefined,
  files: readonly string[],
  {
    tags,
    all,
    file,
    print,
  }: {
    tags: TagsToLabel
    all: ReturnType<typeof entries>
    file: string
    print: (text: string) => void
  },
): number {
  const covered = new Set([...all.keys()].map(searchKey))
  const missing = [
    ...tags.genome.filter((tag) => !all.has(tag)),
    ...tags.keywords.filter((tag) => !covered.has(searchKey(tag))),
  ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const names = [...tags.genome, ...tags.keywords]
  if (command === 'list') {
    print(JSON.stringify(missing))
    return 0
  }
  if (command === 'check') {
    print(JSON.stringify({ tags: names.length, missing }))
    return missing.length > 0 ? 1 : 0
  }
  const merged = merge(files, file, all, new Set(names))
  print(JSON.stringify(merged))
  return merged.invalid.length > 0 ? 1 : 0
}

/** Runs the command `argv` names; returns the exit code. */
export async function runTagLabels({
  argv,
  env,
  print,
}: {
  argv: readonly string[]
  env: Record<string, string | undefined>
  print: (text: string) => void
}): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: false,
    options: { config: { type: 'string' } },
  })
  const [command, ...files] = positionals
  if (
    !['list', 'check', 'merge'].includes(command ?? '') ||
    (command === 'merge') !== files.length > 0
  ) {
    print(USAGE)
    return 2
  }
  const config = resolve(
    typeof values.config === 'string' ? values.config : join(REPO, 'config'),
  )
  const engine = makeEngine({ ...env, FILMES_CONFIG: config })
  try {
    const outcome = await engine.run(tagLabelsPlan)
    if (outcome.exitCode !== 0) {
      print(JSON.stringify(outcome.output))
      return outcome.exitCode
    }
    const { labels, database } = outcome.output
    if (database === undefined) {
      print('Usage: set FILMES_BANCO or [paths] database in local.toml')
      return 2
    }
    return runCommand(command, files, {
      tags: tagsToLabel(database),
      all: entries(labels),
      file: join(config, 'tag_labels.toml'),
      print,
    })
  } finally {
    await engine.dispose()
  }
}

if (import.meta.main)
  process.exitCode = await runTagLabels({
    argv: process.argv.slice(2),
    env: process.env,
    print: (text) => console.log(text),
  })
