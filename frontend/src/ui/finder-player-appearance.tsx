import { useEffect } from 'react'
import {
  SUBTITLE_PRESETS,
  presetOf,
  type SubtitleAppearance,
} from '@filmes/finder/subtitle-appearance'
import { Choices, type PanelGroup } from './finder-player-panel'
import type { MenuRow } from './finder-player-menu'
import { InlineIcon } from './ds/icons'
import { LookControls } from './subtitle-look-controls'

// Legenda › Aparência (#2045, #3551): the presets, then Personalizar with each option; every choice
// changes the cue over the picture at once (a sample line stands in while none shows) and is saved on the account. The
// same controls (`subtitle-look-controls.tsx`) are in Você › Reprodução.

const CUSTOM = 'personalizada'

/** How the subtitle looks now, and what changes it. */
export type Look = {
  appearance: SubtitleAppearance
  change: (next: SubtitleAppearance) => void
  /** The page is open: the picture shows a sample line. */
  preview: (open: boolean) => void
}

function presetGroup(
  appearance: SubtitleAppearance,
  change: (next: SubtitleAppearance) => void,
): PanelGroup {
  const preset = presetOf(appearance)
  return {
    label: 'Estilo',
    value: preset?.id ?? CUSTOM,
    choices: [
      ...SUBTITLE_PRESETS.map(({ id, label }) => ({ value: id, label })),
      ...(preset ? [] : [{ value: CUSTOM, label: 'Personalizada' }]),
    ],
    empty: '',
    choose(id) {
      const chosen = SUBTITLE_PRESETS.find((p) => p.id === id)
      if (chosen) change(chosen.values)
    },
  }
}

function AppearancePage({ appearance, change, preview }: Look) {
  useEffect(() => {
    preview(true)
    return () => preview(false)
  }, [preview])
  return (
    <div className="flex flex-col gap-4">
      <Choices group={presetGroup(appearance, change)} legend={false} />
      <p className="text-body-m">
        Legendas em imagem ou gravadas no vídeo não aceitam mudanças de estilo.
      </p>
      <details
        open={!presetOf(appearance)}
        className="group flex flex-col gap-4"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-sm px-2 text-title-s hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg">
          Personalizar
          <InlineIcon
            name="chevron"
            className="size-5 transition-transform group-open:rotate-180"
          />
        </summary>
        <div
          className="mt-2 flex flex-col gap-5"
          // Space is the control's own: it must not pause the film.
          onKeyDownCapture={(event) => {
            if (event.key === ' ') event.stopPropagation()
          }}
        >
          <LookControls look={appearance} change={change} />
        </div>
      </details>
    </div>
  )
}

/** Legenda's line, with the preset chosen now. */
export const appearanceRow = (look: Look): MenuRow => ({
  label: 'Aparência',
  value: presetOf(look.appearance)?.label ?? 'Personalizada',
  page: <AppearancePage {...look} />,
})
