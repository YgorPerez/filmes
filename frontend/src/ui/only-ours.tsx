import { controlValues } from './session-actions'
import { useId, useRef, useState, type ReactNode } from 'react'
import type { PanelSlider } from '@filmes/engine'
import type { SessionHouseholdChoice } from '#/platform/sessions'
import { HOUSEHOLD_DEFAULTS } from './household-settings'
import { CHOICE_PILL } from './ds/choice-pill'
import { MarkText } from './ds/option'
import { InlineIcon as Icon } from './ds/icons'
import { presetSummary } from './preset-summary'
import type { OnlyOursChoice, ServiceChoice } from '#/platform/people'
import { Segmented } from './ds/segmented'
import { useHydrated } from './post-form'
import { ONLY_OURS } from './only-ours-open'
import { asHeld } from './service-ids'
import { ServiceLogo } from './watch-providers'

// The Casas on Nova Sessão (#489), at the top of "Quem vai assistir?"
// (#1156): each pill (the pill of a Programa or a Clima, #1556) posts the
// form with `usar-casa=<slug>`, and it comes back with the Casa's members as the chips, its Padrões marked on top of
// what the Dono had set, and the Casa kept in `casa` for the Session to
// record. With one chosen, "Sem Casa" takes it away. None when the Dono is
// in no Casa.

const copy = HOUSEHOLD_DEFAULTS.chips

/** One Casa's pill: pressed, it is the Casa the form was filled from. */
function HouseholdPill({
  household,
  pressed,
  busy,
}: {
  household: SessionHouseholdChoice
  pressed: boolean
  busy: boolean
}) {
  return (
    <button
      type="submit"
      name="usar-casa"
      value={household.household}
      disabled={busy}
      aria-pressed={pressed}
      className={CHOICE_PILL}
    >
      {pressed && <Icon name="check" className="size-4 shrink-0" />}
      <MarkText>{household.name}</MarkText>
    </button>
  )
}

export function HouseholdChips({
  households,
  chosen,
  busy,
  sliders = [],
}: {
  households: readonly SessionHouseholdChoice[]
  /** The Painel's sliders, to name the Casa's steps (#505). */
  sliders?: readonly PanelSlider[]
  /** The Casa the form was filled from, by slug. */
  chosen?: string
  busy: boolean
}) {
  const id = useId()
  if (households.length === 0) return null
  const current = households.find((h) => h.household === chosen)
  const said = current ? presetSummary(current.defaults, sliders) : ''
  return (
    <div
      ref={controlValues({ casa: current?.household })}
      role="group"
      aria-labelledby={id}
      className="flex flex-col gap-sm"
    >
      <span id={id} className="font-display text-field-label">
        {copy.title}
      </span>
      <div className="flex flex-wrap gap-sm">
        {households.map((h) => (
          <HouseholdPill
            key={h.household}
            household={h}
            pressed={h.household === current?.household}
            busy={busy}
          />
        ))}
        {current && (
          <button
            type="submit"
            name="usar-casa"
            value=""
            disabled={busy}
            className={CHOICE_PILL}
          >
            <MarkText>{copy.clear}</MarkText>
          </button>
        )}
      </div>
      {/* Chosen, the pressed pill says so; the line is only for what the
          Casa's Padrões mark (#1166). */}
      {(!current || said !== '') && (
        <p className="text-meta text-ink-2">
          {current ? `${copy.chosen(current.name)} · ${said}` : copy.lead}
        </p>
      )}
    </div>
  )
}

// Só o que temos (#500) on Nova Sessão and on the edit form: the Onde
// step opens on a two-way choice, "Tanto faz | Só o que temos" (#1581),
// Tanto faz picked unless the request already asks Só o que temos (a
// Casa's Padrões, a draft). The radios are `so-o-que-temos`, `sim` or
// `nao`. With a Casa that has Serviços, the line under it names them and
// they are what the Session asks for: Nova Sessão leaves them to the
// engine, which takes the Casa's when the Session opens; the edit form
// sends them (`servico`, hidden). With no such Casa, a picker of the most
// common services of Brazil, for this Session only. What hangs on Só o que
// temos (the line or the picker, and the step's other services and offer
// types) shows only with it, by CSS, so it works before the JavaScript.

/** How many of TMDB's list the picker shows: the most common. */
const COMMON_SERVICES = 12

const nameOf = (service: ServiceChoice) =>
  service.name ?? ONLY_OURS.unknownName(service.id)

/** The most common services, and the ones asked that are not among them. */
function pickable(
  offered: readonly ServiceChoice[] | null,
  chosen: ReadonlySet<number>,
): ServiceChoice[] {
  // A service TMDB lists under another id shows under the asked one (#938).
  const common = asHeld((offered ?? []).slice(0, COMMON_SERVICES), chosen)
  const shown = new Set(common.map((s) => s.id))
  const others = [...chosen]
    .filter((id) => !shown.has(id))
    .map(
      (id) =>
        offered?.find((s) => s.id === id) ?? { id, name: null, logo: null },
    )
  return [...common, ...others]
}

