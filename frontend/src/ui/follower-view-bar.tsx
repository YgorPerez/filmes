import { AppLink } from '#/ui/app-link'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { FOLLOWER_VIEW } from './follower-view-bar.copy'

// "Como os outros me veem" (#1683, map #1676): the thin bar over her own
// Perfil read as one of her followers reads it, saying so, with the way
// back to her own view. On a Perfil no one else sees (closed, or Oculto),
// it says that instead, and the page under it holds nothing of hers.

export type FollowerViewState = 'open' | 'closed' | 'hidden'

export function FollowerViewBar({
  state,
  back,
}: {
  state: FollowerViewState
  /** Her Perfil as she sees it. */
  back: string
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-line bg-raised py-1 pr-1 pl-3.5 font-ui text-body-m text-fg"
    >
      <span className="flex min-w-0 items-center gap-2 text-pretty">
        <Icon name="eye" size={20} className="shrink-0 text-fg-2" />
        {FOLLOWER_VIEW[state]}
      </span>
      <AppLink href={back} className={buttonClass({ variant: 'quiet' })}>
        {FOLLOWER_VIEW.back}
      </AppLink>
    </div>
  )
}
