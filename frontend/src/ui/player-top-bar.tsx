import type { ReactNode } from 'react'
import { Icon, InlineIcon } from './ds/icons'
import { control } from './player-choices'
import { back } from './player-whole'

/** The top of the player, over the film and on its loading screen (#3780):
 * the way back, what is playing, then Detalhes (`children`) and the ×. The
 * loading screen says its title in the middle, and the small player at its
 * foot: there the bar has none. Below `@lg`, "Pular abertura" takes the
 * title's place while it shows (finder-skip.tsx). */
export function TopBar({
  title,
  leave,
  children,
}: {
  title?: ReactNode
  /** Stops the film, or the search for it, and closes the player. */
  leave: () => void
  children?: ReactNode
}) {
  return (
    <div
      data-dpad
      data-controls-top
      className="flex items-center gap-1 px-3 pt-3 @lg:px-5 [&>button]:pointer-events-auto"
    >
      {/* `data-opens`: the film's takes the focus this one had while loading. */}
      <button
        type="button"
        aria-label="Voltar"
        data-opens="back"
        onClick={(event) => back(event.currentTarget)}
        className={control}
      >
        <Icon name="back" />
      </button>
      <p className="min-w-0 flex-1 truncate text-title-s @max-lg:group-has-[[data-skip]]/player:invisible">
        {title}
      </p>
      {children}
      <button
        type="button"
        aria-label="Fechar o player"
        data-opens="leave"
        onClick={leave}
        className={control}
      >
        <InlineIcon name="close" />
      </button>
    </div>
  )
}
