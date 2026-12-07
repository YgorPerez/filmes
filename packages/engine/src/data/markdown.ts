// Markdown with YAML frontmatter, the format of every filmes-dados file
// (`filmes/dados/markdown.py`). The frontmatter is what sits between the
// opening "---" line and the next "\n---"; the body is the rest, with its
// leading blank lines dropped.

import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { DataStore } from './DataStore.ts'
import {
  parseYaml,
  pyTruthy,
  stringifyYaml,
  YamlError,
  type YamlValue,
} from './yaml.ts'

export interface Markdown {
  /** `yaml.safe_load(...) or {}`: a falsy frontmatter is an empty mapping;
   * a list or a scalar stays what it is. */
  readonly frontmatter: YamlValue
  readonly body: string
}

/** Python's `read_text(encoding="utf-8")` after the strict decode: the
 * BOM kept, and "\r\n" and "\r" read as "\n". */
const newlines = (text: string): string => text.replace(/\r\n?/g, '\n')

/** The texts parsed last, by path (#1059): a Recomendação reads every
 * Session's file for the Satisfação, the Aposta's history and the Trocados
 * recentes, and the YAML of a few big files cost more than the rest of a
 * Quem já viu?. A path whose text is the same gives back what it gave
 * before; the frontmatter is read-only (`YamlMapping`), and whoever
 * changes a document copies it first, as `readSessionFile` does. At most
 * `PARSED_TEXT` characters of text are kept, the least recently used
 * leaving first. */
const parsed = new Map<
  string,
  { readonly text: string; readonly markdown: Markdown }
>()

/** How many characters of text `parsed` keeps. */
const PARSED_TEXT = 16_000_000

let parsedText = 0

const keepParsed = (path: string, text: string, markdown: Markdown) => {
  forgetParsed(path)
  if (text.length > PARSED_TEXT / 4) return
  parsed.set(path, { text, markdown })
  parsedText += text.length
  for (const [old, entry] of parsed) {
    if (parsedText <= PARSED_TEXT) break
    parsed.delete(old)
    parsedText -= entry.text.length
  }
}

const forgetParsed = (path: string) => {
  const entry = parsed.get(path)
  if (entry === undefined) return
  parsed.delete(path)
  parsedText -= entry.text.length
}

/** Frontmatter and body of a text, as `markdown.ler` splits them. `path`
 * only names the file in the errors. The same text at the same path is
 * parsed once (`parsed`). */
export const parseMarkdown = (
  path: string,
  text: string,
): Effect.Effect<Markdown, EngineError> =>
  Effect.suspend(() => {
    const known = parsed.get(path)
    if (known !== undefined && known.text === text) {
      // The most recently used goes last.
      parsed.delete(path)
      parsed.set(path, known)
      return Effect.succeed(known.markdown)
    }
    return Effect.tap(splitMarkdown(path, text), (markdown) =>
      Effect.sync(() => keepParsed(path, text, markdown)),
    )
  })

const splitMarkdown = (
  path: string,
  text: string,
): Effect.Effect<Markdown, EngineError> =>
  Effect.suspend(() => {
    if (!text.startsWith('---\n'))
      return Effect.succeed({ frontmatter: new Map(), body: text })
    const end = text.indexOf('\n---', 4)
    if (end === -1)
      return Effect.fail(
        engineError(
          'invalid_data',
          `${path}: frontmatter sem o '---' de fechamento`,
        ),
      )
    let frontmatter: YamlValue
    try {
      frontmatter = parseYaml(text.slice(4, end))
    } catch (error) {
      if (!(error instanceof YamlError)) throw error
      return Effect.fail(
        engineError(
          'invalid_data',
          `${path}: frontmatter inválido: ${error.message}`,
        ),
      )
    }
    return Effect.succeed({
      frontmatter: pyTruthy(frontmatter) ? frontmatter : new Map(),
      body: text.slice(end + 4).replace(/^\n+/, ''),
    })
  })

/** `markdown.ler`: the frontmatter and body of the document at `path`
 * (relative to filmes-dados), which must be there; the errors name its
 * file. */
export const readMarkdown = (
  path: string,
): Effect.Effect<Markdown, EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const file = yield* store.locate(path)
    const text = yield* store.read(path)
    if (text === null)
      return yield* engineError(
        'invalid_data',
        `${file}: arquivo não encontrado`,
      )
    return yield* parseMarkdown(file, newlines(text))
  })

/** The text `markdown.escrever` writes. */
export const formatMarkdown = (frontmatter: YamlValue, body = ''): string =>
  `---\n${stringifyYaml(frontmatter)}---\n${body}`

/** `markdown.escrever`: writes the document at `path` (relative to
 * filmes-dados). */
export const writeMarkdown = (
  path: string,
  frontmatter: YamlValue,
  body = '',
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.write(path, formatMarkdown(frontmatter, body)),
  )
