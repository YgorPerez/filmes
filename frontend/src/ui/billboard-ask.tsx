import type { Billboard as BillboardModel } from '@filmes/engine'
import type { ReactNode } from 'react'
import { ASK } from './billboard-ask.copy'
import { withPreset } from './billboard-ask-preset'
import { chosenMoods, type Marks } from './billboard-marks'
import { chipMoods } from './dj-panel-moods'
import { FIELD } from './ds/field-class'
import { Option } from './ds/option'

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
      <legend className="mb-xs text-control-s">
        {legend}
        {hint && (
          <>
            {' '}
            <span className="font-normal text-fg-2">{hint}</span>
          </>
        )}
      </legend>
      <div className="flex flex-wrap gap-sm">{children}</div>
    </fieldset>
  )
}

/** The Climas with a chip: conhecido and desconhecido are Painel steps
 * (#1647), as on the request's Clima step. */
const askMoods = (billboard: BillboardModel) =>
  chipMoods(billboard.panelSliders, billboard.moodChoices)

/** The Clima chips: the version's on until the Dono taps one. A Painel
 * step the version asked for stays on, with no chip. */
function MoodChips({ billboard, marks, onMoods }: Omit<Props, 'onAddition'>) {
  const on = chosenMoods(billboard, marks)
  return (
    <Chips legend={ASK.moods} hint={ASK.moodsHint}>
      {askMoods(billboard).map((mood) => (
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
      className="flex flex-col gap-md rounded-md border border-line bg-raised p-xl"
    >
      <h2
        id="pedir"
        className="text-display font-stretch-condensed text-balance"
      >
        {ASK.title}
      </h2>
      <p className="text-caption text-pretty text-fg-2">{ASK.lead}</p>
      {askMoods(billboard).length > 0 && (
        <MoodChips billboard={billboard} marks={marks} onMoods={onMoods} />
      )}
      <PresetChips
        presets={billboard.askRequest.presets}
        marks={marks}
        onAddition={onAddition}
      />
      <label className="flex flex-col gap-xs">
        <span className="text-control-s">
          {ASK.request}{' '}
          <span className="font-normal text-fg-2">{ASK.requestHint}</span>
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
