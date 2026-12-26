import { reportFailure } from '@filmes/finder/failure-report'
import type { OutsideReviewView } from '@filmes/finder/outside-reviews'
import { isForeign, translatedReview } from '@filmes/finder/review-translation'
import { useEffect, useState } from 'react'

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

/** The browser's, where it has one. */
export const browserTranslator = () =>
  (globalThis as { Translator?: BrowserTranslator }).Translator ?? null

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
    return (await translator.availability(pairOf(review))) !== 'unavailable'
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
) {
  try {
    const made = await translator.create({
      ...pairOf(review),
      signal: AbortSignal.timeout(PATIENCE),
    })
    try {
      return await translatedReview(review, names, (text) =>
        made.translate(text),
      )
    } finally {
      made.destroy()
    }
  } catch (error) {
    reportFailure({ operation: 'page', error })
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
  const [offered, setOffered] = useState(false)
  const [made, setMade] = useState<OutsideReviewView | 'making' | 'failed'>()
  const [original, setOriginal] = useState(false)
  useEffect(() => {
    let here = true
    void canTranslate(translator, review).then((can) => {
      if (here) setOffered(can)
    })
    return () => {
      here = false
    }
  }, [translator, review])
  if (typeof made === 'object')
    return {
      shown: original ? review : made,
      said: original ? undefined : ('made' as const),
      turn: original ? ('again' as const) : ('original' as const),
      press: () => setOriginal(!original),
    }
  return {
    shown: review,
    said: made,
    turn: offered ? ('make' as const) : undefined,
    press: () => {
      if (!translator || made === 'making') return
      setMade('making')
      void translate(translator, review, names).then(setMade)
    },
  }
}
