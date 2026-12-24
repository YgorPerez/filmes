import { type ReactNode, useState } from 'react'
import type { ButtonVariant } from './ds/button-class'
import { Button } from './ds/button'
import { InlineIcon } from './ds/icons'
import { Input } from './shadcn/input'

const SHARE = {
  label: 'Compartilhar',
  copied: 'Copiado',
  manual: 'Selecione o link abaixo para copiar.',
} as const

// Compartilhar (#655): the system share sheet where the browser has one (a phone, Safari), else the text and the link
// on the clipboard, with the same "Copiado" a copy button gives; where the clipboard refuses too, the link to select
// by hand. Dismissing the sheet says nothing.

type State = 'ready' | 'copied' | 'manual'

/** Shares, or copies when the browser has no sheet or the page may not
 * open one (an iframe without `web-share`); what to say after. */
async function shareOrCopy(data: {
  title: string
  text: string
  url: string
}): Promise<State> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share(data)
      return 'ready'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError')
        return 'ready'
    }
  }
  try {
    await navigator.clipboard.writeText(`${data.text} ${data.url}`)
    return 'copied'
  } catch {
    return 'manual'
  }
}

type ShareButtonProps = {
  url: string
  /** The share sheet's title. */
  title: string
  /** The message before the link: "Vem escolher o que vamos ver hoje:". */
  text: string
  /** Drawn before the word, as a menu row does. */
  icon?: ReactNode
  variant?: ButtonVariant
}

export function ShareButton({
  url,
  title,
  text,
  icon,
  variant,
}: ShareButtonProps) {
  const [state, setState] = useState<State>('ready')
  const copied = state === 'copied'
  // "Copiado" takes the word's place on the button, in a cell as wide as the wider of the two, so the row around it does not
  // move (#1238); the status says it for the screen reader.
  return (
    <div className="flex flex-col gap-1.5">
      <Button
        type="button"
        aria-label={SHARE.label}
        variant={variant}
        onClick={async () => setState(await shareOrCopy({ title, text, url }))}
      >
        {copied ? <InlineIcon name="check" className="size-4" /> : icon}
        <span className="grid">
          <span
            className={copied ? 'invisible [grid-area:1/1]' : '[grid-area:1/1]'}
          >
            {SHARE.label}
          </span>
          <span
            aria-hidden
            className={copied ? '[grid-area:1/1]' : 'invisible [grid-area:1/1]'}
          >
            {SHARE.copied}
          </span>
        </span>
      </Button>
      <p
        role="status"
        className={state === 'manual' ? 'px-2.5 text-caption' : 'sr-only'}
      >
        {copied && SHARE.copied}
        {state === 'manual' && SHARE.manual}
      </p>
      {state === 'manual' && (
        <Input
          aria-label={SHARE.label}
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </div>
  )
}
