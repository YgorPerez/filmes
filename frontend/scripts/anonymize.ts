// The anonymization of `pnpm anon:copy` (#1005): a pulled users.sqlite and
// database turned into a copy where no Pessoa is who she was.
//
// - Who she is (`Identities`): every word of each Pessoa's name and slug,
//   her aliases, her e-mail and the usernames her imports carry (the
//   Letterboxd profile, a Trakt user) get a made-up word, the same one
//   everywhere: in paths (`people/<slug>.md`, `sessions/<date>-<slugs>.md`,
//   `diary/<slug>/...`), in every document, in the import files and in the
//   database's rows. A slug's words become the made-up slug, so the slugs
//   still name each other in Sessions, Seguir, Listas, Casas and the Diário.
//   Each e-mail becomes `dono-N@example.test` (a Dono's) or
//   `conta-N@example.test`, in an order of its own: the fake Google of the
//   e2e logs in as any of them. The words are drawn at random for each run
//   and live only in memory: nothing prints or writes the mapping.
// - What she wrote (`FreeText`): what she thought of a watch (the Diário's
//   Resenhas since #1744), the Comentários públicos,
//   the text of Declarados, Relatos and Vetos, the Listas' titles,
//   descriptions and notes, the request and the comments of a Session, a
//   Denúncia's reason: "Texto de teste N.", the same text for the same
//   words, so a Declarado still matches its Evidence in a Session. The few
//   texts the engine reads as a mark ("nunca mais", "já vi, mas reveria")
//   stay.
// - What opens something: the push subscriptions and the hashes of the
//   Stremio add-on (retired in #1818, its documents stay) go; `changes`, the claim links, the erasures and the Casas'
//   debrid keys, the Chaves do Finder and the Casas that may use them are
//   not copied;
//   auth.sqlite (logins, MCP grants, the Trakt tokens) is never pulled.
//
// After the copy, `leftovers` reads it all back (each ZIP's members too)
// and counts every original word or e-mail still there: the copy is only
// kept when there are none.

import { createHmac, randomBytes, randomInt } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  formatMarkdown,
  isMapping,
  isSequence,
  parseYaml,
  type StoredDocument,
  type YamlValue,
  Zip,
  zipStored,
} from '@filmes/engine'

const EMAIL =
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu

/** The domain of every e-mail of the copy. */
export const FAKE_DOMAIN = 'example.test'

/** Words that name no one: the joints of a name and the aliases every
 * family has. */
const COMMON = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'del',
  'della',
  'di',
  'du',
  'van',
  'von',
  'the',
  'and',
  'dono',
  'dona',
  'mãe',
  'mae',
  'pai',
  'casa',
  'tio',
  'tia',
  'avó',
  'avô',
  'filho',
  'filha',
  'amor',
  'bebê',
  'bebe',
  // Two letters that are words, or codes the documents use.
  'ao',
  'as',
  'os',
  'um',
  'no',
  'na',
  'se',
  'em',
  'pt',
  'en',
  'es',
  'fr',
  'it',
  'ja',
  'ko',
  'zh',
  'br',
  'us',
  'tt',
])

const fold = (word: string) => word.toLocaleLowerCase('pt-BR')

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')

/** A word worth replacing: two characters or more, a letter among them,
 * and not a common word. */
const qualifies = (word: string) =>
  word.length >= 2 && /\p{L}/u.test(word) && !COMMON.has(fold(word))

const CONSONANTS = 'bcdfglmnprstvz'
const VOWELS = 'aeiou'

/** A made-up word of three syllables, as `lomira`. */
const madeUpWord = () => {
  let word = ''
  for (let i = 0; i < 3; i++)
    word += `${CONSONANTS[randomInt(CONSONANTS.length)]}${VOWELS[randomInt(VOWELS.length)]}`
  return word
}

/** The fake in the shape of the match: `BRUNO`, `Bruno` or `bruno`. */
const shaped = (match: string, fake: string) => {
  if (match.length > 1 && match === match.toUpperCase() && /\p{L}/u.test(match))
    return fake.toUpperCase()
  const first = match[0] ?? ''
  return first !== first.toLowerCase()
    ? `${fake[0]?.toUpperCase() ?? ''}${fake.slice(1)}`
    : fake
}

/** Who the Pessoas are, and who they become. Collect first (`addName`,
 * `addWord`, `addEmail`), then `seal`, then `replace`. */
