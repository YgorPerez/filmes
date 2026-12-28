import { reportFailure } from './failure-report'
import type { OutsideReviewView } from './outside-reviews'
import {
  isForeign,
  translatedReview,
  type TranslateText,
} from './review-translation'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'

// The browser's own Translator API (#3847), https://developer.chrome.com/docs/ai/translator-api: it translates on her
// device, with a model the browser downloads the first time. What the browser says it can do is the only question
// here, never which browser it is.

type Pair = {
  readonly sourceLanguage: string
  readonly targetLanguage: string
}

/** What the Finder uses of the browser's `Translator`. */
export type BrowserTranslator = {
  /** `unavailable` when it cannot do the pair. */
  availability: (pair: Pair) => Promise<string>
  /** Only on a press of hers when the model is still to come. */
  create: (options: Pair & { readonly signal: AbortSignal }) => Promise<{
    translate: (text: string) => Promise<string>
    destroy: () => void
  }>
}

const pairOf = (language: string): Pair => ({
  sourceLanguage: language,
  targetLanguage: 'pt-BR',
})

/** A download that stands still is given up after this long. */
const PATIENCE = 5 * 60_000

async function canTranslate(
  translator: BrowserTranslator | null,
  language: string,
) {
  if (!translator || !isForeign({ language })) return false
  try {
    const status = await translator.availability(pairOf(language))
    if (status === 'available') return 'ready'
    return status === 'downloadable' || status === 'downloading'
      ? 'download'
      : false
  } catch {
    // Only a language it does not know, or a page that may not ask: either
    // way there is nothing to offer, and nothing of the Finder's failed.
    return false
  }
}

async function translate<T>(
  translator: BrowserTranslator,
  language: string,
  work: (translate: TranslateText) => Promise<T>,
  signal: AbortSignal,
) {
  try {
    const made = await translator.create({ ...pairOf(language), signal })
    try {
      if (signal.aborted) return undefined
      return await work((text) => made.translate(text))
    } finally {
      made.destroy()
    }
  } catch {
    // A provider error can include the text it received.
    if (!signal.aborted)
      reportFailure({ operation: 'page', code: 'translation_provider' })
    return undefined
  }
}

/** What is known of the translation of one text. */
export type Translated<T> = {
  /** The original. What is kept of another one says nothing of it. */
  readonly of: T
  /** What her device can do with it, once it said. */
  readonly offered?: 'ready' | 'download' | false
  readonly step?: 'making' | 'failed' | undefined
  /** She pressed for it. */
  readonly asked?: boolean
  readonly made?: T
  /** She reads the original all the same. */
  readonly original?: boolean
}

/** `now` with a change to what is known of the same text. */
export const translatedAfter = <T>(
  now: Translated<T> | undefined,
  change: Translated<T>,
): Translated<T> => (now?.of === change.of ? { ...now, ...change } : change)

/** Where that is kept, and what changes it, which stays the same function
 * while the place is the same. */
export type TranslationPlace<T> = readonly [
  Translated<T> | undefined,
  (change: Translated<T>) => void,
]

/** In the component itself. */
export function useOwnTranslation<T>(): TranslationPlace<T> {
  const [kept, set] = useState<Translated<T>>()
  return [
    kept,
    useCallback((change) => set((now) => translatedAfter(now, change)), []),
  ]
}

/** One text in Portuguese, from the check of its language to the original and
 * back. It starts on a press or, when `automatic`, by itself, and then only
 * with the language installed. What is no longer `active`, or gave its place
 * to another text, is cancelled. */
export function useTranslated<T>({
  source,
  language,
  work,
  translator,
  place: [kept, keep],
  automatic = false,
  active = true,
}: {
  source: T
  language: string
  work: (translate: TranslateText) => Promise<T>
  translator: BrowserTranslator | null
  place: TranslationPlace<T>
  automatic?: boolean
  active?: boolean
}) {
  const current = useRef<AbortController | null>(null)
  const now = kept?.of === source ? kept : undefined
  const begin = (asked: boolean) => {
    if (!translator || current.current) return
    keep({ of: source, step: 'making', asked })
    const request = new AbortController()
    current.current = request
    const timer = setTimeout(() => {
      current.current = null
      request.abort()
      keep({ of: source, step: 'failed' })
      reportFailure({ operation: 'page', code: 'translation_timeout' })
    }, PATIENCE)
    request.signal.addEventListener('abort', () => clearTimeout(timer))
    void translate(translator, language, work, request.signal).then((made) => {
      clearTimeout(timer)
      if (request.signal.aborted) return
      current.current = null
      keep(
        made === undefined
          ? { of: source, step: 'failed' }
          : { of: source, step: undefined, made },
      )
    })
  }
  const checked = useEffectEvent((offered: 'ready' | 'download' | false) => {
    keep({ of: source, offered })
    if (automatic && offered === 'ready' && !now?.step && !now?.made)
      begin(false)
  })
  useEffect(() => {
    if (!active) return
    const check = new AbortController()
    void canTranslate(translator, language).then((can) => {
      if (!check.signal.aborted) checked(can)
    })
    return () => {
      check.abort()
      if (!current.current) return
      current.current.abort()
      current.current = null
      keep({ of: source, step: undefined, asked: false })
    }
  }, [translator, language, source, active, keep])
  if (now?.made !== undefined)
    return {
      download: false,
      shown: now.original ? source : now.made,
      said: now.original ? undefined : ('made' as const),
      turn: now.original ? ('again' as const) : ('original' as const),
      press: () => keep({ of: source, original: !now.original }),
      stuck: false,
    }
  // It starts by itself: there is nothing to press, or to say, until it fails.
  const alone =
    automatic && now?.offered === 'ready' && now.step !== 'failed' && !now.asked
  return {
    download: now?.offered === 'download',
    shown: source,
    said: alone ? undefined : now?.step,
    turn: now?.offered && !alone ? ('make' as const) : undefined,
    press: () => begin(true),
    /** Her device cannot do it, or it failed. */
    stuck: now?.offered === false || now?.step === 'failed',
  }
}

/** The review as she reads it now, and what the page says and offers of its
 * translation: by its key in `TITLE_PAGE.outside.translation`. */
export const useTranslation = (
  review: OutsideReviewView,
  names: readonly string[],
  translator: BrowserTranslator | null,
) =>
  useTranslated<OutsideReviewView>({
    source: review,
    language: review.language,
    work: (translate) => translatedReview(review, names, translate),
    translator,
    place: useOwnTranslation<OutsideReviewView>(),
  })
