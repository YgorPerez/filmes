import type { PanelSlider } from '@filmes/engine'
import { useState, type ReactNode } from 'react'
import {
  DEFAULT_KIND_CHOICE,
  KIND_CHOICES,
  type KindChoice,
} from '#/content/session-request'
import { chipMoods } from './dj-panel-moods'
import { Segmented } from './ds/segmented'
import { Option } from './kit/option'
import { REQUEST_CHOICES } from './request-choices.copy'
import { SESSIONS } from './sessions.copy'

// What a Session asks besides who, the same in Nova Sessão and in Editar
// o pedido (#933, map #919), in one card (#1157, map #1151): Filme ou
// série as a toggle at its top, then three groups of chips, each under its
// own small title (#1166): the Programas, each with what it marks under
// it; the Climas; and the time. The three are the same pill, marked the
// same way. "Salvar como Programa" closes the card, apart from the Climas'
// chips (#1298): it saves the Climas and the Restrições, not a Clima. A redo keeps the list's kind
// (#512), so the edit shows it in words, without a choice.

const KINDS = (Object.keys(KIND_CHOICES) as KindChoice[]).map((value) => ({
  value,
  label: SESSIONS.form.kinds[value],
}))

/** Films or Séries de TV (#512): the whole list is one kind. `fixed`, the
 * kind is the Session's, shown as words: a redo cannot change it. */
export function Kind({
  kind,
  fixed,
}: {
  kind: 'film' | 'show'
  fixed: boolean
}) {
  const { form } = SESSIONS
  const [chosen, setChosen] = useState<KindChoice>(
    kind === 'show' ? 'serie' : DEFAULT_KIND_CHOICE,
  )
  if (fixed)
    return (
      <p>
        <span className="font-semibold">{form.kinds[chosen]}</span>
        <span className="text-caption text-fg-2">
          {' · '}
          {REQUEST_CHOICES.kindFixed}
        </span>
      </p>
    )
  return (
    <Segmented
      label={form.kind}
      name="tipo"
      options={KINDS}
      value={chosen}
      onChange={setChosen}
    />
  )
}

/** A group's title inside the card: a step under a section's. */
export const CHOICE_TITLE = 'font-display text-field-label'

/** The Climas' group: its title and lead, a chip each. */
function Moods({
  moods,
  chosen,
}: {
  moods: readonly string[]
  chosen: readonly string[] | undefined
}) {
  const { form } = SESSIONS
  return (
    <div role="group" aria-labelledby="climas" className="flex flex-col gap-sm">
      <div className="flex flex-col gap-2xs">
        <h2 id="climas" className={CHOICE_TITLE}>
          {form.moods}
        </h2>
        <p className="text-meta text-ink-2">{form.moodsLead}</p>
      </div>
      <MoodChips moods={moods} chosen={chosen} />
    </div>
  )
}

/** A chip each Clima (`climas`): the card's group, and the Clima step of
 * Pedir filme (#1480). */
export function MoodChips({
  moods,
  chosen,
}: {
  moods: readonly string[]
  chosen: readonly string[] | undefined
}) {
  const checked = new Set(chosen)
  return (
    <div className="flex flex-wrap gap-sm">
      {moods.map((mood) => (
        <Option
          key={mood}
          name="climas"
          value={mood}
          defaultChecked={checked.has(mood)}
        >
          {mood}
        </Option>
      ))}
    </div>
  )
}

export function RequestChoices({
  kind,
  kindFixed = false,
  moods,
  chosen,
  sliders,
  programs,
  save,
  time,
  children,
}: {
  kind: 'film' | 'show'
  /** The edit: the Session's kind, without a choice. */
  kindFixed?: boolean
  /** Every Clima; those a slider has as a step get no chip (#933): the
   * slider is its only place. */
  moods: readonly string[]
  /** The Climas checked to start with. */
  chosen: readonly string[] | undefined
  sliders: readonly PanelSlider[]
  /** The Programas' chips, a group before the Climas'. */
  programs?: ReactNode
  /** "Salvar como Programa", the card's end. */
  save?: ReactNode
  /** "Quanto tempo vocês têm?", the card's last group. */
  time?: ReactNode
  /** Under the Climas: the child's age of a child Programa. */
  children?: ReactNode
}) {
  const { form } = SESSIONS
  return (
    <section
      aria-label={programs ? form.choices : form.choicesNoPrograms}
      className="flex flex-col gap-xl rounded-card border border-rule bg-surface p-xl"
    >
      <Kind kind={kind} fixed={kindFixed} />
      {programs && (
        <div
          role="group"
          aria-labelledby="programas"
          className="flex flex-col gap-sm"
        >
          <h2 id="programas" className={CHOICE_TITLE}>
            {form.presets}
          </h2>
          <div className="flex flex-wrap gap-x-sm gap-y-md">{programs}</div>
        </div>
      )}
      <Moods moods={chipMoods(sliders, moods)} chosen={chosen} />
      {children}
      {time}
      {save}
    </section>
  )
}