export class Identities {
  private readonly words = new Map<string, string>()
  private readonly emails = new Map<string, string>()
  private readonly ownerEmails = new Set<string>()
  private readonly key = randomBytes(32)
  private pattern: RegExp | null = null
  private others = 0

  /** Each word of a name, a slug or a username, and the whole of it. */
  addName(text: string) {
    const whole = text.trim()
    if (qualifies(whole) && !/\s/u.test(whole)) this.words.set(fold(whole), '')
    for (const word of whole.split(/[^\p{L}\p{N}]+/u))
      if (qualifies(word)) this.words.set(fold(word), '')
  }

  /** An e-mail; a Dono's becomes `dono-N`. */
  addEmail(email: string, owner = false) {
    const address = fold(email.trim())
    if (address === '' || address.endsWith(`@${FAKE_DOMAIN}`)) return
    this.emails.set(address, '')
    if (owner) this.ownerEmails.add(address)
    this.addName(address.slice(0, address.indexOf('@')))
  }

  /** Draws the made-up words and numbers the e-mails. */
  seal() {
    const taken = new Set(this.words.keys())
    // A made-up word that holds a real one ("zuzuze" holds "zuzu") would
    // give her away, so it is drawn again.
    const real = [...this.words.keys()].filter((word) => word.length >= 3)
    const reveals = (fake: string) => real.some((word) => fake.includes(word))
    for (const word of this.words.keys()) {
      let fake = madeUpWord()
      while (taken.has(fake) || reveals(fake)) fake = madeUpWord()
      taken.add(fake)
      this.words.set(word, fake)
    }
    const order = (address: string) =>
      createHmac('sha256', this.key).update(address).digest('hex')
    const sorted = [...this.emails.keys()].sort((a, b) =>
      order(a).localeCompare(order(b)),
    )
    let owners = 0
    let accounts = 0
    for (const address of sorted)
      this.emails.set(
        address,
        this.ownerEmails.has(address)
          ? `dono-${++owners}@${FAKE_DOMAIN}`
          : `conta-${++accounts}@${FAKE_DOMAIN}`,
      )
    const alternatives = [...this.words.keys()]
      .sort((a, b) => b.length - a.length)
      .map(escapeRegExp)
    this.pattern =
      alternatives.length === 0
        ? null
        : new RegExp(
            `(?<![\\p{L}\\p{N}])(?:${alternatives.join('|')})(?![\\p{L}\\p{N}])`,
            'giu',
          )
    return { owners, accounts }
  }

  /** The fake of an e-mail; one nobody had gets `email-N`. */
  email(address: string): string {
    const folded = fold(address)
    if (folded.endsWith(`@${FAKE_DOMAIN}`)) return address
    let fake = this.emails.get(folded)
    if (fake === undefined || fake === '') {
      fake = `email-${++this.others}@${FAKE_DOMAIN}`
      this.emails.set(folded, fake)
    }
    return fake
  }

  private readonly memo = new Map<string, string>()

  /** The text with every e-mail and every word of a Pessoa replaced. */
  replace(text: string): string {
    const known = this.memo.get(text)
    if (known !== undefined) return known
    let out = text.replace(EMAIL, (address) => this.email(address))
    if (this.pattern !== null)
      out = out.replace(this.pattern, (match) =>
        shaped(match, this.words.get(fold(match)) ?? match),
      )
    if (this.memo.size < 200_000) this.memo.set(text, out)
    return out
  }

  /** How many original words and e-mails the text still has. */
  leftovers(text: string): number {
    let count = 0
    for (const address of text.matchAll(EMAIL))
      if (!fold(address[0]).endsWith(`@${FAKE_DOMAIN}`)) count++
    if (this.pattern !== null)
      for (const _ of text.matchAll(this.pattern)) count++
    return count
  }
}

/** Texts the engine reads as a mark, kept as they are. */
const MARKS = new Set(['', 'nunca mais', 'já vi, mas reveria'])

/** What the Pessoas wrote, each text as "Texto de teste N.". */
export class FreeText {
  private readonly texts = new Map<string, string>()
  count = 0

  fake(text: string): string {
    if (MARKS.has(text.trim())) return text
    let fake = this.texts.get(text)
    if (fake === undefined) {
      fake = `Texto de teste ${++this.count}.`
      this.texts.set(text, fake)
    }
    return fake
  }
}

