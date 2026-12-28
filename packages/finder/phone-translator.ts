import type { BrowserTranslator } from './use-translation'
import { FinderDevice } from './device'
import { TITLE_PAGE } from './title-page'
import { toast } from './toast'
import { goesOut } from './update-restart'

// Google Tradutor, when the phone has it (#3847): the module opens a text there, and in no other app
// (`GoogleTranslate.kt`). The text leaves the Finder, so the button says where to.

export type PhoneTranslator = {
  inline?: BrowserTranslator
  browser?: {
    available: () => Promise<boolean>
    open: (film: string, show: boolean) => void
  }
  available: () => Promise<boolean>
  open: (text: string) => void
}

const call = FinderDevice.call as (
  action: string,
  body: string | null,
) => Promise<string>

let nextSession = 0
const local = (input: object) => call('traducao', JSON.stringify(input))

export const phoneTranslator: PhoneTranslator = {
  browser: {
    available: () =>
      call('resenhasChrome', null).then(
        (answer) => answer === 'true',
        () => false,
      ),
    open: (film, show) => {
      goesOut()
      void call('resenhasChrome', JSON.stringify({ film, show })).catch(() =>
        toast(TITLE_PAGE.outside.translation.noChrome),
      )
    },
  },
  inline: {
    availability: ({ sourceLanguage }) => local({ language: sourceLanguage }),
    create: async ({ sourceLanguage, signal }) => {
      const id = ++nextSession
      let closed = false
      const destroy = () => {
        if (closed) return
        closed = true
        signal.removeEventListener('abort', destroy)
        // The bridge may already have shut down with the page.
        void local({ id, close: true }).catch(() => undefined)
      }
      signal.addEventListener('abort', destroy)
      try {
        await local({ language: sourceLanguage, id })
        return { translate: (text) => local({ id, text }), destroy }
      } catch {
        destroy()
        throw new Error('Translation unavailable')
      }
    },
  },
  // An answer that does not come is a phone with none: no button, no words.
  available: () =>
    call('tradutor', null).then(
      (answer) => answer === 'true',
      () => false,
    ),
  open: (text) => {
    goesOut()
    call('tradutor', JSON.stringify({ text })).catch(() =>
      toast(TITLE_PAGE.outside.translation.notOpened),
    )
  },
}
