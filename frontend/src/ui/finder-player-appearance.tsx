import { useEffect } from 'react'
import { CaptionsOnIcon } from '@videojs/react/icons'
import {
  APPEARANCE_CHOICES,
  SUBTITLE_PRESETS,
  presetOf,
  subtitleHeight,
  type SubtitleAppearance,
} from '@filmes/finder/subtitle-appearance'
import { Choices, type PanelGroup } from './finder-player-panel'
import type { MenuRow } from './finder-player-menu'
import { InlineIcon } from './ds/icons'

// Opções › Aparência da legenda (#2045, map #2041): the presets, then Personalizar with each option; every choice
// changes the cue over the picture at once (a sample line stands in while none shows) and is saved on the account. The
// same choices are in Você › Reprodução (`subtitle-appearance-fields.tsx`).

const CUSTOM = 'personalizada'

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

function fieldGroups(
  appearance: SubtitleAppearance,
  change: (next: SubtitleAppearance) => void,
): PanelGroup[] {
  return APPEARANCE_CHOICES.map(([field, label, options]) => ({
    label,
    value: String(appearance[field]),
    choices: options.map(([value, text]) => ({ value, label: text })),
    empty: '',
    choose: (value) =>
      change({
        ...appearance,
        [field]: field === 'subtitleBackground' ? Number(value) : value,
      }),
  }))
}

function AppearancePage({
  appearance,
  change,
  preview,
}: {
  appearance: SubtitleAppearance
  change: (next: SubtitleAppearance) => void
  /** The page is open: the picture shows a sample line. */
  preview: (open: boolean) => void
}) {
  useEffect(() => {
    preview(true)
    return () => preview(false)
  }, [preview])
  return (
    <div className="flex flex-col gap-4">
      <Choices group={presetGroup(appearance, change)} legend={false} />
      <label className="flex flex-col gap-2">
        Altura da legenda · {subtitleHeight(appearance.subtitlePosition)}%
        <input
          type="range"
          min={5}
          max={80}
          value={subtitleHeight(appearance.subtitlePosition)}
          onChange={(event) =>
            change({
              ...appearance,
              subtitlePosition: event.currentTarget.value + '%',
            })
          }
        />
      </label>
      <p className="text-body-s">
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
        <div className="mt-2 flex flex-col gap-5">
          {fieldGroups(appearance, change).map((group) => (
            <Choices key={group.label} group={group} />
          ))}
        </div>
      </details>
    </div>
  )
}

/** The row of Opções, with the preset chosen now. */
export function appearanceRow(
  appearance: SubtitleAppearance,
  change: (next: SubtitleAppearance) => void,
  preview: (open: boolean) => void,
): MenuRow {
  return {
    label: 'Aparência da legenda',
    value: presetOf(appearance)?.label ?? 'Personalizada',
    icon: <CaptionsOnIcon />,
    page: (
      <AppearancePage
        appearance={appearance}
        change={change}
        preview={preview}
      />
    ),
  }
}