/** The fields whose text a Pessoa wrote, in every document. */
const FREE_KEYS = new Set([
  'request',
  'comment',
  'addition',
  'report',
  'review',
  'writeup',
  'description',
  'note',
  'notes',
  'reason',
  'bio',
  'text',
  'original',
  'device',
  'message',
])

/** And the ones only some kinds have: a Lista's title, a Casa's name. */
const FREE_KEYS_UNDER: Readonly<Record<string, readonly string[]>> = {
  lists: ['title'],
  households: ['name'],
}

/** The documents whose body is what she wrote: a Resenha, a Comentário
 * público, a Denúncia. */
const FREE_BODIES = ['diary/', 'comments/', 'moderation/flags/']

/** The documents that open something, which the copy leaves out. */
const DROPPED = ['push/', 'stremio/']

/** A Declarado's or Relato's text in her body, and an Evidence quoting
 * one. */
const STATEMENT_TEXT = / · "(.*)"((?: · editado [0-9]{4}-[0-9]{2}-[0-9]{2})?)$/u
const QUOTED = /(disse|segundo o Dono,) "([^"]*)"/gu
/** What she thought of a watch, on a `## Já vistos` line (#1742), where
 * the Diário's Resenhas went (#1744): a JSON string. */
const WATCH_TEXT = / · achou ("(?:[^"\\]|\\.)*")/u

export class Anonymizer {
  readonly identities: Identities
  readonly free: FreeText

  constructor(identities: Identities, free: FreeText) {
    this.identities = identities
    this.free = free
  }

  /** A string of a document or a row: quoted statements, then names. */
  text(value: string): string {
    return this.identities.replace(
      value.replace(
        QUOTED,
        (_, opening: string, said: string) =>
          `${opening} "${this.free.fake(said)}"`,
      ),
    )
  }

  /** A YAML or JSON value; `free` are the keys whose text she wrote. */
  private value(
    value: YamlValue,
    key: string | null,
    free: ReadonlySet<string>,
  ): YamlValue {
    if (typeof value === 'string')
      return key !== null && free.has(key)
        ? this.free.fake(value)
        : this.text(value)
    if (isSequence(value))
      return value.map((item) => this.value(item, key, free))
    if (isMapping(value))
      return new Map(
        [...value].map(([k, v]) => [
          this.identities.replace(k),
          this.value(v, k, free),
        ]),
      )
    return value
  }

