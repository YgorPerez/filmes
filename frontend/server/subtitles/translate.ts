// Translated subtitles (#1944, map #1932): when no subtitle exists in the
// profile's language, the server translates the best English one (matched
// by the file's hash first) with the Casa's DeepL key. Only the cue texts go
// to DeepL; the timings are the source's, copied as they are. The
// translation is kept like its source: for every Casa, or, from an
// OpenSubtitles.com file, only for the Casa it was made for (map #2650). It
// is marked "traduzida". When the Casa's month of DeepL runs out, the player gets the
// English one, which says when translation returns.
import { outsideFailed } from '../outside-failure'
import {
  findSubtitles,
  keepSubtitle,
  keptSubtitle,
  subtitleFile,
  subtitleOrNext,
  translationId,
  type Subtitle,
  type ForHousehold,
  type SubtitleQuery,
} from './index'
import { deeplTarget, deeplTranslate, deeplUsage, QuotaExceeded } from './deepl'

/** A subtitle as the players get it, a translation too. `note` goes beside
 * its label in the player. */
export type ListedSubtitle = Omit<Subtitle, 'match'> & {
  match: Subtitle['match'] | 'translated'
  note?: string
}

/** Why the list has no translation in it, when the player should say so. */
export type TranslationNote = {
  /** The Casa's DeepL month ran out. */
  quota: true
  /** `YYYY-MM-DD` when DeepL says when it renews; null when it does not. */
  returns: string | null
}

export type TranslatedSubtitles = {
  subtitles: ListedSubtitle[]
  translation?: TranslationNote
}

const SOURCE_LANGUAGE = 'en'
const TRANSLATED = 'traduzida'
/** What an English subtitle says beside its label, in a list for another
 * language. */
const ENGLISH = 'em inglês'
/** A Casa whose month ran out is asked again a day later when DeepL gave no
 * date: the month may renew any day. */
const RECHECK = 24 * 3600_000
/** How long a listed translation waits for its first download. */
const PENDING_AGE = 6 * 3600_000

/** The Casas whose DeepL month ran out, until when. In memory: a restart
 * asks DeepL's usage again. */
const exhausted = new Map<string, { until: number; returns: string | null }>()
/** The translations listed and not yet made, by id. */
const pending = new Map<string, { at: number; make: () => Promise<string> }>()
const making = new Map<string, Promise<string | null>>()

/** Forgets the Casas out of quota and the translations waiting: for tests. */
export function forgetTranslations() {
  exhausted.clear()
  pending.clear()
  making.clear()
}

const BREAK = /<br\s*\/?>/i

/** The cues of a WebVTT: each cue's text with its lines joined by `<br>`,
 * and a function that puts translated texts back under the same timings. */
export function cueTexts(vtt: string) {
  const blocks = vtt.replace(/\r\n?/g, '\n').split(/\n{2,}/)
  const texts: string[] = []
  const at = blocks.map((block) => {
    const lines = block.split('\n')
    const timing = lines.findIndex((line) => line.includes('-->'))
    if (timing < 0 || /^(NOTE|STYLE|REGION)\b/.test(lines[0]!)) return null
    const text = lines.slice(timing + 1).filter((line) => line.trim())
    if (!text.length) return null
    texts.push(text.join('<br>'))
    return { head: lines.slice(0, timing + 1), index: texts.length - 1 }
  })
  function rebuild(translated: readonly string[]) {
    const out = blocks.map((block, i) => {
      const cue = at[i]
      if (!cue) return block
      const lines = (translated[cue.index] ?? texts[cue.index]!)
        .split(BREAK)
        .map((line) => line.replace(/-->/g, '→').trim())
        .filter(Boolean)
      return [...cue.head, ...lines].join('\n')
    })
    return out.join('\n\n').replace(/\n*$/, '\n')
  }
  return { texts, rebuild }
}

/** The English file a translation starts from: the first that downloads,
 * hash matches first, or the one another source stood in with (#2653), whose
 * translation is its own. */
async function sourceOf(english: readonly Subtitle[], listedOnly: boolean) {
  for (const subtitle of english) {
    // A batch has already accounted for every provider search. A broken
    // download can only advance to another file in that same list.
    if (listedOnly) {
      const vtt = await subtitleFile(subtitle.id)
      if (vtt !== null) return { subtitle, vtt }
      continue
    }
    const found = await subtitleOrNext(subtitle.id)
    if (found) return { subtitle: found.standIn ?? subtitle, vtt: found.vtt }
  }
  return null
}

