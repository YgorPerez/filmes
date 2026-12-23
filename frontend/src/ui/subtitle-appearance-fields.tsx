import { SAMPLE_CUE } from '@filmes/finder/subtitle-appearance'
import { useState } from 'react'
import {
  APPEARANCE_CHOICES,
  SUBTITLE_PRESETS,
  appearanceOf,
  presetOf,
  type SubtitleAppearance,
} from '@filmes/finder/subtitle-appearance'
import { Option } from './ds/option'
import { InlineIcon } from './ds/icons'
import { SelectField } from './person-parts'
import { CueArea, CueLine } from './subtitle-cue'

// Você › Reprodução › Aparência da legenda (#2045, map #2041): the same presets and options as the player's Opções
// (`finder-player-appearance.tsx`), in the page's form, with the line drawn live over a bright and a dark frame.

/** Each field's name in the form (`audioProfileInput`). */
const NAMES = {
  subtitleSize: 'legenda-tamanho',
  subtitleStyle: 'legenda-estilo',
  subtitleEdge: 'legenda-borda',
  subtitleBackground: 'legenda-fundo',
  subtitleFont: 'legenda-fonte',
  subtitlePosition: 'legenda-posicao',
} as const

function SubtitlePreview({ appearance }: { appearance: SubtitleAppearance }) {
  return (
    <div
      data-cue-preview
      role="img"
      aria-label={`Prévia da legenda: ${presetOf(appearance)?.label ?? 'Personalizada'}`}
      className="@container relative aspect-[5/2] w-full max-w-[560px] sm:aspect-video overflow-hidden rounded-md border border-line"
    >
      <CueArea appearance={appearance}>
        <CueLine appearance={appearance}>{SAMPLE_CUE}</CueLine>
      </CueArea>
    </div>
  )
}

function Presets({
  appearance,
  choose,
}: {
  appearance: SubtitleAppearance
  choose: (values: SubtitleAppearance) => void
}) {
  const preset = presetOf(appearance)
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-caption text-fg-2">Estilo</legend>
      <div className="flex flex-wrap gap-2">
        {SUBTITLE_PRESETS.map(({ id, label, values }) => (
          <Option
            key={id}
            type="radio"
            name="legenda-pronta"
            value={id}
            checked={preset?.id === id}
            onChange={() => choose(values)}
          >
            {label}
          </Option>
        ))}
        {!preset && (
          <Option type="radio" name="legenda-pronta" value="" checked>
            Personalizada
          </Option>
        )}
      </div>
    </fieldset>
  )
}

function customHeight(field: string, position: string) {
  return field === 'subtitlePosition' && position.endsWith('%')
    ? [{ value: position, label: position }]
    : []
}

/** The preview and the presets, and every choice of a look of her own folded
 * under Personalizar (#2961), all posted with the form. */
export function SubtitleAppearanceFields({
  initial,
}: {
  initial: SubtitleAppearance
}) {
  const [look, setLook] = useState(() => appearanceOf(initial))
  // A preset sets every select at once: they start again from it.
  const [version, setVersion] = useState(0)
  return (
    <div className="flex flex-col gap-3">
      <SubtitlePreview appearance={look} />
      <Presets
        appearance={look}
        choose={(values) => {
          setLook(values)
          setVersion((v) => v + 1)
        }}
      />
      <details className="group">
        {/* As in the player's Aparência da legenda (#2052). */}
        <summary className="flex min-h-control cursor-pointer list-none items-center gap-2 py-2 text-control-s">
          Personalizar
          <InlineIcon
            name="chevron"
            className="size-5 transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {APPEARANCE_CHOICES.map(([field, label, options]) => (
            <SelectField
              key={`${field}-${version}`}
              name={NAMES[field]}
              label={label}
              options={[
                ...options.map(([value, text]) => ({ value, label: text })),
                ...customHeight(field, look.subtitlePosition),
              ]}
              defaultValue={String(look[field])}
              onChange={({ value }) =>
                setLook((current) => ({
                  ...current,
                  [field]:
                    field === 'subtitleBackground' ? Number(value) : value,
                }))
              }
            />
          ))}
        </div>
      </details>
    </div>
  )
}