  private json(
    value: unknown,
    key: string | null,
    free: ReadonlySet<string>,
  ): unknown {
    if (typeof value === 'string')
      return key !== null && free.has(key)
        ? this.free.fake(value)
        : this.text(value)
    if (Array.isArray(value))
      return value.map((item) => this.json(item, key, free))
    if (value !== null && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [
          this.identities.replace(k),
          this.json(v, k, free),
        ]),
      )
    return value
  }

  private markdown(path: string, text: string, free: ReadonlySet<string>) {
    const body = (rest: string) => {
      if (FREE_BODIES.some((prefix) => path.startsWith(prefix)))
        return rest.trim() === '' ? rest : `${this.free.fake(rest.trim())}\n`
      const lines = path.startsWith('people/')
        ? rest
            .split('\n')
            .map((line) =>
              line
                .replace(
                  WATCH_TEXT,
                  (_, said: string) =>
                    ` · achou ${JSON.stringify(this.free.fake(JSON.parse(said) as string))}`,
                )
                .replace(
                  STATEMENT_TEXT,
                  (_, said: string, edited: string) =>
                    ` · "${this.free.fake(said)}"${edited}`,
                ),
            )
            .join('\n')
        : rest
      return this.text(lines)
    }
    const normal = text.replace(/\r\n?/gu, '\n')
    const end = normal.indexOf('\n---', 4)
    if (!normal.startsWith('---\n') || end === -1) return body(normal)
    let front = parseYaml(normal.slice(4, end))
    if (
      path.startsWith('households/') &&
      isMapping(front) &&
      front.has('household_login')
    ) {
      const safe = new Map(front)
      safe.delete('household_login')
      front = safe
    }
    return formatMarkdown(
      this.value(front, null, free),
      body(normal.slice(end + 4).replace(/^\n+/u, '')),
    )
  }

  /** The document as the copy keeps it, or null when it goes. */
  document(document: StoredDocument): StoredDocument | null {
    const { path } = document
    if (DROPPED.some((prefix) => path.startsWith(prefix))) return null
    const newPath = this.identities.replace(path)
    if (path.startsWith('imports/'))
      return { path: newPath, body: this.importFile(path, document.body) }
    const free = new Set([
      ...FREE_KEYS,
      ...(FREE_KEYS_UNDER[path.slice(0, path.indexOf('/'))] ?? []),
    ])
    const text = new TextDecoder().decode(document.body)
    const out = path.endsWith('.md')
      ? this.markdown(path, text, free)
      : path.endsWith('.json')
        ? `${JSON.stringify(this.json(JSON.parse(text), null, free), null, 2)}\n`
        : this.text(text)
    return { path: newPath, body: new TextEncoder().encode(out) }
  }

  /** An import's original file: a ZIP member by member, a CSV by its
   * columns, a JSON by its keys, anything else as text. */
  importFile(name: string, body: Uint8Array): Uint8Array {
    if (isZip(body)) {
      const zip = new Zip(Buffer.from(body))
      return zipStored(
        zip.members().map((member) => ({
          name: this.identities.replace(member.name),
          content: this.importFile(member.name, member.read()),
        })),
      )
    }
    const text = new TextDecoder().decode(body)
    const lower = name.toLowerCase()
    if (lower.endsWith('.csv')) return encode(this.csv(text))
    if (lower.endsWith('.json'))
      try {
        return encode(
          JSON.stringify(this.json(JSON.parse(text), null, IMPORT_FREE_KEYS)),
        )
      } catch {
        return encode(this.text(text))
      }
    if (/\.(xml|rss|html?)$/u.test(lower))
      return encode(
        this.text(
          text.replace(
            /<description>[\s\S]*?<\/description>/gu,
            '<description></description>',
          ),
        ),
      )
    return encode(this.text(text))
  }

  private csv(text: string): string {
    const bom = text.startsWith('﻿') ? '﻿' : ''
    const newline = text.includes('\r\n') ? '\r\n' : '\n'
    const rows = parseCsv(text.slice(bom.length))
    let header: string[] = []
    const out = rows.map((row) => {
      if (isHeader(row)) {
        header = row.map((cell) => cell.trim().toLowerCase())
        return row
      }
      return row.map((cell, i) => {
        const column = header[i] ?? ''
        if (BLANK_COLUMNS.has(column)) return ''
        if (FREE_COLUMNS.has(column))
          return cell === '' ? cell : this.free.fake(cell)
        return this.text(cell)
      })
    })
    return `${bom}${formatCsv(out, newline)}`
  }
}

const encode = (text: string) => new TextEncoder().encode(text)

const isZip = (body: Uint8Array) =>
  body.length > 4 &&
  body[0] === 0x50 &&
  body[1] === 0x4b &&
  body[2] === 0x03 &&
  body[3] === 0x04

/** The keys of an import's JSON whose text she wrote (a Trakt comment, a
 * list's description). */
const IMPORT_FREE_KEYS: ReadonlySet<string> = new Set([
  'comment',
  'comments',
  'notes',
  'note',
  'text',
  'description',
  'review',
  'bio',
  'about',
  'location',
  'website',
])

/** The columns of an import's CSV whose text she wrote. */
const FREE_COLUMNS: ReadonlySet<string> = new Set([
  'review',
  'comment',
  'comments',
  'content',
  'text',
  'description',
  'notes',
  'note',
])

/** And the ones that say where she lives or is online. */
const BLANK_COLUMNS: ReadonlySet<string> = new Set([
  'bio',
  'location',
  'website',
  'pronoun',
  'favorite films',
])

/** The columns that say who she is, collected as her words. */
const IDENTITY_COLUMNS =
  /^(user ?name|login|profile ?name|(first|last|given|family|full|display|nick) ?name|nickname)$/u

/** The keys of an import's JSON that say who she is. */
const IDENTITY_KEYS = new Set([
  'username',
  'user_name',
  'name',
  'slug',
  'login',
])

/** The headers the import formats use; a row with two of them is a
 * header. */
const HEADER_WORDS = new Set([
  'date',
  'name',
  'year',
  'letterboxd uri',
  'rating',
  'review',
  'tags',
  'description',
  'position',
  'url',
  'watched date',
  'rewatch',
  'const',
  'title',
  'username',
  'email address',
  'email',
  'given name',
  'family name',
  'profile name',
  'imdb id',
  'tmdb id',
])

