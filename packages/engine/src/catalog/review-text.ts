// What a stranger wrote (#3833), as marked text the screens draw: no HTML and no image, links to http(s) alone, and
// each `[spoiler]` marked on what it covers. Trakt's comments are Markdown with those tags
// (developer.trakt.tv/docs/about-comments).
//
// A spoiler's two ends become one character each before the Markdown is read. Every character of the text then goes
// through `Reader.say` or `Reader.skip`, in order, and both follow those ends: one inside what is dropped (an image,
// a link's address) still opens or closes. One never closed goes on to the end of the text.

/** A stretch of text with one look. */
export interface ReviewRun {
  readonly text: string
  readonly strong?: true
  readonly em?: true
  /** An http(s) address. */
  readonly href?: string
  /** The spoiler it is in, counted from 1: closed until she opens it. */
  readonly spoiler?: number
}

export interface ReviewBlock {
  readonly kind: 'text' | 'heading' | 'quote' | 'item'
  readonly runs: readonly ReviewRun[]
}

type Look = Pick<ReviewRun, 'strong' | 'em' | 'href'>

/** The most of a text that is read; Trakt's longest have some 5,000. */
const LONGEST = 20_000

const OPENS = '\uE000'
const CLOSES = '\uE001'

/** Control characters, the ones that turn the text around, and the two
 * that stand for a spoiler's ends. */
const UNSEEN =
  /(?![\n\t])[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069\uE000\uE001]/gu

const TAG = /<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/gi
const IMAGE = /!\[[^\][\n]{0,500}\]\([^()\n]{0,2000}\)/g

const endsOf = (text: string) => text.replace(/[^\uE000\uE001]/g, '')

