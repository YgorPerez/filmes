import type { Billboard as BillboardModel } from '@filmes/engine'
import type { ReactNode } from 'react'
import { ASK } from './billboard-ask.copy'
import { chosenMoods, type Marks } from './billboard-marks'
import { FIELD } from './kit/field'
import { Option } from './kit/option'

// Nada agradou? (#549): after two versions with every film Trocado or Já
// vi, the request is wrong, and the Cartaz opens with this piece above the
// list instead of the acrescentar after it: the Clima chips (#179), the
// Programa chips (#402) and the request box. A Clima chip is the reply's
// Clima, which redoes the whole list; a Programa chip writes its name in
// the box, where the Leitura do pedido reads it, as in the acrescentar.

type Props = {
  billboard: BillboardModel
  marks: Marks
  onAddition: (text: string) => void
  onMoods: (moods: string[]) => void
}

/** The box with the Programa's name in it, or out of it. */
export function withPreset(text: string, preset: string, on: boolean) {
  const without = text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '' && part !== preset)
  return (on ? [...without, preset] : without).join(', ')
}

function Chips({
  legend,
  hint,
  children,
}: {
  legend: string
  hint?: string
  children: ReactNode
}) {
  return (
    <fieldset className="flex flex-col gap-xs">
      <legend className="mb-xs font-display text-field-label">
        {legend}
        {hint && (
          <>
            {' '}
            <span className="font-body font-normal text-ink-2">{hint}</span>
          </>
        )}
      </legend>
      <div className="flex flex-wrap gap-sm">{children}</div>
    </fieldset>
  )
}

/** The Clima chips: the version's on until the Dono taps one. */
function MoodChips({ billboard, marks, onMoods }: Omit<Props, 'onAddition'>) {
  const on = chosenMoods(billboard, marks)
  return (
    <Chips legend={ASK.moods} hint={ASK.moodsHint}>
      {billboard.moodChoices.map((mood) => (
        <Option
          key={mood}
          name="pedir-clima"
          value={mood}
          checked={on.has(mood)}
          onChange={(checked) =>
            onMoods(
              billboard.moodChoices.filter((m) =>
                m === mood ? checked : on.has(m),
              ),
            )
          }
        >
          {mood}
        </Option>
      ))}
    </Chips>
  )
}

function PresetChips({
  presets,
  marks,
  onAddition,
}: {
  presets: readonly string[]
  marks: Marks
  onAddition: (text: string) => void
}) {
  if (presets.length === 0) return null
  const said = new Set(marks.addition.split(',').map((part) => part.trim()))
  return (
    <Chips legend={ASK.presets}>
      {presets.map((preset) => (
        <Option
          key={preset}
          name="pedir-programa"
          value={preset}
          checked={said.has(preset)}
          onChange={(checked) =>
            onAddition(withPreset(marks.addition, preset, checked))
          }
        >
          {preset}
        </Option>
      ))}
    </Chips>
  )
}

/** Nada agradou?, above the list; nothing unless the engine asks. */
export function AskRequest({ billboard, marks, onAddition, onMoods }: Props) {
  if (!billboard.open || !billboard.askRequest) return null
  return (
    <section
      aria-labelledby="pedir"
      className="flex flex-col gap-md rounded-card border border-rule bg-surface p-xl"
    >
      <h2 id="pedir" className="font-display text-page-title text-balance">
        {ASK.title}
      </h2>
      <p className="text-meta text-pretty text-ink-2">{ASK.lead}</p>
      {billboard.moodChoices.length > 0 && (
        <MoodChips billboard={billboard} marks={marks} onMoods={onMoods} />
      )}
      <PresetChips
        presets={billboard.askRequest.presets}
        marks={marks}
        onAddition={onAddition}
      />
      <label className="flex flex-col gap-xs">
        <span className="font-display text-field-label">
          {ASK.request}{' '}
          <span className="font-body font-normal text-ink-2">
            {ASK.requestHint}
          </span>
        </span>
        <textarea
          id="pedido-novo"
          rows={2}
          value={marks.addition}
          onChange={(e) => onAddition(e.target.value)}
          className={FIELD}
        />
      </label>
    </section>
  )
}