const isHeader = (row: readonly string[]) =>
  row.filter((cell) => HEADER_WORDS.has(cell.trim().toLowerCase())).length >= 2

/** RFC 4180 rows: quoted cells may hold commas, quotes and newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

const formatCsv = (rows: readonly (readonly string[])[], newline: string) =>
  rows
    .map((row) =>
      row
        .map((cell) =>
          /[",\r\n]/u.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell,
        )
        .join(','),
    )
    .map((line) => `${line}${newline}`)
    .join('')

/** The usernames and names an import file carries: a CSV's identity
 * columns, a JSON user's fields, the profile in a Letterboxd or Trakt
 * address. */
export function collectImportIdentities(
  identities: Identities,
  name: string,
  body: Uint8Array,
) {
  if (isZip(body)) {
    for (const member of new Zip(Buffer.from(body)).members())
      collectImportIdentities(identities, member.name, member.read())
    return
  }
  const text = new TextDecoder().decode(body)
  for (const match of text.matchAll(
    /(?:letterboxd\.com|trakt\.tv\/users)\/([A-Za-z0-9_.-]+)/gu,
  ))
    if (!LETTERBOXD_PATHS.has(match[1] ?? ''))
      identities.addName(match[1] ?? '')
  for (const address of text.matchAll(EMAIL)) identities.addEmail(address[0])
  const lower = name.toLowerCase()
  if (lower.endsWith('.csv')) {
    let header: string[] = []
    for (const row of parseCsv(text)) {
      if (isHeader(row)) {
        header = row.map((cell) => cell.trim().toLowerCase())
        continue
      }
      row.forEach((cell, i) => {
        if (IDENTITY_COLUMNS.test(header[i] ?? '')) identities.addName(cell)
      })
    }
  } else if (lower.endsWith('.json'))
    try {
      collectJsonUsers(identities, JSON.parse(text), false)
    } catch {
      // Not JSON after all: the addresses above are all it gives.
    }
}

/** Letterboxd's own paths, which are no one's profile. */
const LETTERBOXD_PATHS = new Set([
  'film',
  'films',
  'list',
  'lists',
  'tag',
  'actor',
  'director',
])

/** A JSON object with a `username` is a user: her fields are her words. */
function collectJsonUsers(
  identities: Identities,
  value: unknown,
  user: boolean,
) {
  if (Array.isArray(value)) {
    for (const item of value) collectJsonUsers(identities, item, user)
    return
  }
  if (value === null || typeof value !== 'object') return
  const entries = Object.entries(value)
  const isUser = user || entries.some(([key]) => key === 'username')
  for (const [key, field] of entries) {
    if (isUser && IDENTITY_KEYS.has(key) && typeof field === 'string')
      identities.addName(field)
    collectJsonUsers(
      identities,
      field,
      key === 'user' || (isUser && key === 'ids'),
    )
  }
}

/** A Pessoa's document: her slug, name, aliases, e-mail and any username
 * her frontmatter keeps. */
export function collectPerson(
  identities: Identities,
  path: string,
  text: string,
) {
  const slug = path.slice('people/'.length, -'.md'.length)
  identities.addName(slug)
  const normal = text.replace(/\r\n?/gu, '\n')
  const end = normal.indexOf('\n---', 4)
  if (!normal.startsWith('---\n') || end === -1) return
  const front = parseYaml(normal.slice(4, end))
  if (!isMapping(front)) return
  const name = front.get('name')
  if (typeof name === 'string') identities.addName(name)
  const aliases = front.get('aliases')
  if (isSequence(aliases))
    for (const alias of aliases)
      if (typeof alias === 'string' && alias.length >= 4)
        identities.addName(alias)
  const email = front.get('email')
  if (typeof email === 'string')
    identities.addEmail(email, front.get('owner') === true)
  const users = (value: YamlValue, key: string | null) => {
    if (
      typeof value === 'string' &&
      key !== null &&
      /user|login|handle/u.test(key)
    )
      identities.addName(value)
    else if (isSequence(value)) for (const item of value) users(item, key)
    else if (isMapping(value)) for (const [k, v] of value) users(v, k)
  }
  users(front, null)
}

/** The tables of the database with a Pessoa's rows: a column that names
 * her or a Session, or one of the tables that are hers by name. */
