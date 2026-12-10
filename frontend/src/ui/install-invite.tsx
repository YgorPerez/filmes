import { useState } from 'react'
import { openStorage } from './billboard-marks'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { INSTALL_APP as COPY } from './install-app.copy'
import { useInstall } from './install-sheet'

// The invite to install the app on Início (#1302, map #1209): once, on a
// phone's browser that can install it. "Instalar o app" opens the
// browser's prompt or the steps (`install-sheet.tsx`); "Agora não" hides
// it for good on this browser (localStorage). Nothing shows in the
// installed app, on the computer, or before the browser has said.

const LATER_KEY = 'filmes:instalar-agora-nao'

// Storage can be missing or refuse (a private window): then "Agora não"
// hides it only until the page reloads.
function saidLater(): boolean {
  try {
    return openStorage()?.getItem(LATER_KEY) != null
  } catch {
    return false
  }
}

function sayLater() {
  try {
    openStorage()?.setItem(LATER_KEY, '1')
  } catch {
    // A full storage keeps nothing either.
  }
}

/** The card as it shows; `InstallInvite` runs it. */
export function InstallInvitePanel({
  onInstall,
  onLater,
}: {
  onInstall: () => void
  onLater: () => void
}) {
  return (
    <aside
      aria-labelledby="instalar-o-app"
      className="flex gap-4 rounded-md border border-line bg-raised p-4 font-ui text-fg"
    >
      <Icon name="install" size={28} className="mt-0.5 shrink-0 text-fg-2" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div>
          <h2 id="instalar-o-app" className="text-title-s">
            {COPY.invite.title}
          </h2>
          <p className="mt-1 max-w-[60ch] text-body-m text-pretty text-fg-2">
            {COPY.invite.lead}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onInstall}
            className={buttonClass({ variant: 'secondary' })}
          >
            {COPY.action}
          </button>
          <button
            type="button"
            onClick={onLater}
            className={buttonClass({ variant: 'quiet' })}
          >
            {COPY.invite.later}
          </button>
        </div>
      </div>
    </aside>
  )
}

/** The invite, run against the browser; hidden where it has no use. */
export function InstallInvite() {
  const { path, start, sheet } = useInstall()
  const [later, setLater] = useState(false)
  if (path === 'none' || later || saidLater()) return null
  return (
    <>
      <InstallInvitePanel
        onInstall={start}
        onLater={() => {
          sayLater()
          setLater(true)
        }}
      />
      {sheet}
    </>
  )
}
