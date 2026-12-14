import { AppLink } from '#/ui/app-link'
import { useState, useSyncExternalStore } from 'react'
import { buttonClass } from './ds/button-class'
import { YEAR_IN_REVIEW_CARD } from './year-in-review-card.copy'

// Her Retrospectiva's image to share (#628): "Compartilhar" opens the
// system share sheet with the PNG itself where the browser shares files (a
// phone), else saves it as "Baixar imagem" does. "Baixar imagem" is a plain
// link, so it works before the script and without it. Dismissing the sheet
// says nothing. On her own Retrospectiva and on her Perfil's (#1044).

const noSubscription = () => () => {}

/** After hydration: the share button needs the script. */
const useHydrated = () =>
  useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  )

/** Saves the file through a link the page never shows. */
function save(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  URL.revokeObjectURL(url)
}

/** Shares the image, or saves it where the browser cannot share files;
 * false when it did not come. */
async function shareImage(
  href: string,
  fileName: string,
  title: string,
): Promise<boolean> {
  let file: File
  try {
    const response = await fetch(href)
    if (!response.ok) return false
    file = new File([await response.blob()], fileName, { type: 'image/png' })
  } catch {
    return false
  }
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title })
      return true
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError')
        return true
    }
  }
  save(file)
  return true
}

export function YearInReviewShare({
  href,
  fileName,
  title,
}: {
  /** The story image (1080×1920). */
  href: string
  fileName: string
  /** The share sheet's title. */
  title: string
}) {
  const copy = YEAR_IN_REVIEW_CARD.share
  const hydrated = useHydrated()
  const [failed, setFailed] = useState(false)
  return (
    <div className="flex flex-col gap-xs">
      <div className="flex flex-wrap gap-sm">
        {hydrated && (
          <button
            type="button"
            className={buttonClass()}
            onClick={async () =>
              setFailed(!(await shareImage(href, fileName, title)))
            }
          >
            {copy.share}
          </button>
        )}
        <AppLink
          href={href}
          download={fileName}
          className={buttonClass({ variant: 'secondary' })}
        >
          {copy.download}
        </AppLink>
      </div>
      <p role="status" className="text-meta text-ink-2 empty:hidden">
        {failed && copy.failed}
      </p>
    </div>
  )
}