const returnsLabel = (returns: string | null) =>
  returns
    ? 'a tradução volta em ' +
      new Date(returns + 'T12:00:00Z').toLocaleDateString('pt-BR', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : 'a tradução volta no mês que vem'

function outOfQuota(
  household: string,
  english: readonly Subtitle[],
  returns: string | null,
  now: number,
): TranslatedSubtitles {
  const until = returns ? Date.parse(returns + 'T00:00:00Z') : now + RECHECK
  exhausted.set(household, { until, returns })
  const note = ENGLISH + '; ' + returnsLabel(returns)
  return {
    subtitles: english.map((s) => ({ ...s, note })),
    translation: { quota: true, returns },
  }
}

/** The translation of an English subtitle into `language`: its id comes
 * from the source's, so every Casa that gets that source finds the same
 * one, and a source kept per Casa gives a translation per Casa. */
function translatedOf(source: Subtitle, language: string): ListedSubtitle {
  const id = translationId(source.id, language)
  return {
    id,
    url: `/api/legendas/${id}.vtt`,
    language,
    match: 'translated',
    provider: 'DeepL',
    release: source.release,
    hearingImpaired: source.hearingImpaired,
    note: TRANSLATED,
  }
}

/** Whether the Casa's month still covers `size` characters; the list to
 * give instead when it does not, or when DeepL cannot say. */
async function quotaRefusal(
  secret: string,
  size: number,
  household: string,
  english: readonly Subtitle[],
  now: number,
): Promise<TranslatedSubtitles | null> {
  try {
    const usage = await deeplUsage(secret)
    return usage.left < size
      ? outOfQuota(household, english, usage.renews, now)
      : null
  } catch (error) {
    if (error instanceof QuotaExceeded)
      return outOfQuota(household, english, null, now)
    // DeepL cannot say (a bad key, DeepL down): English, without a promise.
    outsideFailed('deepl', 'usage', error)
    return { subtitles: english.map((s) => ({ ...s, note: ENGLISH })) }
  }
}

/** Lists a translation to make on its first download. */
function listTranslation(
  secret: string,
  household: string,
  language: string,
  target: string,
  source: { subtitle: Subtitle; vtt: string },
): ListedSubtitle {
  const { texts, rebuild } = cueTexts(source.vtt)
  const listed = translatedOf(source.subtitle, language)
  pending.set(listed.id, {
    at: Date.now(),
    make: async () => {
      try {
        return rebuild(await deeplTranslate(secret, texts, target))
      } catch (error) {
        if (error instanceof QuotaExceeded)
          exhausted.set(household, {
            until: Date.now() + RECHECK,
            returns: null,
          })
        throw error
      }
    },
  })
  return listed
}

/**
 * The subtitles in `language` for the file and, when there is none and the
 * Casa has a DeepL key (`key` is asked only then), a translation of the best
 * English one, listed before the English ones it came from. A translation
 * already made is offered to every Casa that gets its source. The translation itself is
 * made on its first download (`translatedFile`), so the list answers in the
 * players' few seconds.
 */
export async function subtitlesWithTranslation(
  query: SubtitleQuery,
  language: string,
  asker: ForHousehold,
  key: () => Promise<string | null>,
  now = Date.now(),
  own: readonly Subtitle[] = [],
  batch?: { subtitles: readonly Subtitle[] },
): Promise<TranslatedSubtitles> {
  const { household } = asker
  // A completed multilingual search already checked the requested language.
  // A failed provider must not get a second request through translation.
  const found = batch ? [] : await findSubtitles(query, language, asker)
  const target = deeplTarget(language)
  if (found.length || !target) return { subtitles: found }
  const english = batch
    ? batch.subtitles.filter((s) => s.language === SOURCE_LANGUAGE)
    : await findSubtitles(query, SOURCE_LANGUAGE, asker)
  // The file's own English track (#1945) is the first source, and the
  // player has it already: it is not listed.
  const sources = [...own, ...english]
  if (!sources.length) return { subtitles: [] }
  const inEnglish = english.map((s) => ({ ...s, note: ENGLISH }))
  const kept = sources
    .map((s) => translatedOf(s, language))
    .find((subtitle) => keptSubtitle(subtitle.id) !== null)
  if (kept) return { subtitles: [kept, ...inEnglish] }

  const secret = await key().catch(() => null)
  if (!secret) return { subtitles: [] }
  const out = exhausted.get(household)
  if (out && now < out.until)
    return outOfQuota(household, english, out.returns, now)
  const source = await sourceOf(sources, !!batch)
  if (!source) return { subtitles: [] }
  const size = cueTexts(source.vtt).texts.join('').length
  const refused = await quotaRefusal(secret, size, household, english, now)
  if (refused) return refused
  exhausted.delete(household)
  const listed = listTranslation(secret, household, language, target, source)
  return { subtitles: [listed, ...inEnglish] }
}

/** A translation's WebVTT: kept, or made now when it was listed and not yet
 * made (one DeepL run however many players ask at once); null otherwise. */
export async function translatedFile(id: string): Promise<string | null> {
  const kept = keptSubtitle(id)
  if (kept !== null) return kept
  const running = making.get(id)
  if (running) return running
  const job = pending.get(id)
  if (!job || Date.now() - job.at > PENDING_AGE) {
    pending.delete(id)
    return null
  }
  const run = job
    .make()
    .then((vtt) => {
      keepSubtitle(id, 'deepl', vtt)
      pending.delete(id)
      return vtt
    })
    .catch((error: unknown) => {
      outsideFailed('deepl', 'translate', error)
      return null
    })
    .finally(() => making.delete(id))
  making.set(id, run)
  return run
}
