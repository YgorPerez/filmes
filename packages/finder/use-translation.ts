import { reportFailure } from './failure-report'
import type { OutsideReviewView } from './outside-reviews'
import { isForeign, translatedReview } from './review-translation'
import { useEffect, useRef, useState } from 'react'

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

const pairOf = ({ language }: OutsideReviewView): Pair => ({
  sourceLanguage: language,
  targetLanguage: 'pt-BR',
})

/** A download that stands still is given up after this long. */
const PATIENCE = 5 * 60_000

async function canTranslate(
  translator: BrowserTranslator | null,
  review: OutsideReviewView,
) {
  if (!translator || !isForeign(review)) return false
  try {
    const status = await translator.availability(pairOf(review))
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

async function translate(
  translator: BrowserTranslator,
  review: OutsideReviewView,
  names: readonly string[],
  signal: AbortSignal,
) {
  try {
    const made = await translator.create({
      ...pairOf(review),
      signal,
    })
    try {
      if (signal.aborted) return 'failed'
      return await translatedReview(review, names, (text) =>
        made.translate(text),
      )
    } finally {
      made.destroy()
    }
  } catch {
    // A provider error can include the text it received.
    if (!signal.aborted)
      reportFailure({ operation: 'page', code: 'translation_provider' })
    return 'failed'
  }
}

/** The review as she reads it now, and what the page says and offers of its
 * translation: by its key in `TITLE_PAGE.outside.translation`. */
export function useTranslation(
  review: OutsideReviewView,
  names: readonly string[],
  translator: BrowserTranslator | null,
) {
  const current = useRef<AbortController | null>(null)
  const [offered, setOffered] = useState<string | false>(false)
  const [made, setMade] = useState<OutsideReviewView | 'making' | 'failed'>()
  const [original, setOriginal] = useState(false)
  useEffect(() => {
    const check = new AbortController()
    void canTranslate(translator, review).then((can) => {
      if (!check.signal.aborted) setOffered(can)
    })
    return () => {
      check.abort()
      current.current?.abort()
      current.current = null
    }
  }, [translator, review])
  if (typeof made === 'object')
    return {
      download: false,
      shown: original ? review : made,
      said: original ? undefined : ('made' as const),
      turn: original ? ('again' as const) : ('original' as const),
      press: () => setOriginal(!original),
    }
  return {
    download: offered === 'download',
    shown: review,
    said: made,
    turn: offered ? ('make' as const) : undefined,
    press: () => {
      if (!translator || current.current) return
      setMade('making')
      const request = new AbortController()
      current.current = request
      const timer = setTimeout(() => {
        current.current = null
        request.abort()
        setMade('failed')
        reportFailure({ operation: 'page', code: 'translation_timeout' })
      }, PATIENCE)
      request.signal.addEventListener('abort', () => clearTimeout(timer))
      void translate(translator, review, names, request.signal).then(
        (result) => {
          clearTimeout(timer)
          if (!request.signal.aborted) {
            current.current = null
            setMade(result)
          }
        },
      )
    },
  }
}
