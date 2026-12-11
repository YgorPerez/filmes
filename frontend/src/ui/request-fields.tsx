import { useId, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import type { PanelSlider } from '@filmes/engine'
import {
  MIN_RATINGS,
  SESSION_AGE_RATINGS,
  SESSION_OFFERS,
  panelDefaultField,
  panelField,
  type SessionOffer,
  type SessionRequestForm,
} from '#/content/session-request'
import { SliderRow } from './dj-panel-parts'
import { Select } from './ds/field'
import { CHOICE_PILL } from './kit/choice-pill'
import { useHydrated } from './kit/fetch-form'
import { FoldRow } from './kit/fold-row'
import { KitIcon as Icon } from './kit/icon'
import { MarkText, Option } from './kit/option'
import { ActionTextField, SelectField } from './person-parts'
import { minutesOf, timeOf } from './preset-summary'
import { DECADES, toggleDecade, type DecadeBinding } from './decade-choice'
import { CHOICE_TITLE } from './request-choices'
import { REQUEST_STEPS } from './request-steps.copy'
import { ADJUST_IDS } from './request-summary'
import { SESSIONS } from './sessions.copy'

type Asked = Partial<SessionRequestForm>
const grid = 'grid grid-cols-1 gap-lg sm:grid-cols-2'
const pills = 'flex flex-wrap gap-sm'
const inputValue = (value: number | string | undefined) =>
  value === undefined ? undefined : String(value)

/** The maximum's common answers (#1043): a tap fills the minutes, so a
 * phone in one hand never types "120". "Tanto faz" empties the field. */
const DURATION_CHIPS: readonly { minutes: string; label: string }[] = [
  { minutes: '90', label: '1h30' },
  { minutes: '120', label: '2h' },
  { minutes: '150', label: '2h30' },
  { minutes: '', label: SESSIONS.form.durationAny },
]

/** Writes a value into a field as a typing would: the form's `onChange`
 * (the bar by Recomendar) hears it. */
const fill = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** A chip of the duration: pressed, with its ✓. */
function TimeChip({
  pressed,
  onClick,
  any = false,
  children,
}: {
  pressed: boolean
  onClick: () => void
  /** The chip of "tanto faz", which a step's "Tanto faz" presses (#1480). */
  any?: boolean
  children: string
}) {
  return (
    <button
      type="button"
      data-step-any={any ? '' : undefined}
      aria-pressed={pressed}
      onClick={onClick}
      className={CHOICE_PILL}
    >
      {pressed && <Icon name="check" className="size-4 shrink-0" />}
      <MarkText>{children}</MarkText>
    </button>
  )
}

/** The duration's chips: the common answers, then "outra". `pressed` is
 * the minutes of the chip pressed; null, "outra" is, and it says its
 * time (`other`, "1h40") once it has one (#1353). */
function TimeChips({
  pressed,
  other,
  onChip,
  onOther,
}: {
  pressed: string | null
  other: string | null
  onChip: (minutes: string) => void
  onOther: () => void
}) {
  return (
    <div className="flex flex-wrap gap-sm">
      {DURATION_CHIPS.map((chip) => (
        <TimeChip
          key={chip.label}
          pressed={pressed === chip.minutes}
          onClick={() => onChip(chip.minutes)}
          any={chip.minutes === ''}
        >
          {chip.label}
        </TimeChip>
      ))}
      <TimeChip pressed={pressed === null} onClick={onOther}>
        {(pressed === null && other) || SESSIONS.form.durationOtherChip}
      </TimeChip>
    </div>
  )
}

/** "Quanto tempo vocês têm?", the last group of the request's card
 * (#1166): chips for the maximum, and "outra", which opens the minutes
 * field in place (#1157); the field is all there is before the JavaScript,
 * and comes open with a time no chip says. The minimum is under it. */
/** The minutes of "Quanto tempo vocês têm?": the chip's or the field's.
 * The field says the time as the chips do ("1h40", #1424); a hidden field
 * posts its minutes, and says so to the form's listeners. */
function useMinutes(maxDuration: Parameters<typeof inputValue>[0]) {
  const field = useRef<HTMLInputElement>(null)
  const posted = useRef<HTMLInputElement>(null)
  const [minutes, setMinutes] = useState(() => inputValue(maxDuration) ?? '')
  const typed = () => {
    const text = field.current?.value ?? ''
    const said = minutesOf(text)
    const next = said === null ? text.trim() : String(said)
    setMinutes(next)
    if (posted.current && posted.current.value !== next) {
      fill(posted.current, next)
    }
  }
  return { field, posted, minutes, typed }
}

/** The field of "outra": minutes before the JavaScript, then the time
 * as the chips say it, with the hidden field that posts its minutes. */
function OtherDuration({
  live,
  shown,
  maxDuration,
  minutes,
  fieldRef,
  postedRef,
  onTyped,
}: {
  live: boolean
  shown: boolean
  maxDuration: Parameters<typeof inputValue>[0]
  minutes: string
  fieldRef: RefObject<HTMLInputElement | null>
  postedRef: RefObject<HTMLInputElement | null>
  onTyped: () => void
}) {
  const { form } = SESSIONS
  return (
    <>
      {live && (
        <input
          ref={postedRef}
          type="hidden"
          name="duracao"
          defaultValue={minutes}
        />
      )}
      <div hidden={!shown} className={grid}>
        <ActionTextField
          key={live ? 'time' : 'minutes'}
          name="duracao"
          type={live ? 'text' : 'number'}
          posted={!live}
          min={live ? undefined : 1}
          label={live ? form.durationOther : form.duration}
          hint={live ? form.durationTyped : form.durationHint}
          defaultValue={
            live
              ? (timeOf(Number(minutes)) ?? minutes)
              : inputValue(maxDuration)
          }
          inputRef={fieldRef}
          onInput={live ? onTyped : undefined}
        />
      </div>
    </>
  )
}

export function Duration({
  maxDuration,
  labelledBy,
}: {
  maxDuration: Parameters<typeof inputValue>[0]
  /** The heading that names the group, in place of its own: the Tempo
   * step's question (#1480). */
  labelledBy?: string
}) {
  const { form } = SESSIONS
  const { field, posted, minutes, typed } = useMinutes(maxDuration)
  const [other, setOther] = useState(
    () => !DURATION_CHIPS.some((chip) => chip.minutes === minutes),
  )
  const live = useHydrated()
  const title = useId()
  return (
    <div
      id="duracao"
      role="group"
      aria-labelledby={labelledBy ?? title}
      className="flex scroll-mt-2xl flex-col gap-sm"
    >
      {labelledBy === undefined && (
        <h2 id={title} className={CHOICE_TITLE}>
          {form.time}
        </h2>
      )}
      {live && (
        <TimeChips
          pressed={other ? null : minutes}
          other={timeOf(Number(minutes))}
          onChip={(chip) => {
            if (field.current) fill(field.current, timeOf(Number(chip)) ?? '')
            setOther(false)
          }}
          onOther={() => {
            // Shown before the tap ends: the field takes the typing.
            flushSync(() => setOther(true))
            field.current?.focus()
          }}
        />
      )}
      <OtherDuration
        live={live}
        shown={!live || other}
        maxDuration={maxDuration}
        minutes={minutes}
        fieldRef={field}
        postedRef={posted}
        onTyped={typed}
      />
    </div>
  )
}

/** The Duração mínima (#540), in the Tempo step under the maximum
 * (#1505). */
export function MinDuration({
  minDuration,
}: {
  minDuration: Parameters<typeof inputValue>[0]
}) {
  const { form } = SESSIONS
  return (
    <div className={grid}>
      <ActionTextField
        name="duracao-min"
        type="number"
        min={1}
        label={form.minDuration}
        hint={form.durationHint}
        defaultValue={inputValue(minDuration)}
      />
    </div>
  )
}

const MIN_RATING_OPTIONS = [
  { value: '', label: SESSIONS.form.minRatingNone },
  ...MIN_RATINGS.map((rating) => ({
    value: String(rating),
    label: SESSIONS.form.minRatingChoice(rating),
  })),
]

/** The vote counts offered; one asked that is not among them (by the
 * chat) is offered too, so editing keeps it. */
const MIN_VOTES = [10_000, 50_000, 100_000, 500_000]

const minVotesOptions = (asked: number | undefined) => [
  { value: '', label: SESSIONS.form.minVotesNone },
  ...[...new Set([...MIN_VOTES, ...(asked === undefined ? [] : [asked])])]
    .toSorted((a, b) => a - b)
    .map((votes) => ({
      value: String(votes),
      label: SESSIONS.form.minVotesChoice(votes),
    })),
]

/** The Nota mínima and the votes on the IMDb, side by side (#648). */
export function Popularity({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <div className={grid}>
      <SelectField
        name="nota-minima"
        label={form.minRating}
        options={MIN_RATING_OPTIONS}
        defaultValue={inputValue(asked.minRating) ?? ''}
      />
      <SelectField
        name="votos-minimos"
        label={form.minVotes}
        options={minVotesOptions(asked.minVotes)}
        defaultValue={inputValue(asked.minVotes) ?? ''}
      />
    </div>
  )
}

/** How many films, the Grupo step's first (#1531), with the language an
 * old request rode along with. */
export function ListCount({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <div id={ADJUST_IDS.constraints} className={grid}>
      {asked.language && (
        <input type="hidden" name="idioma" value={asked.language} />
      )}
      <ActionTextField
        name="quantos"
        type="number"
        min={1}
        max={50}
        label={form.count}
        hint={form.countHint}
        defaultValue={inputValue(asked.count)}
      />
    </div>
  )
}

/** "Só das nossas listas" (#504), in the Limites step (#1531): the films
 * come from the Presentes' lists, wherever they stream. */
export function ListsOnly({ asked }: { asked: Asked }) {
  return (
    <div className={pills}>
      <Option name="so-das-listas" defaultChecked={asked.watchlistOnly}>
        {SESSIONS.form.watchlistOnly}
      </Option>
    </div>
  )
}

/** The triggers (#1505: in the Limites step, out of Ajustar). */
export function Triggers({ asked }: { asked: Asked }) {
  const { form } = SESSIONS
  return (
    <ActionTextField
      name="gatilhos"
      label={form.triggers}
      hint={form.triggersHint}
      defaultValue={asked.triggers?.join(', ')}
    />
  )
}

/** The years of "Ano exato" (#1506): any range the chips do not say. */
function YearFields({
  asked,
  since,
  until,
  onInput,
}: {
  asked: Asked
  since?: RefObject<HTMLInputElement | null>
  until?: RefObject<HTMLInputElement | null>
  onInput?: () => void
}) {
  const year = { type: 'number', min: 1870, max: 2100 } as const
  return (
    <div className={grid}>
      <ActionTextField
        name="desde"
        {...year}
        label={SESSIONS.form.since}
        hint={SESSIONS.form.yearHint}
        defaultValue={inputValue(asked.since)}
        inputRef={since}
        onInput={onInput}
      />
      <ActionTextField
        name="ate"
        {...year}
        label={SESSIONS.form.until}
        hint={SESSIONS.form.yearHint}
        defaultValue={inputValue(asked.until)}
        inputRef={until}
        onInput={onInput}
      />
    </div>
  )
}

/** The decade of Gênero e época (#1531). With the script, `DecadeGroup`
 * over the list filters' decades (#1506); before it, the years, beside
 * the decades' plain fields. */
export function Decades({
  asked,
  binding,
}: {
  asked: Asked
  binding: DecadeBinding
}) {
  const live = useHydrated()
  if (live) return <DecadeGroup asked={asked} {...binding} />
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className={CHOICE_TITLE}>{REQUEST_STEPS.decades}</legend>
      <YearFields asked={asked} />
    </fieldset>
  )
}

