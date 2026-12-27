import { FinderDevice } from './device'
import { TITLE_PAGE } from './title-page'
import { toast } from './toast'
import { goesOut } from './update-restart'

// Google Tradutor, when the phone has it (#3847): the module opens a text there, and in no other app
// (`GoogleTranslate.kt`). The text leaves the Finder, so the button says where to.

export type PhoneTranslator = {
  available: () => Promise<boolean>
  open: (text: string) => void
}

const call = FinderDevice.call as (
  action: string,
  body: string | null,
) => Promise<string>

export const phoneTranslator: PhoneTranslator = {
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
