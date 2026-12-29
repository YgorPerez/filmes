// Before a film plays in another language than hers (#3319): the server's
// converter gave nothing, so a file that plays by itself is looked for, and
// without one she says what happens next. Only on the website, without the
// Motor or the Extension, which read any track of a file.

import { useEffect, useRef, useState } from 'react'
import { converterBack, type ConversionProbe } from './converted-file.ts'
import { CONVERSION_MESSAGES, inSentence } from './playback-recovery.ts'

/** The film goes on in another language, or everything is tried again. */
export type LanguageChoice = 'another' | 'again'

export type AskedFirst = {
  /** The one she wanted. */
  language: string
  /** She chose the file: no other was looked for. */
  picked: boolean
  /** The converter is asked again meanwhile, and starts the video by itself. */
  waiting: boolean
  refused?: boolean
  choose: (choice: LanguageChoice) => void
}

/** What the notice says. */
export function askFirstText({
  language,
  picked,
  waiting,
  refused,
}: Omit<AskedFirst, 'choose'>) {
  const name = inSentence(language)
  const back = waiting
    ? ' Se a conversão terminar, o vídeo começa sozinho.'
    : ''
  const why = refused
    ? CONVERSION_MESSAGES.refused
    : 'O conversor do Real-Debrid não respondeu.' + back
  const title = picked
    ? `Este arquivo não toca em ${name} agora.`
    : `Nenhum arquivo toca em ${name} agora.`
  return { title, why }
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
  /** Her choice, or `again` by itself once the converter gives film (#3391);
   * undefined when `find` had another file play, or something
   * else took the play's place. */
  async function ask({
    language,
    picked,
    find,
    waits,
    gives,
  }: Pick<AskedFirst, 'language' | 'picked'> & {
    find: (signal: AbortSignal) => Promise<boolean>
    /** From here the wait is hers. */
    waits: () => void
    /** Asks the converter for the same film again, once it gave nothing. */
    gives: () => ConversionProbe | undefined
  }): Promise<LanguageChoice | undefined> {
    leave()
    const mine = new AbortController()
    const { signal } = mine
    asking.current = mine
    if (!picked && (await find(signal))) return undefined
    if (signal.aborted) return undefined
    waits()
    const again = gives()
    const choice = await new Promise<LanguageChoice>((choose) => {
      setAsked({ language, picked, waiting: again !== undefined, choose })
      if (again)
        void converterBack(again, () => !signal.aborted).then((back) => {
          if (signal.aborted) return
          if (back) choose('again')
          else
            setAsked({
              language,
              picked,
              waiting: false,
              refused: true,
              choose,
            })
        })
    })
    if (signal.aborted) return undefined
    leave()
    return choice
  }
  return { asked, ask, leave, on: () => asking.current !== undefined }
}