/** The Década (#1506, map #1503): any number of decades, its own "Tanto
 * faz", on while no decade nor year is, and the years in "Ano exato". A
 * year typed clears the decades; a decade chosen clears the years. */
export function DecadeGroup({
  asked,
  chosen,
  choose,
}: DecadeBinding & { asked: Asked }) {
  const since = useRef<HTMLInputElement>(null)
  const until = useRef<HTMLInputElement>(null)
  const askedYears = asked.since !== undefined || asked.until !== undefined
  const [typed, setTyped] = useState(askedYears)
  const read = () => {
    const now = Boolean(since.current?.value || until.current?.value)
    setTyped(now)
    if (now && chosen.length > 0) choose([])
  }
  const clearYears = () => {
    for (const field of [since.current, until.current])
      if (field && field.value !== '') fill(field, '')
    setTyped(false)
  }
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className={CHOICE_TITLE}>{REQUEST_STEPS.decades}</legend>
      <div className="flex flex-wrap gap-sm">
        <TimeChip
          any
          pressed={chosen.length === 0 && !typed}
          onClick={() => {
            clearYears()
            if (chosen.length > 0) choose([])
          }}
        >
          {REQUEST_STEPS.any}
        </TimeChip>
        {DECADES.map((start) => (
          <TimeChip
            key={start}
            pressed={chosen.includes(start)}
            onClick={() => {
              clearYears()
              choose(toggleDecade(chosen, start))
            }}
          >
            {REQUEST_STEPS.decade(start)}
          </TimeChip>
        ))}
      </div>
      <FoldRow summary={REQUEST_STEPS.exactYear} open={askedYears}>
        <YearFields asked={asked} since={since} until={until} onInput={read} />
      </FoldRow>
    </fieldset>
  )
}

