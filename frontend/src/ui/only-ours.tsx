import { useRef, useState, type ReactNode } from 'react'
import type { OnlyOursChoice, ServiceChoice } from '#/platform/only-ours'
import { Segmented } from './ds/segmented'
import { useHydrated } from './kit/mutation-submit'
import { ONLY_OURS } from './only-ours.copy'
import { asHeld } from './service-ids'
import { ServiceLogo } from './service-logo'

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
            {sendHousehold &&
              household.services.map((service) => (
                <input
                  key={service.id}
                  type="hidden"
                  name="servico"
                  value={service.id}
                />
              ))}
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
