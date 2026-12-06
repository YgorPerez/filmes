import { type ReactNode, useState } from 'react'
import { FIELD } from './field'
import { SHARE } from './share-button.copy'

// Compartilhar (#655): the system share sheet where the browser has one
// (a phone, Safari), else the text and the link on the clipboard, with the
// same "Copiado" a copy button gives; where the clipboard refuses too, the
// link to select by hand. Dismissing the sheet says nothing.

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

export function ShareButton({
  url,
  title,
  text,
  icon,
  className,
}: {
  url: string
  /** The share sheet's title. */
  title: string
  /** The message before the link: "Vem escolher o filme de hoje:". */
  text: string
  /** Drawn before the word, as a menu row does. */
  icon?: ReactNode
  className?: string
}) {
  const [state, setState] = useState<State>('ready')
  return (
    <div className="flex flex-col gap-xs">
      <button
        type="button"
        className={className}
        onClick={async () => setState(await shareOrCopy({ title, text, url }))}
      >
        {icon}
        {SHARE.label}
      </button>
      <p role="status" className="px-md text-meta empty:hidden">
        {state === 'copied' && SHARE.copied}
        {state === 'manual' && SHARE.manual}
      </p>
      {state === 'manual' && (
        <input
          aria-label={SHARE.label}
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
          className={FIELD}
        />
      )}
    </div>
  )
}