const cleaned = (text: string) =>
  text
    .slice(0, LONGEST)
    .replace(/\r\n?/g, '\n')
    .replace(UNSEEN, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(TAG, '')
    .replace(/\[\s{0,9}spoilers?\s{0,9}\]/gi, OPENS)
    .replace(/\[\s{0,9}\/\s{0,9}spoilers?\s{0,9}\]/gi, CLOSES)
    .replace(IMAGE, endsOf)

/** The address, when it is a plain http(s) one: a name before the host
 * (`https://trakt.tv@elsewhere`) reads as another site. */
function httpAddress(written: string): string | undefined {
  if (!/^https?:\/\//i.test(written) || !URL.canParse(written)) return undefined
  const { href, username, password } = new URL(written)
  return username || password ? undefined : href
}

/** An address may have one pair of parentheses, as Wikipedia's do. */
const LINK =
  /\[([^\][\n]{0,1000})\]\(((?:[^\s()]|\([^\s()]{0,500}\)){0,2000})[^()\n]{0,500}\)/y
const CODE = /(`{1,3})([^`\n]{1,1000})\1/y
/** Emphasis: what each mark opens and closes, on one paragraph. */
const EMPHASIS: ReadonlyArray<readonly [RegExp, Look]> = [
  [/\*\*(?=\S)([^]{1,2000}?)(?<=\S)\*\*(?!\*)/y, { strong: true }],
  [/__(?=\S)([^]{1,2000}?)(?<=\S)__(?![\p{L}\p{N}_])/uy, { strong: true }],
  [/\*(?![\s*])([^]{1,2000}?)(?<![\s*])\*(?!\*)/y, { em: true }],
  [/_(?![\s_])([^]{1,2000}?)(?<![\s_])_(?![\p{L}\p{N}_])/uy, { em: true }],
]
const DEEPEST = 6

const at = (pattern: RegExp, text: string, index: number) => {
  pattern.lastIndex = index
  return pattern.exec(text)
}

const sameLook = (a: ReviewRun, b: ReviewRun) =>
  a.strong === b.strong &&
  a.em === b.em &&
  a.href === b.href &&
  a.spoiler === b.spoiler

class Reader {
  private depth = 0
  private spoiler = 0
  private runs: ReviewRun[] = []

  /** Follows the spoiler's ends of what is not shown. */
  private skip(text: string) {
    for (const end of endsOf(text)) this.turn(end)
  }

  private turn(end: string) {
    if (end === CLOSES) this.depth = Math.max(0, this.depth - 1)
    else if (this.depth++ === 0) this.spoiler++
  }

  private say(text: string, look: Look) {
    for (const part of text.split(/([\uE000\uE001])/)) {
      if (part === OPENS || part === CLOSES) this.turn(part)
      else if (part) this.add(part, look)
    }
  }

  private add(text: string, look: Look) {
    const run: ReviewRun = {
      text,
      ...look,
      ...(this.depth > 0 && { spoiler: this.spoiler }),
    }
    const last = this.runs.at(-1)
    if (last && sameLook(last, run))
      this.runs[this.runs.length - 1] = { ...last, text: last.text + text }
    else this.runs.push(run)
  }

  private link(text: string, index: number, look: Look, deep: number) {
    const found = at(LINK, text, index)
    if (!found) return index
    const [whole, words = '', address = ''] = found
    const href = httpAddress(address.replace(/[\uE000\uE001]/g, ''))
    this.inline(words, href ? { ...look, href } : look, deep + 1)
    this.skip(whole.slice(words.length + 1))
    return index + whole.length
  }

  private emphasis(text: string, index: number, look: Look, deep: number) {
    // An underscore within a word is a letter of it.
    if (text[index] === '_' && /[\p{L}\p{N}]/u.test(text[index - 1] ?? ''))
      return index
    for (const [pattern, adds] of EMPHASIS) {
      const found = at(pattern, text, index)
      if (!found) continue
      this.inline(found[1] ?? '', { ...look, ...adds }, deep + 1)
      return index + found[0].length
    }
    return index
  }

  /** The end of the marked piece that starts at `index`, once read;
   * `index` when none does. */
  private marked(text: string, index: number, look: Look, deep: number) {
    if (text[index] === '[') return this.link(text, index, look, deep)
    if (text[index] !== '`') return this.emphasis(text, index, look, deep)
    const code = at(CODE, text, index)
    if (!code) return index
    this.say(code[2] ?? '', look)
    return index + code[0].length
  }

  private inline(text: string, look: Look, deep = 0) {
    if (deep > DEEPEST) return this.say(text, look)
    let said = 0
    let i = 0
    while (i < text.length) {
      const char = text[i] ?? ''
      if (char === '\\' && /[!-/:-@[-`{-~]/.test(text[i + 1] ?? '')) {
        // The mark after it is a plain character.
        this.say(text.slice(said, i), look)
        said = i + 1
        i += 2
        continue
      }
      if ('[`*_'.includes(char)) {
        this.say(text.slice(said, i), look)
        said = i
        const end = this.marked(text, i, look, deep)
        if (end > i) {
          said = end
          i = end
          continue
        }
      }
      i++
    }
    this.say(text.slice(said), look)
  }

  /** The runs of one block, without the space around them. */
  read(text: string): ReviewRun[] {
    this.runs = []
    this.inline(text, {})
    const { runs } = this
    while (runs.length && !runs[0]?.text.trim()) runs.shift()
    while (runs.length && !runs.at(-1)?.text.trim()) runs.pop()
    return runs.map((run, i) => {
      const start = i === 0 ? run.text.trimStart() : run.text
      return { ...run, text: i === runs.length - 1 ? start.trimEnd() : start }
    })
  }
}

type Kind = ReviewBlock['kind']

const KINDS: ReadonlyArray<readonly [Kind, RegExp]> = [
  ['heading', /^\s{0,3}#{1,6}\s+/],
  ['quote', /^\s{0,3}>\s?/],
  ['item', /^\s{0,9}[-*+•]\s+/],
]

/** A line drawn across, or the fence of a block of code. */
const RULE = /^\s{0,9}(?:-{3,}|\*{3,}|_{3,}|`{3,}\w*)\s*$/

/** Whether a line of `kind` goes on with a block of `last`. */
const goesOn = (last: Kind, kind: Kind | undefined) =>
  kind === undefined ? last !== 'heading' : kind === 'quote' && last === 'quote'

/** The lines of `text` as blocks: a blank line ends one, and so does a line
 * of another kind, a heading or an item. */
function linesOf(text: string) {
  const blocks: { kind: Kind; text: string }[] = []
  let open: { kind: Kind; text: string } | undefined
  for (const line of text.split('\n')) {
    if (!line.trim() || RULE.test(line)) {
      open = undefined
      continue
    }
    const [kind, mark] = KINDS.find(([, pattern]) => pattern.test(line)) ?? []
    const words = mark ? line.replace(mark, '') : line
    if (open && goesOn(open.kind, kind)) open.text += `\n${words}`
    else blocks.push((open = { kind: kind ?? 'text', text: words }))
  }
  return blocks
}

/** `text` as blocks of marked text; none when nothing is left to read. */
export function reviewBlocks(text: string): ReviewBlock[] {
  const reader = new Reader()
  return linesOf(cleaned(text)).flatMap(({ kind, text: written }) => {
    const runs = reader.read(written)
    return runs.length ? [{ kind, runs }] : []
  })
}

/** `name` on one line, without what is not seen; at most 60 letters. */
export const plainName = (name: string) =>
  name.replace(UNSEEN, '').replace(/\s+/g, ' ').trim().slice(0, 60)
