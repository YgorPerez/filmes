import type { ReactNode } from 'react'
import { Icon, InlineIcon } from './ds/icons'
import { control } from './player-choices'
import { shownOpener } from './player-frame'
import { useWholePlayer } from './player-panel-shape'
import { leaveWhole } from './player-whole'

/** The top of the player, over the film and on its loading screen (#3780):
 * what is playing, Detalhes (`children`) and one way out (#3941): over the
 * whole screen the arrow, which leaves it, and in the page the ×. The loading
 * screen says its title in the middle, and the small player at its foot: there
 * the bar has none. Below `@lg`, "Pular abertura" takes the title's place
 * while it shows (finder-skip.tsx). */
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
  const whole = useWholePlayer()
  return (
    <div
      data-dpad
      data-controls-top
      className="flex items-center gap-1 px-3 pt-3 @lg:px-5 [&>button]:pointer-events-auto"
    >
      {/* `data-opens`: the film's takes the focus this one had while loading. */}
      {whole && (
        <button
          type="button"
          aria-label="Voltar"
          data-opens="back"
          onClick={({ currentTarget }) => {
            // The arrow goes with the full screen.
            shownOpener('whole')?.focus()
            void leaveWhole(currentTarget)
          }}
          className={control}
        >
          <Icon name="back" />
        </button>
      )}
      <p className="min-w-0 flex-1 truncate text-title-s @max-lg:group-has-[[data-skip]]/player:invisible">
        {title}
      </p>
      {children}
      {!whole && (
        <button
          type="button"
          aria-label="Fechar o player"
          data-opens="leave"
          onClick={leave}
          className={control}
        >
          <InlineIcon name="close" />
        </button>
      )}
    </div>
  )
}