/** The Painel's réguas of Pedir filme's Painel step (#1531): every one
 * but Novo ↔ Clássico, which the Década of Gênero e época says now. A
 * request that has it off its default (Editar o pedido, a Casa's Padrões)
 * keeps it, as it came. */
export const PANEL_LEFT_OUT = 'era'

export function PanelSliders({
  sliders,
  steps,
  onStep,
}: {
  sliders: readonly PanelSlider[]
  steps: Readonly<Record<string, number>>
  onStep: (slider: string, step: number) => void
}) {
  const era = sliders.find((slider) => slider.name === PANEL_LEFT_OUT)
  const kept = era ? steps[era.name] : undefined
  return (
    <>
      {sliders
        .filter((slider) => slider.name !== PANEL_LEFT_OUT)
        .map((slider) => (
          <SliderRow
            key={slider.name}
            slider={slider}
            step={steps[slider.name] ?? slider.defaultStep}
            onStep={onStep}
          />
        ))}
      {era && kept !== undefined && kept !== era.defaultStep && (
        <>
          <input type="hidden" name={panelField(era.name)} value={kept} />
          <input
            type="hidden"
            name={panelDefaultField(era.name)}
            value={era.defaultStep}
          />
        </>
      )}
    </>
  )
}

/** "O que conta no serviço", the Galeria's offer types (#1177), in Onde
 * assistir under the services (#1531): assinatura and grátis count when
 * none is chosen. */