/** One service to mark: its logo and name. */
function Service({
  service,
  checked,
}: {
  service: ServiceChoice
  checked: boolean
}) {
  return (
    <li className="flex">
      <label className="flex min-h-touch w-full cursor-pointer items-center gap-sm rounded-card border-(length:--border-width-stroke) border-rule bg-surface px-sm py-xs has-checked:border-2 has-checked:border-ink has-checked:bg-surface-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink">
        <input
          type="checkbox"
          name="servico"
          value={service.id}
          defaultChecked={checked}
          className="size-5 shrink-0 accent-ink"
        />
        <ServiceLogo
          name={nameOf(service)}
          logo={service.logo}
          className="size-6"
        />
        <span className="min-w-0 font-display text-control text-ink">
          {nameOf(service)}
        </span>
      </label>
    </li>
  )
}

/** The services to mark for this Session, shown while the chip is on.
 * With TMDB's list closed and nothing asked, it says so, unless the step
 * lists services of its own below (`listed`, #1645): then it is not
 * there at all. */
function Picker({
  offered,
  chosen,
  listed,
}: {
  offered: readonly ServiceChoice[] | null
  chosen: ReadonlySet<number>
  listed: boolean
}) {
  const services = pickable(offered, chosen)
  if (services.length === 0 && listed) return null
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className="sr-only">{ONLY_OURS.picker}</legend>
      <p className="text-meta text-ink-2">{ONLY_OURS.pickLead}</p>
      {services.length === 0 ? (
        <p className="text-meta text-ink-2">{ONLY_OURS.noList}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-sm min-[420px]:grid-cols-2 sm:grid-cols-3">
          {services.map((service) => (
            <Service
              key={service.id}
              service={service}
              checked={chosen.has(service.id)}
            />
          ))}
        </ul>
      )}
      {offered !== null && (
        <span className="text-source text-ink-2">{ONLY_OURS.attribution}</span>
      )}
    </fieldset>
  )
}

/** The two radios' values: `sim` is Só o que temos. */
const ONLY_OURS_ON = 'sim'
type Choice = 'nao' | typeof ONLY_OURS_ON

/** "Tanto faz | Só o que temos", and under Só o que temos its lead, the
 * Casa's services or the picker, then `children` (the step's services and offer
 * types). `asked` is Só o que temos as the form starts with it (on when
 * present), `open` starts it on Só o que temos for another reason (a
 * service already filtered); `sendHousehold` posts the Casa's services
 * with it. Back on Tanto faz, the offer types hidden under it go off and
 * `onAny` takes the rest out, so nothing hidden posts. */
export function OnlyOurs({
  choice,
  asked,
  open = false,
  sendHousehold = false,
  listed = false,
  onAny,
  children,
}: {
  choice: OnlyOursChoice
  asked?: { readonly services?: readonly number[] }
  open?: boolean
  sendHousehold?: boolean
  /** `children` list services of their own: the picker says nothing of a
   * list that did not open. */
  listed?: boolean
  onAny?: () => void
  children?: ReactNode
}) {
  const { household } = choice
  const box = useRef<HTMLDivElement>(null)
  const live = useHydrated()
  const [chosen, setChosen] = useState<Choice>(
    asked !== undefined || open ? ONLY_OURS_ON : 'nao',
  )
  const pick = (next: Choice) => {
    setChosen(next)
    if (next === ONLY_OURS_ON) return
    for (const offer of box.current?.querySelectorAll<HTMLInputElement>(
      'input[name="oferta"]:checked',
    ) ?? [])
      offer.click()
    onAny?.()
  }
  return (
    <div ref={box} className="group/ours flex flex-col gap-lg">
      <Segmented
        label={ONLY_OURS.where}
        name="so-o-que-temos"
        options={[
          { value: 'nao', label: ONLY_OURS.any },
          { value: ONLY_OURS_ON, label: ONLY_OURS.chip },
        ]}
        value={chosen}
        onChange={pick}
      />
      <div
        ref={controlValues({
          servico: sendHousehold
            ? household?.services.map((s) => String(s.id))
            : undefined,
        })}
        hidden={live && chosen !== ONLY_OURS_ON}
        className="hidden flex-col gap-lg group-has-[[name=so-o-que-temos][value=sim]:checked]/ours:flex"
      >
        <p className="text-body-m text-pretty text-fg-2">{ONLY_OURS.lead}</p>
        {household ? (
          <>
            <p className="text-meta text-ink-2">
              {ONLY_OURS.fromHousehold(
                household.services.map(nameOf),
                household.name,
              )}
            </p>
          </>
        ) : (
          <Picker
            offered={choice.offered}
            chosen={new Set(asked?.services)}
            listed={listed}
          />
        )}
        {children}
      </div>
    </div>
  )
}
