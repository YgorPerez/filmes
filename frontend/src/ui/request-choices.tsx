import type { PanelSlider, PopularTag } from '@filmes/engine'
import type { ReactNode } from 'react'
import {
  DEFAULT_KIND_CHOICE,
  KIND_CHOICES,
  type KindChoice,
} from '#/content/session-request'
import type { TagAnswer } from '#/platform/catalog-search'
import { DjPanel, PanelButton, usePanel } from './dj-panel'
import { chipMoods } from './dj-panel-moods'
import { Option } from './kit/option'
import { Section } from './person-parts'
import { movedSteps } from './preset-summary'
import { REQUEST_CHOICES } from './request-choices.copy'
import { SEED_GRID } from './seed-grid.copy'
import { SESSIONS } from './sessions.copy'
import { tagsSummary } from './tag-chips'

// What a Session asks besides who and the Restrições, the same in Nova
// Sessão and in Editar o pedido (#933, map #919): Filme ou série, the
// Clima chips on the page, "Ajustar o Painel" with what the Painel holds,
// and the Painel itself (the sliders, the tag picker and, in Nova Sessão,
// the Grade de sementes). A redo keeps the list's kind (#512), so the edit
// shows it without a choice.

const pills = 'flex flex-wrap gap-sm'

/** Films or Séries de TV (#512): the whole list is one kind. `fixed`, the
 * kind is the Session's, shown as words: a redo cannot change it. */
function Kind({ kind, fixed }: { kind: 'film' | 'show'; fixed: boolean }) {
  const { form } = SESSIONS
  const chosen: KindChoice = kind === 'show' ? 'serie' : DEFAULT_KIND_CHOICE
  if (fixed)
    return (
      <Section id="tipo" title={form.kind}>
        <p>
          <span className="font-semibold">{form.kinds[chosen]}</span>
          <span className="text-caption text-fg-2">
            {' · '}
            {REQUEST_CHOICES.kindFixed}
          </span>
        </p>
      </Section>
    )
  return (
    <Section id="tipo" title={form.kind}>
      <div className={pills} role="radiogroup" aria-labelledby="tipo">
        {(Object.keys(KIND_CHOICES) as KindChoice[]).map((value) => (
          <Option
            key={value}
            type="radio"
            name="tipo"
            value={value}
            defaultChecked={value === chosen}
          >
            {form.kinds[value]}
          </Option>
        ))}
      </div>
    </Section>
  )
}

/** The Clima chips, on the page (#933), and under them "Ajustar o
 * Painel". A Clima that is a step of a slider has no chip (#933): the
 * slider is its only place. */
function Moods({
  moods,
  chosen,
  children,
}: {
  moods: readonly string[]
  chosen: readonly string[] | undefined
  children: ReactNode
}) {
  const { form } = SESSIONS
  const checked = new Set(chosen)
  return (
    <Section id="climas" title={form.moods} lead={form.moodsLead}>
      <div className={pills}>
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
      {children}
    </Section>
  )
}

export function RequestChoices({
  kind,
  kindFixed = false,
  moods,
  chosen,
  sliders,
  tags,
  panel,
  live,
  similar = [],
  seeds,
}: {
  kind: 'film' | 'show'
  /** The edit: the Session's kind, without a choice. */
  kindFixed?: boolean
  /** Every Clima; those a slider has as a step get no chip. */
  moods: readonly string[]
  /** The Climas checked to start with. */
  chosen: readonly string[] | undefined
  sliders: readonly PanelSlider[]
  /** The tag picker's popular tags and search (#588). */
  tags: {
    popular: readonly PopularTag[]
    search: (text: string) => Promise<TagAnswer>
  }
  /** The Painel's state (`usePanel`). */
  panel: ReturnType<typeof usePanel>
  /** The JavaScript runs: on a phone, the Painel is a sheet. */
  live: boolean
  /** The films of the Parecido, by their labels (#499). */
  similar?: readonly string[]
  /** The Grade de sementes, last in the Painel (#499). */
  seeds?: ReactNode
}) {
  const summary = [
    ...movedSteps(sliders, panel.steps),
    ...tagsSummary(panel.chips.chips),
    ...(similar.length > 0 ? [SEED_GRID.summary(similar)] : []),
  ]
  return (
    <>
      <Kind kind={kind} fixed={kindFixed} />
      <Moods moods={chipMoods(sliders, moods)} chosen={chosen}>
        <PanelButton
          panel="painel"
          summary={summary}
          onOpen={live ? panel.onOpen : undefined}
        />
      </Moods>
      <DjPanel
        id="painel"
        sliders={sliders}
        tags={tags}
        panel={panel}
        live={live}
        seeds={seeds}
      />
    </>
  )
}