export function OfferTypes({ asked }: { asked: Asked }) {
  const { gallery } = REQUEST_STEPS
  const chosen = new Set(
    (asked.filters?.offerTypes ?? []).map(
      (type) =>
        (Object.keys(SESSION_OFFERS) as SessionOffer[]).find(
          (offer) => SESSION_OFFERS[offer] === type,
        ) ?? '',
    ),
  )
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className={CHOICE_TITLE}>{gallery.offers}</legend>
      <p className="text-caption text-fg-2">{gallery.offersHint}</p>
      <div className={pills}>
        {(Object.keys(SESSION_OFFERS) as SessionOffer[]).map((offer) => (
          <Option
            key={offer}
            name="oferta"
            value={offer}
            defaultChecked={chosen.has(offer)}
          >
            {gallery.offerNames[offer]}
          </Option>
        ))}
      </div>
    </fieldset>
  )
}

/** "Os 250 de maior nota", the Galeria's filter (#658), in Origem e
 * prêmios (#1531): a chip of the house, a box under it. */
function TopRated({ on }: { on: boolean }) {
  return (
    <div className={pills}>
      <Option name="maior-nota" defaultChecked={on}>
        {REQUEST_STEPS.gallery.topRated}
      </Option>
    </div>
  )
}

const AGE_RATING_OPTIONS = [
  { value: '', label: REQUEST_STEPS.gallery.ageRatingAny },
  ...SESSION_AGE_RATINGS.map((badge) => ({
    value: badge,
    label: REQUEST_STEPS.gallery.ageRatingOf(badge),
  })),
]

/** The top 250 and the "Classificação indicativa", the Galeria's
 * "Classificação até" (#1102), in Origem e prêmios (#1531). */
export function OriginExtras({ asked }: { asked: Asked }) {
  const { gallery } = REQUEST_STEPS
  return (
    <div className="flex flex-col gap-lg">
      <TopRated on={asked.filters?.topRated === true} />
      <Select
        name="classificacao"
        label={gallery.ageRating}
        hint={gallery.ageRatingHint}
        options={AGE_RATING_OPTIONS}
        defaultValue={asked.filters?.maxAgeRating ?? ''}
      />
    </div>
  )
}
