// Before a film plays in another language than hers (#3319): the server's
// converter gave nothing, so a file that plays by itself is looked for, and
// without one she says what happens next. Only on the website, without the
// Motor or the Extension, which read any track of a file.

import { useEffect, useRef, useState } from 'react'
import { inSentence } from './playback-recovery.ts'

/** The film goes on in another language, or everything is tried again. */
export type LanguageChoice = 'another' | 'again'

export type AskedFirst = {
  /** The one she wanted. */
  language: string
  /** She chose the file: no other was looked for. */
  picked: boolean
  choose: (choice: LanguageChoice) => void
}

/** What the notice says. */
export function askFirstText({
  language,
  picked,
}: Pick<AskedFirst, 'language' | 'picked'>) {
  const name = inSentence(language)
  return picked
    ? {
        title: `Este arquivo não toca em ${name} agora.`,
        why: 'O conversor do Real-Debrid não respondeu.',
      }
    : {
        title: `Nenhum arquivo toca em ${name} agora.`,
        why: `O conversor do Real-Debrid não respondeu, e não achamos outro arquivo em ${name} que toque neste navegador.`,
      }
}

/** One question at a time, for the play on the screen. */
export function useAskFirst() {
  const [asked, setAsked] = useState<AskedFirst>()
  const asking = useRef<AbortController>(undefined)
  useEffect(() => () => asking.current?.abort(), [])
  /** Something else plays, or she left: nothing is asked any more. */
  function leave() {
    asking.current?.abort()
    asking.current = undefined
    setAsked(undefined)
  }
  /** Her choice; undefined when `find` had another file play, or something
   * else took the play's place. */
  async function ask({
    language,
    picked,
    find,
    waits,
  }: Pick<AskedFirst, 'language' | 'picked'> & {
    find: (signal: AbortSignal) => Promise<boolean>
    /** From here the wait is hers. */
    waits: () => void
  }): Promise<LanguageChoice | undefined> {
    leave()
    const mine = new AbortController()
    const { signal } = mine
    asking.current = mine
    if (!picked && (await find(signal))) return undefined
    if (signal.aborted) return undefined
    waits()
    const choice = await new Promise<LanguageChoice>((choose) =>
      setAsked({ language, picked, choose }),
    )
    if (signal.aborted) return undefined
    leave()
    return choice
  }
  return { asked, ask, leave, on: () => asking.current !== undefined }
}