const PERSON_COLUMNS = new Set([
  'pessoa',
  'person',
  'owner',
  'author',
  'follower',
  'followed',
  'sessao',
  'regra_pessoa',
  'dono',
  'reporter',
])
const PERSON_TABLES = new Set([
  'pessoas',
  'sessoes',
  'apelidos',
  'film_list_items',
])

/** The database's columns whose text she wrote. */
const FREE_COLUMNS_DB = new Set([
  'texto',
  'text',
  'writeup',
  'pedido',
  'description',
  'note',
])
const FREE_COLUMNS_BY_TABLE: Readonly<Record<string, readonly string[]>> = {
  film_lists: ['title'],
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`

/** The tables with a Pessoa's rows, and their columns. */
export function personTables(db: DatabaseSync) {
  const tables: { name: string; columns: string[]; rowid: boolean }[] = []
  for (const row of db
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()) {
    const name = String(row['name'])
    const sql = String(row['sql'] ?? '')
    if (/^CREATE VIRTUAL/iu.test(sql)) continue
    const columns = db
      .prepare('SELECT name FROM pragma_table_info(?)')
      .all(name)
      .map((c) => String(c['name']))
    if (PERSON_TABLES.has(name) || columns.some((c) => PERSON_COLUMNS.has(c)))
      tables.push({ name, columns, rowid: !/WITHOUT\s+ROWID/iu.test(sql) })
  }
  return tables
}

/** Every text of a Pessoa's rows, as the documents' are. Returns how many
 * rows changed. */
export function anonymizeDatabase(db: DatabaseSync, anonymizer: Anonymizer) {
  let changed = 0
  // A slug changes in its table and in the ones that point at it, one
  // table at a time.
  db.exec('PRAGMA foreign_keys = OFF')
  for (const table of personTables(db)) {
    const free = new Set([
      ...FREE_COLUMNS_DB,
      ...(FREE_COLUMNS_BY_TABLE[table.name] ?? []),
    ])
    const cell = (column: string, value: unknown) =>
      typeof value !== 'string'
        ? value
        : free.has(column) && value !== ''
          ? anonymizer.free.fake(value)
          : anonymizer.text(value)
    const columns = table.columns.map(quote).join(', ')
    db.exec('BEGIN IMMEDIATE')
    try {
      if (table.rowid) {
        const update = db.prepare(
          `UPDATE ${quote(table.name)} SET ${table.columns.map((c, i) => `${quote(c)} = ?${i + 1}`).join(', ')} WHERE rowid = ?${table.columns.length + 1}`,
        )
        const rows = db
          .prepare(
            `SELECT rowid AS "rowid:anon", ${columns} FROM ${quote(table.name)}`,
          )
          .all()
        for (const row of rows) {
          const before = table.columns.map((c) => row[c])
          const after = table.columns.map((c, i) => cell(c, before[i]))
          if (after.some((v, i) => v !== before[i])) {
            update.run(...(after as never[]), row['rowid:anon'] as never)
            changed++
          }
        }
      } else {
        const rows = db
          .prepare(`SELECT ${columns} FROM ${quote(table.name)}`)
          .all()
        db.exec(`DELETE FROM ${quote(table.name)}`)
        const insert = db.prepare(
          `INSERT INTO ${quote(table.name)} (${columns}) VALUES (${table.columns.map(() => '?').join(', ')})`,
        )
        for (const row of rows) {
          const after = table.columns.map((c) => cell(c, row[c]))
          if (after.some((v, i) => v !== row[table.columns[i] ?? ''])) changed++
          insert.run(...(after as never[]))
        }
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  return changed
}

/** How many original words or e-mails a document still has, a ZIP's
 * members read one by one. */
export function documentLeftovers(
  identities: Identities,
  path: string,
  body: Uint8Array,
): number {
  let count = identities.leftovers(path)
  if (isZip(body)) {
    for (const member of new Zip(Buffer.from(body)).members())
      count += documentLeftovers(identities, member.name, member.read())
    return count
  }
  return count + identities.leftovers(new TextDecoder().decode(body))
}

/** How many original words or e-mails the rows of a database still have:
 * every table of users.sqlite, or the Pessoas' tables of the derived
 * one. */
export function rowLeftovers(
  db: DatabaseSync,
  identities: Identities,
  tables: readonly string[],
): number {
  let count = 0
  for (const table of tables)
    for (const row of db.prepare(`SELECT * FROM ${quote(table)}`).iterate())
      for (const value of Object.values(row))
        if (typeof value === 'string') count += identities.leftovers(value)
  return count
}
