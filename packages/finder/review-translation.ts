import { excerpt } from './excerpt.ts'
import {
  reading,
  textInSight,
  type OutsideReviewView,
  type ReviewRunView,
} from './outside-reviews.ts'

// A review from outside in Portuguese (#3847), made on her device by what she already has there: the browser's own
// translator on the site or Android's system provider in the app. It knows plain text alone, so what the review marks is put back here. A spoiler goes to it
// apart from the text around it, and comes back under the same lock. As a fallback the phone can open Google Tradutor
// instead (`textToSend`), which shows the translation itself.

/** A text of the review in Portuguese; rejects when there is none. */
export type TranslateText = (text: string) => Promise<string>

/** What a translation is written in, for `lang`. */
const TRANSLATED = 'pt-BR'

/** A review worth translating: one that is not in Portuguese already. */
export const isForeign = ({ language }: Pick<OutsideReviewView, 'language'>) =>
  !/^pt\b/i.test(language)

/** Words no language has, so a translator leaves them as they are. */
const HIDDEN = ['Kxanor', 'Zyvolt', 'Qerrin', 'Wuxmar']

/** `words` whole, never inside a longer one. */
const whole = (words: string, flags = 'u') =>
  new RegExp(
    `(?<![\\p{L}\\d])${words.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&')}(?![\\p{L}\\d])`,
    flags,
  )

/** `text` translated, with the space and the marks around it as they were. */
async function plain(text: string, translate: TranslateText) {
  const [, before = '', words = '', after = ''] =
    /^([\s,.;:)]*)([^]*?)(\s*)$/.exec(text) ?? []
  return /\p{L}/u.test(words) ? before + (await translate(words)) + after : text
}

/** `plain`, asked once more with the names it lost hidden. When that loses
 * them too, the first answer reads better. */
async function withNames(
  text: string,
  names: readonly string[],
  translate: TranslateText,
) {
  const said = await plain(text, translate)
  const lost = names
    .filter((name) => whole(name).test(text) && !whole(name).test(said))
    .slice(0, HIDDEN.length)
    .map((name, i) => ({ name, hidden: HIDDEN[i] ?? '' }))
  if (!lost.length) return said
  const again = await plain(
    lost.reduce(
      (now, { name, hidden }) => now.replace(whole(name, 'gu'), hidden),
      text,
    ),
    translate,
  )
  return lost.every(({ hidden }) => again.includes(hidden))
    ? lost.reduce(
        (now, { name, hidden }) => now.replaceAll(hidden, () => name),
        again,
      )
    : said
}

/** A title of three letters or less ("It", "Her", "Up") is more often the
 * everyday word. */
const protectedNames = (names: readonly string[]) =>
  names.filter((name) => name.length > 3)

/** A text with no marks (#4419), with `names` left as they are written. */
export const translatedText = (
  text: string,
  names: readonly string[],
  translate: TranslateText,
) => withNames(text, protectedNames(names), translate)

/** `runs` with the look of `run` on `words`, where they are; a link whose
 * words are not there goes at the end. */
function marked(
  runs: readonly ReviewRunView[],
  run: ReviewRunView,
  words: string,
): ReviewRunView[] {
  for (const [i, { text, ...look }] of runs.entries()) {
    const found = Object.keys(look).length
      ? null
      : whole(words, 'iu').exec(text)
    if (!found) continue
    const end = found.index + found[0].length
    return [
      ...runs.slice(0, i),
      { text: text.slice(0, found.index) },
      { ...run, text: text.slice(found.index, end) },
      { text: text.slice(end) },
      ...runs.slice(i + 1),
    ].filter((part) => part.text)
  }
  return run.href ? [...runs, { ...run, text: ` ${words}` }] : [...runs]
}

/** Runs under one lock, or under none, translated as one text. */
async function stretch(
  runs: readonly ReviewRunView[],
  names: readonly string[],
  translate: TranslateText,
) {
  const spoiler = runs[0]?.spoiler
  const [said, ...looks] = await Promise.all([
    withNames(runs.map(({ text }) => text).join(''), names, translate),
    ...runs
      .filter(({ strong, em, href }) => strong || em || href)
      .map(async (run) => ({
        run,
        words: names.includes(run.text.trim())
          ? run.text.trim()
          : (await withNames(run.text, names, translate))
              .trim()
              .replace(/\.$/, ''),
      })),
  ])
  return looks
    .reduce<ReviewRunView[]>(
      (now, { run, words }) => marked(now, run, words),
      [{ text: said }],
    )
    .map((run) => (spoiler === undefined ? run : { ...run, spoiler }))
}

/** `runs` cut where a spoiler starts or ends. */
function stretches(runs: readonly ReviewRunView[]) {
  const cut: ReviewRunView[][] = []
  for (const run of runs) {
    const last = cut.at(-1)
    if (last && last[0]?.spoiler === run.spoiler) last.push(run)
    else cut.push([run])
  }
  return cut
}

/** `review` in Portuguese, closed where the original is. `names` are the
 * title's and its people's: they stay as they are written. */
export async function translatedReview(
  review: OutsideReviewView,
  names: readonly string[],
  translate: TranslateText,
): Promise<OutsideReviewView> {
  const kept = protectedNames(names)
  const blocks = await Promise.all(
    review.blocks.map(async ({ kind, runs }) => ({
      kind,
      runs: (
        await Promise.all(
          stretches(runs).map((part) => stretch(part, kept, translate)),
        )
      ).flat(),
    })),
  )
  return {
    ...review,
    language: TRANSLATED,
    blocks,
    // The presses are the original's: no start where it has one would skip a step.
    start: review.start === null ? null : excerpt(textInSight(blocks)),
  }
}

/** The most Google Tradutor takes at a time, by the help page of its site:
 * https://support.google.com/translate/answer/6142478. Its app states none. */
const LONGEST = 5000
const CUT = '\n\n[…]'

/** What another app gets of `review` after `taken` presses: its text, all of
 * it but the spoilers still closed. A longer one ends at a paragraph, with
 * "[…]". */
export function textToSend(review: OutsideReviewView, taken: number): string {
  const { next } = reading(review, taken)
  if (next === 'spoiler') return ''
  const text = next
    ? textInSight(review.blocks)
    : review.blocks
        .map(({ runs }) => runs.map((run) => run.text).join(''))
        .join('\n\n')
  if (text.length <= LONGEST) return text
  const end = text.lastIndexOf('\n\n', LONGEST - CUT.length)
  return end > 0 ? text.slice(0, end) + CUT : excerpt(text, LONGEST - 1)
}
