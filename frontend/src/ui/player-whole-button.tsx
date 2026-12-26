import { FullscreenEnterIcon, FullscreenExitIcon } from '@videojs/react/icons'
import { control } from './player-choices'
import { toggleWhole, useNativeWhole } from './player-whole'

const label = 'Tela cheia'

/** Tela cheia, the last of the bar, on the loading screen and over the film
 * (#3779). */
export function WholeButton({ hint = label }: { hint?: string }) {
  const whole = useNativeWhole()
  return (
    <button
      type="button"
      className={control}
      aria-label={whole ? 'Sair da tela cheia' : label}
      data-hint={hint}
      // The film's takes the focus this one had on the loading screen.
      data-opens="whole"
      onClick={({ currentTarget }) => void toggleWhole(currentTarget)}
    >
      {whole ? <FullscreenExitIcon /> : <FullscreenEnterIcon />}
    </button>
  )
}
