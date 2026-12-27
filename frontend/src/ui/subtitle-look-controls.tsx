import { useId } from 'react'
import {
  CUSTOMIZE,
  lookControls,
  rangeOf,
  vanishesIn,
  withChoice,
  withRange,
  type LookControl,
  type SubtitleAppearance,
} from '@filmes/finder/subtitle-appearance'
import { Option } from './ds/option'

// Personalizar's controls (#3944): the sliders, the colours and the lists of the Aparência da legenda, the same in the
// player's Legenda (`finder-player-appearance.tsx`) and in Reprodução (`subtitle-appearance-fields.tsx`).

type Look = {
  look: SubtitleAppearance
  change: (look: SubtitleAppearance) => void
}
type Of<K extends LookControl['kind']> = Extract<LookControl, { kind: K }>

function Slider({ control, look, change }: Look & { control: Of<'range'> }) {
  const { field, label, min, max, step } = control
  const { value, text } = rangeOf(look, control)
  return (
    <label className="flex flex-col">
      <span className="text-title-s">
        {label} · {text}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={text}
        className="h-11 w-full accent-brand"
        onChange={(event) =>
          change(withRange(look, field, event.currentTarget.valueAsNumber))
        }
      />
    </label>
  )
}

const Swatch = ({ colour }: { colour: string }) => (
  <span
    aria-hidden="true"
    className="size-4 rounded-full border border-line-strong"
    style={{ background: colour }}
  />
)

/** One of a few: the ready colours have the whole picker beside them. */
function Listed({
  control,
  look,
  change,
}: Look & { control: Of<'colour' | 'list'> }) {
  const name = useId()
  const { field, label, options } = control
  const value = look[field]
  const own = !options.some(([id]) => id === value)
  return (
    <fieldset>
      <legend className="mb-2 text-title-s">{label}</legend>
      <div className="flex flex-wrap items-center gap-2">
        {options.map(([id, text]) => (
          <Option
            key={id}
            type="radio"
            name={name}
            value={id}
            checked={id === value}
            onChange={() => change(withChoice(look, field, id))}
          >
            {control.kind === 'colour' ? (
              <span className="flex items-center gap-2">
                <Swatch colour={id} />
                {text}
              </span>
            ) : (
              text
            )}
          </Option>
        ))}
        {control.kind === 'colour' && (
          <label className="flex min-h-11 cursor-pointer items-center gap-2 px-2 text-body-m">
            <input
              type="color"
              value={value}
              aria-label={`${label}, ${CUSTOMIZE.colour}`}
              className="h-11 w-20 cursor-pointer"
              onChange={(event) =>
                change(
                  withChoice(
                    look,
                    field,
                    event.currentTarget.value.toUpperCase(),
                  ),
                )
              }
            />
            {CUSTOMIZE.colour}
            {own && ` · ${value}`}
          </label>
        )}
      </div>
    </fieldset>
  )
}

/** Every control of a look of her own, open: a closed list would cover the
 * line it changes. */
export function LookControls({ look, change }: Look) {
  const lost = vanishesIn(look)
  return (
    <>
      {lost.length > 0 && (
        <p role="status" className="text-body-m">
          Esta legenda pode sumir em cenas {lost.join(' e ')}.
        </p>
      )}
      {lookControls(look).map((control) =>
        control.kind === 'range' ? (
          <Slider
            key={control.field}
            control={control}
            look={look}
            change={change}
          />
        ) : (
          <Listed
            key={control.field}
            control={control}
            look={look}
            change={change}
          />
        ),
      )}
    </>
  )
}
